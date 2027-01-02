from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from pydantic import BaseModel

from drivers.registry import register, unregister
from services import audit, config_io, logger as nb_log
from services.admin_api import build_admin_app
from services.bridge import Bridge
from services.db import init_db, msg_db
from services.event_bus import EventBus
from services.metrics import MetricsCollector
from services.reload import ReloadEngine


class FakeDriverConfig(BaseModel):
    ws_url: str = "ws://127.0.0.1:3001"
    ws_token: str = ""
    webhook_url: str = ""


class FakeDriver:
    def __init__(self, *_args: Any, **_kwargs: Any) -> None:
        pass


class FakeDriverManager:
    def __init__(self) -> None:
        self.drivers: dict[str, object] = {}

    def get_status(self) -> dict[str, Any]:
        return {
            "qq_main": {
                "platform": "qq",
                "state": "RUNNING",
                "health": "healthy",
                "restart_count": 0,
                "error": None,
            }
        }

    async def restart_driver(self, _instance_id: str) -> None:
        pass

    async def reload_driver(self, _instance_id: str, _cfg: Any) -> None:
        pass

    async def add_driver(self, _platform: str, instance_id: str, _cfg: Any) -> None:
        self.drivers[instance_id] = FakeDriver()

    async def remove_driver(self, instance_id: str) -> None:
        self.drivers.pop(instance_id, None)


class FakePluginManager:
    def get_status(self) -> dict[str, Any]:
        return {
            "stats": {
                "state": "ENABLED",
                "version": "1.0.0",
                "error": None,
                "source": "builtin",
            }
        }


@pytest.fixture
def env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    from sqlalchemy import create_engine

    db_engine = create_engine(f"sqlite:///{tmp_path / 'test.db'}")
    init_db(db_engine)

    rules_path = tmp_path / "rules.yaml"
    config_path = tmp_path / "config.yaml"
    config_path.write_text(
        "# keep config comment\n"
        "global:\n"
        "  command_prefix: nb\n"
        "  plugins:\n"
        "    admin:\n"
        "      enable: true\n"
        "      user: admin\n"
        "      password: secret-pass\n"
        "qq:\n"
        "  qq_main:\n"
        "    ws_url: ws://127.0.0.1:3001\n"
        "    ws_token: super-secret-token\n",
        encoding="utf-8",
    )
    rules_path.write_text(
        json.dumps(
            {
                "rules": [
                    {
                        "id": "bridge_connect",
                        "type": "connect",
                        "channels": {
                            "qq_main": {"group_id": "100"},
                            "dc_main": {"server_id": "1", "channel_id": "2"},
                        },
                        "msg": {
                            "msg_format": '<richheader title="{user}" content="{platform}"/> {msg}'
                        },
                    },
                    {
                        "id": "deploy_only",
                        "type": "forward",
                        "from": {"qq_main": {"group_id": "100"}},
                        "to": {"tg_main": {"chat_id": "-1001"}},
                        "match": {"keywords": ["deploy"]},
                        "msg": {"msg_format": "[{platform}] {user}: {msg}"},
                    },
                ]
            }
        ),
        encoding="utf-8",
    )
    monkeypatch.setattr("services.reload.config_io.find_rules", lambda _d: rules_path)
    audit.configure(str(tmp_path / "logs"))

    bridge = Bridge()
    bridge.load_sensitive_values(
        {"qq": {"qq_main": {"ws_token": "super-secret-token"}}}
    )
    bridge.apply_rules(config_io.load_config(rules_path)["rules"])

    async def _noop_send(*_args: Any, **_kwargs: Any) -> None:
        return None

    bridge._senders["qq_main"] = ("qq", _noop_send)
    bridge._senders["dc_main"] = ("discord", _noop_send)
    bridge._senders["tg_main"] = ("telegram", _noop_send)

    dm: Any = FakeDriverManager()
    pm: Any = FakePluginManager()
    dm.drivers["qq_main"] = FakeDriver()
    engine = ReloadEngine(bridge, config_path=config_path, driver_manager=dm)
    engine.seed()
    metrics = MetricsCollector()
    metrics.inc_message("qq", "qq_main", "recv")
    metrics.inc_message("discord", "dc_main", "sent")
    metrics.inc_rule_match("bridge_connect")
    event_bus = EventBus()

    register("fakedrv", FakeDriverConfig, FakeDriver)
    try:
        webui_dir = tmp_path / "ui"
        webui_dir.mkdir()
        (webui_dir / "index.html").write_text(
            "<html><body>NextBridge UI</body></html>", encoding="utf-8"
        )
        (webui_dir / "assets").mkdir()
        (webui_dir / "assets" / "app.js").write_text(
            "console.log('ok')", encoding="utf-8"
        )

        app = build_admin_app(
            version="0.4.0",
            bridge=bridge,
            driver_manager=dm,
            plugin_manager=pm,
            reload_engine=engine,
            metrics=metrics,
            event_bus=event_bus,
            admin_enabled=True,
            admin_user="admin",
            admin_password="secret-pass",
            webui_enabled=True,
            webui_dir=webui_dir,
        )
        yield {
            "app": app,
            "bridge": bridge,
            "engine": engine,
            "rules_path": rules_path,
            "config_path": config_path,
            "dm": dm,
            "event_bus": event_bus,
        }
    finally:
        unregister("fakedrv")
        audit.configure(None)
        db_engine.dispose()


@pytest.mark.asyncio
async def test_session_cookie_login_me_logout_and_basic_compat(env):
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=env["app"]),
        base_url="http://test",
    ) as client:
        me_before = await client.get("/auth/me")
        assert me_before.status_code == 200
        assert me_before.json()["data"]["authenticated"] is False

        # WebUI XHR 401 should NOT emit WWW-Authenticate header
        unauth = await client.get(
            "/summary", headers={"X-Requested-With": "NextBridge-WebUI"}
        )
        assert unauth.status_code == 401
        assert "www-authenticate" not in {k.lower() for k in unauth.headers}

        # Wrong password -> 401
        bad = await client.post(
            "/auth/login", json={"username": "admin", "password": "wrong"}
        )
        assert bad.status_code == 401

        # Correct login sets HttpOnly session cookie
        login = await client.post(
            "/auth/login", json={"username": "admin", "password": "secret-pass"}
        )
        assert login.status_code == 200
        set_cookie = login.headers.get("set-cookie", "").lower()
        assert "nb_session=" in set_cookie
        assert "httponly" in set_cookie

        me_after = await client.get("/auth/me")
        assert me_after.json()["data"]["authenticated"] is True
        assert me_after.json()["data"]["method"] == "cookie"

        summary = await client.get("/summary")
        assert summary.status_code == 200
        assert summary.json()["data"]["metrics"]["totals"]["recv"] == 1
        assert summary.json()["data"]["metrics"]["totals"]["sent"] == 1
        assert summary.json()["data"]["counts"]["rules"] == 2

        logout = await client.post("/auth/logout")
        assert logout.status_code == 200
        me_gone = await client.get("/auth/me")
        assert me_gone.json()["data"]["authenticated"] is False


@pytest.mark.asyncio
async def test_login_rate_limiting(env):
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=env["app"]),
        base_url="http://test",
    ) as client:
        for _ in range(8):
            r = await client.post(
                "/auth/login", json={"username": "admin", "password": "nope"}
            )
            assert r.status_code == 401
        blocked = await client.post(
            "/auth/login", json={"username": "admin", "password": "secret-pass"}
        )
        assert blocked.status_code == 429
        assert blocked.json()["error"]["code"] == "rate_limited"


@pytest.mark.asyncio
async def test_if_match_conflict_guard(env):
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=env["app"]),
        base_url="http://test",
        auth=("admin", "secret-pass"),
    ) as client:
        conflict = await client.post(
            "/admin/rules",
            json={"id": "r_bad", "type": "forward"},
            headers={"If-Match": '"deadbeef"'},
        )
        assert conflict.status_code == 409


@pytest.mark.asyncio
async def test_dry_run_routing_simulator(env):
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=env["app"]),
        base_url="http://test",
        auth=("admin", "secret-pass"),
    ) as client:
        resp = await client.post(
            "/admin/rules/test",
            json={
                "instance_id": "qq_main",
                "channel": {"group_id": "100"},
                "user": "Alice",
                "user_id": "42",
                "text": "hello world",
            },
        )
        assert resp.status_code == 200
        data = resp.json()["data"]
        assert data["matched_rules"] == 1
        by_id = {r["rule_id"]: r for r in data["results"]}
        assert by_id["bridge_connect"]["matched"] is True
        assert by_id["bridge_connect"]["deliveries"][0]["target_instance"] == "dc_main"
        assert (
            by_id["bridge_connect"]["deliveries"][0]["rich_header"]["title"] == "Alice"
        )
        assert by_id["deploy_only"]["matched"] is False
        assert by_id["deploy_only"]["reason"] == "keyword_mismatch"

        # Test keyword match + sensitive blocking
        resp2 = await client.post(
            "/admin/rules/test",
            json={
                "instance_id": "qq_main",
                "channel": {"group_id": "100"},
                "user": "Bob",
                "user_id": "99",
                "text": "deploy super-secret-token",
            },
        )
        by_id2 = {r["rule_id"]: r for r in resp2.json()["data"]["results"]}
        assert by_id2["deploy_only"]["matched"] is True
        assert by_id2["deploy_only"]["deliveries"][0]["blocked_sensitive"] is True


@pytest.mark.asyncio
async def test_logs_redact_secrets_and_audit_and_bindings(env):
    nb_log.get_logger("test").info("leaky message super-secret-token")
    msg_db().create_binding_code("CODE123", "qq_main", "u100")
    msg_db().consume_binding_code("CODE123", "dc_main", "d200")

    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=env["app"]),
        base_url="http://test",
        auth=("admin", "secret-pass"),
    ) as client:
        logs = (await client.get("/logs?limit=50")).json()["data"]["logs"]
        matching = [l for l in logs if "leaky message" in l["message"]]
        assert matching
        assert "super-secret-token" not in matching[-1]["message"]
        assert "***" in matching[-1]["message"]

        bindings = (await client.get("/bindings")).json()["data"]["bindings"]
        assert len(bindings) == 1
        assert len(bindings[0]["members"]) == 2

        removed = await client.delete("/admin/bindings/qq_main/u100")
        assert removed.status_code == 200
        assert removed.json()["data"]["removed"] is True

        audit_entries = (await client.get("/audit")).json()["data"]["entries"]
        assert any(e["event"] == "binding.delete" for e in audit_entries)


@pytest.mark.asyncio
async def test_binding_api_create_append_conflict_delete_and_audit(env):
    for instance_id in ("dc_main", "tg_main", "feishu_main"):
        env["dm"].drivers[instance_id] = FakeDriver()

    def account(instance_id: str, user_id: str) -> dict[str, str]:
        return {"instance_id": instance_id, "platform_user_id": user_id}

    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=env["app"]),
        base_url="http://test",
        auth=("admin", "secret-pass"),
        headers={"User-Agent": "BindingConsole/1.0"},
    ) as client:
        created = await client.post(
            "/admin/bindings",
            json={
                "source": account("qq_main", " u100 "),
                "target": account("dc_main", "d200"),
            },
        )
        assert created.status_code == 200, created.text
        global_id = created.json()["data"]["global_user_id"]
        assert global_id

        appended_source = await client.post(
            "/admin/bindings",
            json={
                "source": account("qq_main", "u100"),
                "target": account("feishu_main", "f400"),
            },
        )
        assert appended_source.status_code == 200, appended_source.text
        assert appended_source.json()["data"]["global_user_id"] == global_id

        appended_target = await client.post(
            "/admin/bindings",
            json={
                "source": account("tg_main", "t300"),
                "target": account("qq_main", "u100"),
            },
        )
        assert appended_target.status_code == 200, appended_target.text
        assert appended_target.json()["data"]["global_user_id"] == global_id

        groups = (await client.get("/bindings")).json()["data"]["bindings"]
        assert len(groups) == 1
        assert groups[0]["global_user_id"] == global_id
        assert {
            member["instance_id"]: member["platform_user_id"]
            for member in groups[0]["members"]
        } == {
            "qq_main": "u100",
            "dc_main": "d200",
            "feishu_main": "f400",
            "tg_main": "t300",
        }

        second = await client.post(
            "/admin/bindings",
            json={
                "source": account("qq_main", "u101"),
                "target": account("dc_main", "d201"),
            },
        )
        assert second.status_code == 200, second.text
        second_id = second.json()["data"]["global_user_id"]
        assert second_id != global_id

        duplicate = await client.post(
            "/admin/bindings",
            json={
                "source": account("qq_main", "u100"),
                "target": account("dc_main", "d200"),
            },
        )
        assert duplicate.status_code == 409
        assert duplicate.json()["error"]["code"] == "binding_conflict"
        assert "already linked to each other" in duplicate.json()["error"]["message"]

        both_bound = await client.post(
            "/admin/bindings",
            json={
                "source": account("qq_main", "u100"),
                "target": account("dc_main", "d201"),
            },
        )
        assert both_bound.status_code == 409
        assert both_bound.json()["error"]["code"] == "binding_conflict"
        assert "linked to other groups" in both_bound.json()["error"]["message"]

        occupied = await client.post(
            "/admin/bindings",
            json={
                "source": account("qq_main", "u100"),
                "target": account("dc_main", "d202"),
            },
        )
        assert occupied.status_code == 409
        assert occupied.json()["error"]["code"] == "binding_conflict"

        removed = await client.delete("/admin/bindings/dc_main/d200")
        assert removed.status_code == 200, removed.text
        assert removed.json()["data"] == {
            "removed": True,
            "instance_id": "dc_main",
            "platform_user_id": "d200",
        }
        groups = {
            group["global_user_id"]: group
            for group in (await client.get("/bindings")).json()["data"]["bindings"]
        }
        assert set(groups) == {global_id, second_id}
        assert {
            member["instance_id"]: member["platform_user_id"]
            for member in groups[global_id]["members"]
        } == {
            "qq_main": "u100",
            "feishu_main": "f400",
            "tg_main": "t300",
        }
        assert len(groups[second_id]["members"]) == 2

        missing = await client.delete("/admin/bindings/dc_main/d200")
        assert missing.status_code == 404
        assert missing.json()["error"]["code"] == "binding_not_found"

        entries = (await client.get("/audit")).json()["data"]["entries"]
        adds = [entry for entry in entries if entry["event"] == "binding.add"]
        assert len(adds) == 4
        assert sum(entry["target"] == global_id for entry in adds) == 3
        assert sum(entry["target"] == second_id for entry in adds) == 1
        assert all(
            entry["actor"] == "admin"
            and entry["result"] == "ok"
            and entry["user_agent"] == "BindingConsole/1.0"
            for entry in adds
        )
        deletes = [entry for entry in entries if entry["event"] == "binding.delete"]
        assert len(deletes) == 1
        assert deletes[0]["target"] == "dc_main:d200"
        assert deletes[0]["actor"] == "admin"
        assert deletes[0]["result"] == "ok"
        assert deletes[0]["user_agent"] == "BindingConsole/1.0"


@pytest.mark.asyncio
async def test_binding_api_rejects_invalid_requests(env):
    env["dm"].drivers["dc_main"] = FakeDriver()
    invalid_payloads = [
        {},
        {"source": {"instance_id": "qq_main", "platform_user_id": "u1"}},
        {
            "source": "bad",
            "target": {"instance_id": "dc_main", "platform_user_id": "d2"},
        },
        {
            "source": {"instance_id": "qq_main", "platform_user_id": "  "},
            "target": {"instance_id": "dc_main", "platform_user_id": "d2"},
        },
        {
            "source": {"instance_id": "qq_main", "platform_user_id": 123},
            "target": {"instance_id": "dc_main", "platform_user_id": "d2"},
        },
        {
            "source": {"instance_id": "qq_main"},
            "target": {"instance_id": "dc_main", "platform_user_id": "d2"},
        },
        {
            "source": {"instance_id": "missing", "platform_user_id": "u1"},
            "target": {"instance_id": "dc_main", "platform_user_id": "d2"},
        },
        {
            "source": {"instance_id": "qq_main", "platform_user_id": "u1"},
            "target": {"instance_id": "missing", "platform_user_id": "d2"},
        },
    ]
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=env["app"]),
        base_url="http://test",
        auth=("admin", "secret-pass"),
    ) as client:
        for payload in invalid_payloads:
            response = await client.post("/admin/bindings", json=payload)
            assert response.status_code == 400, (payload, response.text)
            assert response.json()["error"]["code"] == "invalid_binding"

        same_instance = await client.post(
            "/admin/bindings",
            json={
                "source": {"instance_id": "qq_main", "platform_user_id": "u1"},
                "target": {"instance_id": "qq_main", "platform_user_id": "u2"},
            },
        )
        assert same_instance.status_code == 409
        assert same_instance.json()["error"]["code"] == "binding_conflict"
        assert "two different instances" in same_instance.json()["error"]["message"]

        assert (await client.get("/bindings")).json()["data"]["bindings"] == []
        entries = (await client.get("/audit")).json()["data"]["entries"]
        assert not any(entry["event"] == "binding.add" for entry in entries)


@pytest.mark.asyncio
async def test_raw_config_validate_and_save_and_driver_upsert(env):
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=env["app"]),
        base_url="http://test",
        auth=("admin", "secret-pass"),
    ) as client:
        raw_res = (await client.get("/admin/config/raw")).json()["data"]
        assert raw_res["format"] == "yaml"
        sha = raw_res["sha256"]

        # Reject empty admin password when admin is enabled
        bad_yaml = raw_res["content"].replace("password: secret-pass", "password: ''")
        bad_val = await client.post(
            "/admin/config/validate", json={"content": bad_yaml}
        )
        assert bad_val.status_code == 400

        # Modify a non-hot-reloadable key (command_prefix stays, add log level)
        updated_yaml = raw_res["content"].replace(
            "command_prefix: nb", "command_prefix: mx"
        )
        put_res = await client.put(
            "/admin/config/raw",
            json={"content": updated_yaml, "apply_reload": True},
            headers={"If-Match": f'"{sha}"'},
        )
        assert put_res.status_code == 200, put_res.text
        assert put_res.json()["data"]["saved"] is True
        assert env["bridge"].command_prefix == "mx"
        assert env["config_path"].with_name("config.yaml.bak").is_file()

        # Structured driver upsert preserves secret when "***" is passed
        # Use registered fakedrv platform
        add_drv = await client.put(
            "/admin/drivers/fakedrv/fk1",
            json={
                "config": {
                    "ws_url": "ws://127.0.0.1:4001",
                    "ws_token": "tok-123",
                    "webhook_url": "https://example.test/hook",
                }
            },
        )
        assert add_drv.status_code == 200, add_drv.text
        masked = (await client.get("/config")).json()["data"]["config"]["fakedrv"][
            "fk1"
        ]
        assert masked["webhook_url"] == "***"
        upd_drv = await client.put(
            "/admin/drivers/fakedrv/fk1",
            json={"config": {**masked, "ws_url": "ws://127.0.0.1:4002"}},
        )
        assert upd_drv.status_code == 200, upd_drv.text
        disk = config_io.load_config(env["config_path"])
        assert disk["fakedrv"]["fk1"]["webhook_url"] == "https://example.test/hook"
        assert disk["fakedrv"]["fk1"]["ws_token"] == "tok-123"
        assert disk["fakedrv"]["fk1"]["ws_url"] == "ws://127.0.0.1:4002"
        assert "# keep config comment" in env["config_path"].read_text(encoding="utf-8")

        blank = await client.put(
            "/admin/drivers/fakedrv/fk1", json={"config": {"ws_token": ""}}
        )
        assert blank.status_code == 200
        disk = config_io.load_config(env["config_path"])
        assert disk["fakedrv"]["fk1"]["ws_token"] == "tok-123"

        protected = await client.delete("/admin/drivers/global/plugins")
        assert protected.status_code == 400
        assert protected.json()["error"]["code"] == "invalid_platform"
        assert config_io.load_config(env["config_path"]) == disk

        del_drv = await client.delete("/admin/drivers/fakedrv/fk1")
        assert del_drv.status_code == 200


@pytest.mark.asyncio
async def test_webui_missing_build_keeps_api_available(tmp_path: Path, monkeypatch):
    assets = tmp_path / "webui_assets"
    monkeypatch.setattr("services.admin_api._DEFAULT_WEBUI_DIR", assets)
    app = FastAPI()
    app.mount(
        "/proxy/_nextbridge",
        build_admin_app(
            version="test",
            admin_enabled=True,
            admin_user="管理员",
            admin_password="口令",
            webui_enabled=True,
        ),
    )
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app),
        base_url="https://test/proxy/_nextbridge/",
    ) as client:
        page = await client.get("ui", follow_redirects=True)
        assert page.status_code == 503
        assert page.headers["cache-control"] == "no-store"
        assert "pnpm --dir webui install" in page.text
        assert "pnpm --dir webui run build" in page.text
        assert (await client.get("ui/assets/missing.js")).status_code == 404
        assert (await client.get("health")).status_code == 200
        assert (await client.get("summary")).status_code == 401
        login = await client.post(
            "auth/login", json={"username": "管理员", "password": "口令"}
        )
        assert login.status_code == 200
        assert "Path=/proxy/_nextbridge" in login.headers["set-cookie"]
        assert "Secure" in login.headers["set-cookie"]
        assert (await client.get("summary")).status_code == 200
        assert (await client.post("auth/logout")).status_code == 200
        assert (await client.get("summary")).status_code == 401

        # Building after startup should not require restarting the server.
        assets.mkdir()
        (assets / "index.html").write_text("NextBridge UI", encoding="utf-8")
        assert (await client.get("ui/")).text == "NextBridge UI"


@pytest.mark.asyncio
async def test_webui_static_serving_and_fail_closed(env):
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=env["app"]),
        base_url="http://test",
    ) as client:
        redir = await client.get("/ui", follow_redirects=False)
        assert redir.status_code == 307
        assert redir.headers["location"].endswith("/ui/")

        index = await client.get("/ui/")
        assert index.status_code == 200
        assert "NextBridge UI" in index.text

        asset = await client.get("/ui/assets/app.js")
        assert asset.status_code == 200
        assert "immutable" in asset.headers.get("cache-control", "")

        # Encode the dots so httpx does not normalize them before dispatch.
        traversal = await client.get("/ui/%2e%2e/config.yaml")
        assert traversal.status_code == 404

    disabled_app = build_admin_app(
        version="0.4.0", admin_enabled=False, webui_enabled=True
    )
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=disabled_app),
        base_url="http://test",
    ) as client:
        assert (await client.get("/health")).status_code == 200
        assert (await client.get("/ui/")).status_code == 404
        assert (await client.get("/auth/me")).status_code == 404
        assert (await client.get("/summary")).status_code == 404


@pytest.mark.asyncio
async def test_sse_stream_emits_connected_event(env):
    import asyncio
    import base64

    auth_token = base64.b64encode(b"admin:secret-pass").decode("ascii")
    status_code = None
    headers = {}
    received = {}
    disconnect_event = asyncio.Event()
    subscriptions = len(nb_log._log_subscribers)
    bus = env["event_bus"]
    handlers = list(bus._handlers.get("bridge.message", []))

    async def receive():
        await disconnect_event.wait()
        return {"type": "http.disconnect"}

    async def send(message):
        nonlocal status_code, headers
        if message["type"] == "http.response.start":
            status_code = message["status"]
            headers = dict(message["headers"])
        elif message["type"] == "http.response.body" and message.get("body"):
            lines = message["body"].decode().splitlines()
            event = lines[0].removeprefix("event: ")
            received[event] = json.loads(lines[1].removeprefix("data: "))
            if event == "connected":
                await bus.emit_await("bridge.message", text="super-secret-token")
                nb_log.get_logger("webui-test").info("event\nwith newline")
            if {"bridge.message", "log"} <= received.keys():
                disconnect_event.set()

    scope = {
        "type": "http",
        "asgi": {"version": "3.0"},
        "http_version": "1.1",
        "method": "GET",
        "scheme": "http",
        "path": "/stream",
        "raw_path": b"/stream",
        "query_string": b"",
        "headers": [(b"authorization", f"Basic {auth_token}".encode("latin-1"))],
        "client": ("127.0.0.1", 12345),
        "server": ("test", 80),
    }
    await asyncio.wait_for(env["app"](scope, receive, send), timeout=5.0)
    assert status_code == 200
    assert headers[b"content-type"].startswith(b"text/event-stream")
    assert headers[b"cache-control"] == b"no-cache"
    assert headers[b"x-accel-buffering"] == b"no"
    assert next(iter(received)) == "connected"
    assert received["bridge.message"]["text"] == "***"
    assert received["log"]["message"] == "event\nwith newline"
    assert len(nb_log._log_subscribers) == subscriptions
    assert bus._handlers["bridge.message"] == handlers


@pytest.mark.asyncio
async def test_raw_file_errors_and_platform_status(env, monkeypatch):
    path = env["config_path"]
    original = path.read_bytes()

    def denied(*args, **kwargs):
        raise PermissionError("private path that should not be disclosed")

    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=env["app"]),
        base_url="http://test",
        auth=("admin", "secret-pass"),
    ) as client:
        with monkeypatch.context() as mp:
            mp.setattr(Path, "read_bytes", denied)
            response = await client.get("/admin/config/raw")
            assert response.status_code == 403
            assert response.json()["error"]["code"] == "config_permission_denied"
            assert "private path" not in response.text
        with monkeypatch.context() as mp:
            mp.setattr(config_io, "_atomic_write", denied)
            response = await client.put(
                "/admin/config/raw", json={"content": original.decode()}
            )
            assert response.status_code == 403
            assert response.json()["error"]["code"] == "config_permission_denied"
        for method in ("PUT", "DELETE"):
            response = await client.request(
                method, "/admin/drivers/unknown-platform/example", json={}
            )
            assert response.status_code == 400
            assert response.json()["error"]["code"] == "unknown_platform"
        assert (await client.delete("/admin/drivers/qq/absent")).status_code == 404
        assert path.read_bytes() == original
        path.write_bytes(b"\xff")
        response = await client.get("/admin/config/raw")
        assert response.status_code == 400
        assert response.json()["error"]["code"] == "config_encoding_error"
        path.unlink()
        assert (await client.get("/admin/config/raw")).status_code == 404


@pytest.mark.asyncio
async def test_raw_update_audits_changed_fields_and_request_not_credentials(env):
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=env["app"]),
        base_url="http://test",
        auth=("admin", "secret-pass"),
        headers={"User-Agent": "BridgeConsole/1.0", "X-Forwarded-For": "198.51.100.9"},
    ) as client:
        raw = (await client.get("/admin/config/raw")).json()["data"]
        content = (
            raw["content"]
            .replace("secret-pass", "private-change")
            .replace("command_prefix: nb", "command_prefix: nb\n  send_timeout: 12")
        )
        response = await client.put(
            "/admin/config/raw",
            json={"content": content, "apply_reload": False},
            headers={"If-Match": raw["sha256"]},
        )
        assert response.status_code == 200, response.text
        entries = (await client.get("/audit")).json()["data"]["entries"]
        change = next(row for row in entries if row["event"] == "config.raw_update")
        assert change["user_agent"] == "BridgeConsole/1.0"
        assert change["source_ip"] == "127.0.0.1"
        assert "private-change" not in str(change) and "secret-pass" not in str(change)
        assert (
            json.loads(change["before"])["changes"]["global.send_timeout"]
            == "[missing]"
        )
        after = json.loads(change["after"])["changes"]
        assert after["global.send_timeout"] == 12
        assert after["global.plugins.admin.password"] == "[redacted]"


@pytest.mark.parametrize(
    ("text", "fmt"),
    [('{"global": {}}', "json"), ("global: {}", "yaml"), ("[global]", "toml")],
)
def test_custom_config_suffix_format_detection(tmp_path, text, fmt):
    from services.webui_support import config_format_for_path, parse_raw_config_text

    path = tmp_path / "settings.conf"
    path.write_text(text, encoding="utf-8")
    assert config_format_for_path(path) == fmt
    assert (
        config_io.load_config(path)
        == parse_raw_config_text(text, path)
        == {"global": {}}
    )
    config_io.save_config({"global": {"send_timeout": 10}}, path)
    assert config_format_for_path(path) == fmt
    assert config_io.load_config(path)["global"]["send_timeout"] == 10
    with pytest.raises(config_io.UnknownConfigFormat):
        parse_raw_config_text("not a mapping", path)
    with pytest.raises(json.JSONDecodeError):
        parse_raw_config_text("global: {}", path.with_suffix(".json"))


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "fmt,ext", [("json", ".json"), ("yaml", ".yaml"), ("toml", ".toml")]
)
async def test_multiformat_config_and_rules_roundtrip(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, fmt: str, ext: str
):
    config_path = tmp_path / f"config{ext}"
    rules_path = tmp_path / f"rules{ext}"

    initial_cfg = {
        "global": {
            "command_prefix": "nb",
            "plugins": {
                "admin": {"enable": True, "user": "admin", "password": "secret"}
            },
        },
        "fakedrv": {"drv1": {"ws_url": "ws://127.0.0.1:3001", "ws_token": "tok1"}},
    }
    initial_rules = {
        "rules": [
            {
                "id": "r_keep",
                "type": "forward",
                "from": {"drv1": {"group_id": "1"}},
                "to": {"drv1": {"group_id": "2"}},
            },
            {
                "id": "r_edit",
                "type": "connect",
                "channels": {
                    "drv1": {"group_id": "10"},
                    "drv2": {"group_id": "20"},
                },
                "match": {"keywords": ["ping"]},
            },
        ]
    }

    if ext == ".yaml":
        config_path.write_text(
            "# top config comment\n"
            "global:\n"
            "  command_prefix: nb # inline global\n"
            "  plugins:\n"
            "    admin:\n"
            "      enable: true\n"
            "      user: admin\n"
            "      password: secret\n"
            "fakedrv:\n"
            "  drv1:\n"
            "    ws_url: ws://127.0.0.1:3001\n"
            "    ws_token: tok1\n",
            encoding="utf-8",
        )
        rules_path.write_text(
            "# top rules comment\n"
            "rules:\n"
            "  - id: r_keep # keep sibling comment\n"
            "    type: forward\n"
            "    from:\n"
            "      drv1:\n"
            "        group_id: '1'\n"
            "    to:\n"
            "      drv1:\n"
            "        group_id: '2'\n"
            "  - id: r_edit\n"
            "    type: connect\n"
            "    channels:\n"
            "      drv1:\n"
            "        group_id: '10'\n"
            "      drv2:\n"
            "        group_id: '20'\n"
            "    match:\n"
            "      keywords:\n"
            "        - ping\n",
            encoding="utf-8",
        )
    else:
        config_io.save_config(initial_cfg, config_path)
        config_io.save_config(initial_rules, rules_path)

    monkeypatch.setattr("services.reload.config_io.find_rules", lambda _d: rules_path)

    bridge = Bridge()
    bridge.apply_rules(config_io.load_config(rules_path)["rules"])
    dm: Any = FakeDriverManager()
    pm: Any = FakePluginManager()
    engine = ReloadEngine(bridge, config_path=config_path, driver_manager=dm)
    engine.seed()

    class OptionalFieldDriverConfig(BaseModel):
        ws_url: str = "ws://127.0.0.1:3001"
        ws_token: str = ""
        proxy: str | None = None

    register("fakedrv", OptionalFieldDriverConfig, FakeDriver)
    try:
        app = build_admin_app(
            version="0.4.0",
            bridge=bridge,
            driver_manager=dm,
            plugin_manager=pm,
            reload_engine=engine,
            metrics=MetricsCollector(),
            event_bus=EventBus(),
            admin_enabled=True,
            admin_user="admin",
            admin_password="secret",
            webui_enabled=False,
        )
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://test",
            auth=("admin", "secret"),
        ) as client:
            cfg_res = (await client.get("/config")).json()["data"]
            assert cfg_res["format"] == fmt

            rules_res = (await client.get("/rules")).json()["data"]
            assert rules_res["format"] == fmt

            raw_res = (await client.get("/admin/config/raw")).json()["data"]
            assert raw_res["format"] == fmt
            val_res = await client.post(
                "/admin/config/validate", json={"content": raw_res["content"]}
            )
            assert val_res.status_code == 200, val_res.text

            put_raw = await client.put(
                "/admin/config/raw",
                json={"content": raw_res["content"], "apply_reload": True},
                headers={"If-Match": f'"{raw_res["sha256"]}"'},
            )
            assert put_raw.status_code == 200, put_raw.text

            patch_res = await client.patch("/admin/config", json={"send_timeout": 4.5})
            assert patch_res.status_code == 200, patch_res.text

            # TOML must not crash when optional fields are null/None
            drv_res = await client.put(
                "/admin/drivers/fakedrv/fk_none",
                json={
                    "config": {
                        "ws_url": "ws://127.0.0.1:4099",
                        "ws_token": "tok-none",
                        "proxy": None,
                    }
                },
            )
            assert drv_res.status_code == 200, drv_res.text

            # PUT /admin/rules/{id} replaces entire rule and strips None for TOML
            replace_res = await client.put(
                "/admin/rules/r_edit",
                json={
                    "id": "r_edit",
                    "type": "forward",
                    "from": {"drv1": {"group_id": "10"}},
                    "to": {"drv2": {"group_id": "20"}},
                    "match": None,
                },
            )
            assert replace_res.status_code == 200, replace_res.text

            disk_cfg = config_io.load_config(config_path)
            assert disk_cfg["global"]["send_timeout"] == 4.5
            assert disk_cfg["fakedrv"]["fk_none"]["ws_url"] == "ws://127.0.0.1:4099"

            disk_rules = config_io.load_config(rules_path)
            by_id = {r["id"]: r for r in disk_rules["rules"]}
            assert by_id["r_edit"]["type"] == "forward"
            assert "channels" not in by_id["r_edit"]
            assert by_id["r_edit"].get("match") is None

            if ext == ".yaml":
                assert "# top config comment" in config_path.read_text(encoding="utf-8")
                assert "# inline global" in config_path.read_text(encoding="utf-8")
                rules_txt = rules_path.read_text(encoding="utf-8")
                assert "# top rules comment" in rules_txt
                assert "# keep sibling comment" in rules_txt
    finally:
        unregister("fakedrv")


@pytest.mark.asyncio
async def test_add_binding_without_driver_manager(env):
    app = build_admin_app(
        version="0.4.0",
        bridge=env["bridge"],
        reload_engine=env["engine"],
        driver_manager=None,
        admin_enabled=True,
        admin_user="admin",
        admin_password="secret-pass",
    )
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app),
        base_url="http://test",
        auth=("admin", "secret-pass"),
    ) as client:
        response = await client.post(
            "/admin/bindings",
            json={
                "source": {"instance_id": "qq_main", "platform_user_id": "u1"},
                "target": {"instance_id": "dc_main", "platform_user_id": "u2"},
            },
        )
        assert response.status_code == 503
        assert response.json()["error"]["code"] == "driver_manager_unavailable"


@pytest.mark.asyncio
async def test_raw_rules_and_global_form_endpoints(env):
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=env["app"]),
        base_url="http://test",
        auth=("admin", "secret-pass"),
    ) as client:
        raw_rules = (await client.get("/admin/rules/raw")).json()["data"]
        assert raw_rules["format"] == "yaml"
        assert raw_rules["sha256"]

        invalid = await client.post(
            "/admin/rules/validate", json={"content": "rules: not-a-list\n"}
        )
        assert invalid.status_code == 400

        validated = await client.post(
            "/admin/rules/validate", json={"content": raw_rules["content"]}
        )
        assert validated.status_code == 200
        assert validated.json()["data"]["valid"] is True

        saved = await client.put(
            "/admin/rules/raw",
            json={"content": raw_rules["content"]},
            headers={"If-Match": f'"{raw_rules["sha256"]}"'},
        )
        assert saved.status_code == 200, saved.text
        assert env["rules_path"].with_name("rules.yaml.bak").is_file()

        # Global form endpoint preserves secrets and deep-merges nested sections
        config = (await client.get("/config")).json()["data"]
        global_res = await client.put(
            "/admin/config/global",
            json={
                "global": {
                    "command_prefix": "nb",
                    "log": {"memory_limit": 501},
                    "plugins": {"admin": {"password": "***", "user": "admin"}},
                }
            },
            headers={"If-Match": f'"{config["sha256"]}"'},
        )
        assert global_res.status_code == 200, global_res.text
        data = global_res.json()["data"]
        assert data["restart_required"] is True
        assert "log" in data["restart_keys"]
        disk = config_io.load_config(env["config_path"])
        assert disk["global"]["log"]["memory_limit"] == 501
        assert disk["global"]["plugins"]["admin"]["password"] == "secret-pass"
