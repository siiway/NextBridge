"""Driver discovery, WebUI schema projection and raw config validation."""

from collections.abc import Callable
from unittest.mock import Mock

import pytest
from pydantic import BaseModel, Field, ValidationError

from drivers import DriverCapability, DriverMeta, registry
from services import platform_catalog
from services.webui_support import (
    get_platform_catalog,
    resolve_driver,
    validate_full_config,
)


class PluginConfig(BaseModel):
    token: str


class PluginChannel(BaseModel):
    room: str = Field(
        alias="room_id",
        title="Room",
        examples=["abcd"],
        json_schema_extra={"label": {"zh": "房间"}},
    )
    topic: int = 0


class PluginDriver:
    meta = DriverMeta(
        display_name="My Plugin",
        names={"zh": "我的插件"},
        channel_model=PluginChannel,
        capabilities={DriverCapability.SEND},
    )


def test_builtin_metadata_and_legacy_fields():
    catalog = {item["platform"]: item for item in get_platform_catalog()}
    assert "registry" not in catalog
    assert catalog["feishu"]["name"] == {"zh": "飞书 / Lark", "en": "Feishu / Lark"}
    for platform in platform_catalog._builtin_platforms():
        item = catalog[platform]
        assert item["loaded"] and item["config_schema"]["properties"]
        assert item["name"] == {"zh": item["name_zh"], "en": item["name_en"]}
        assert item["channel_fields"]
        for field in item["channel_fields"]:
            assert field["label"] == {"zh": field["label_zh"], "en": field["label_en"]}
            assert field["placeholder"]
    assert [
        (field["key"], field["required"], field["placeholder"])
        for field in catalog["qq"]["channel_fields"]
    ] == [("group_id", False, "123456789"), ("user_id", False, "987654321")]
    assert catalog["teams"]["channel_fields"][0]["required"]
    assert catalog["teams"]["channel_fields"][1]["required"]
    server, channel, webhook = catalog["discord"]["channel_fields"]
    assert server["required"] and channel["required"]
    assert webhook["key"] == "webhook_url" and not webhook["required"]
    assert webhook["label"] == {"zh": "频道 Webhook URL", "en": "Channel Webhook URL"}


def test_channel_choices_match_driver_validation():
    from drivers.qq import QqChannel
    from drivers.yunhu import YunhuChannel

    catalog = {item["platform"]: item for item in get_platform_catalog()}
    group, private = catalog["qq"]["channel_fields"]
    assert group["choice"] == {"zh": "群聊", "en": "Group"}
    assert private["choice"] == {"zh": "私聊", "en": "Private"}
    for key in ("group_id", "user_id"):
        address = {key: "123"}
        assert (
            QqChannel.model_validate(address).model_dump(exclude_none=True) == address
        )
    for invalid in ({}, {"group_id": " "}, {"group_id": "123", "user_id": "456"}):
        with pytest.raises(ValidationError):
            QqChannel.model_validate(invalid)

    _, kind = catalog["yunhu"]["channel_fields"]
    assert kind["enum"] == ["group", "user"]
    assert kind["default"] == YunhuChannel(chat_id="123").chat_type == "group"
    with pytest.raises(ValidationError):
        YunhuChannel.model_validate({"chat_id": "123", "chat_type": "private"})


def test_registered_plugins_override_builtins_and_supply_schemas(monkeypatch):
    monkeypatch.setattr(registry, "_REGISTRY", {})
    monkeypatch.setattr(platform_catalog, "_builtin_platforms", lambda: {"qq"})
    importer = Mock()
    monkeypatch.setattr(platform_catalog, "import_module", importer)
    registry.register("company-chat", PluginConfig, PluginDriver)
    registry.register("qq", PluginConfig, PluginDriver)
    registry.register("legacy", PluginConfig, object)
    catalog = {item["platform"]: item for item in get_platform_catalog()}
    assert resolve_driver("company-chat") == (PluginConfig, PluginDriver)
    assert resolve_driver("qq") == (PluginConfig, PluginDriver)
    importer.assert_not_called()
    item = catalog["company-chat"]
    assert item["name"] == {"zh": "我的插件", "en": "My Plugin"}
    assert item["capabilities"] == ["send"]
    assert item["config_schema"] == PluginConfig.model_json_schema()
    room, topic = item["channel_fields"]
    assert room["key"] == "room_id" and room["required"]
    assert room["label"] == {"zh": "房间", "en": "Room"}
    assert room["placeholder"] == "abcd"
    assert topic["key"] == "topic" and not topic["required"]
    assert catalog["legacy"]["name"] == {"zh": "legacy", "en": "legacy"}
    assert catalog["legacy"]["channel_fields"] == []
    _, errors = validate_full_config({"company-chat": {"bot": {}}})
    assert errors[0]["section"] == "company-chat.bot"


def test_unsupported_plugin_schema_does_not_break_catalog(monkeypatch):
    class Unsupported(BaseModel):
        callback: Callable

    class Driver:
        meta = DriverMeta(channel_model=Unsupported)

    monkeypatch.setattr(registry, "_REGISTRY", {})
    registry.register("unsupported", Unsupported, Driver)
    registry.register("working", PluginConfig, PluginDriver)
    catalog = {item["platform"]: item for item in get_platform_catalog(discover=False)}
    assert catalog["unsupported"]["config_schema"] is None
    assert catalog["unsupported"]["channel_fields"] == []
    assert catalog["working"]["config_schema"] == PluginConfig.model_json_schema()


@pytest.mark.parametrize("failure", [ImportError, OSError, RuntimeError])
def test_failed_import_does_not_hide_other_drivers(monkeypatch, failure):
    monkeypatch.setattr(registry, "_REGISTRY", {})
    monkeypatch.setattr(platform_catalog, "_builtin_platforms", lambda: {"bad", "ok"})

    def load(module):
        if module == "drivers.bad":
            raise failure("optional dependency unavailable")
        registry.register("ok", PluginConfig, PluginDriver)

    importer = Mock(side_effect=load)
    logger = Mock()
    monkeypatch.setattr(platform_catalog, "logger", logger)
    monkeypatch.setattr(platform_catalog, "import_module", importer)
    assert not any(item["loaded"] for item in get_platform_catalog(discover=False))
    importer.assert_not_called()
    bad, ok = get_platform_catalog()
    logger.opt.return_value.warning.assert_called_once_with(
        "Could not load driver: bad"
    )
    assert not bad["loaded"] and bad["config_schema"] is None
    assert ok["loaded"] and ok["config_schema"] == PluginConfig.model_json_schema()


def test_unknown_platforms_are_rejected_without_imports(monkeypatch):
    importer = Mock()
    monkeypatch.setattr(platform_catalog, "import_module", importer)
    for name in ("global", "", "../qq", "registry", "os.path", "no_such_driver"):
        assert resolve_driver(name) is None
    _, errors = validate_full_config(
        {
            "global": {"plugins": {"drivers": {"enabled": ["missing"]}}},
            "no_such_driver": {"main": {}},
        }
    )
    assert {e["section"] for e in errors} == {
        "global.plugins.drivers.enabled",
        "no_such_driver",
    }
    importer.assert_not_called()


def test_validation_errors_omit_config_values_and_context():
    _, errors = validate_full_config(
        {
            "global": {"plugins": {"admin": {"session_ttl_seconds": 1}}},
            "qq": {"bot": {"ws_token": {"secret": "never-return-me"}}},
        }
    )
    assert {e["section"] for e in errors} == {"global", "qq.bot"}
    assert "never-return-me" not in str(errors)
    for error in errors:
        for detail in error["errors"]:
            assert "input" not in detail and "ctx" not in detail


def test_external_declaration_is_not_imported_from_draft(monkeypatch):
    importer = Mock()
    monkeypatch.setattr(platform_catalog, "import_module", importer)
    drivers = {
        "enabled": ["new-plugin"],
        "external": {"new-plugin": {"module": "third_party.driver"}},
    }
    instance = {"main": {"custom": True}}
    raw = {"global": {"plugins": {"drivers": drivers}}, "new-plugin": instance}
    assert validate_full_config(raw)[1] == []
    _, errors = validate_full_config({**raw, "new-plugin": {"main": 42}})
    assert errors[0]["section"] == "new-plugin.main"
    monkeypatch.setattr(registry, "_REGISTRY", {})
    registry.register("new-plugin", PluginConfig, PluginDriver)
    _, errors = validate_full_config(raw)
    assert errors[0]["section"] == "new-plugin.main"
    assert errors[0]["errors"][0]["loc"] == ("token",)
    importer.assert_not_called()
