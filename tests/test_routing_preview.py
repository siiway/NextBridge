from __future__ import annotations

import json
from unittest.mock import AsyncMock, MagicMock, call

import pytest

from services import db, logger
from services.bridge import Bridge
from services.message import NormalizedMessage
from services.routing_preview import simulate_routing


@pytest.fixture
def store(monkeypatch):
    store = MagicMock()
    store.get_global_user_id.return_value = "global-7"
    monkeypatch.setattr(db, "_msg_db_instance", store)
    monkeypatch.setattr(logger, "_sensitive", set())
    return store


def message(text="Deploy now"):
    return NormalizedMessage(
        instance_id="src",
        platform="qq",
        channel={"id": 1},
        user_id="42",
        nickname="A\u200blice",
        text=text,
        message_id="m1",
    )


def preview(bridge, msg):
    return simulate_routing(
        bridge,
        {
            "instance_id": msg.instance_id,
            "platform": msg.platform,
            "channel": msg.channel,
            "user": msg.nickname,
            "user_id": msg.user_id,
            "text": msg.text,
        },
    )


@pytest.mark.asyncio
@pytest.mark.parametrize("kind", ["connect", "forward"])
async def test_match_reasons_agree_with_real_dispatch(store, kind):
    bridge = Bridge()
    sender = AsyncMock(return_value=None)
    bridge.register_sender("dst", sender)
    metrics = MagicMock()
    bridge.set_metrics(metrics)
    cases = [
        ("keyword_mismatch", {"keywords": ["other"]}, "missing", 1),
        (
            "user_excluded",
            {"users": {"include": ["42"], "exclude": ["global-7"]}},
            "src",
            1,
        ),
        ("user_not_included", {"users": {"include": ["unknown"]}}, "src", 1),
        ("instance_not_in_rule", {}, "other", 1),
        ("channel_mismatch", {}, "src", 2),
        (
            "matched",
            {"keywords": ["deploy"], "users": {"include": ["global-7"]}},
            "src",
            "1",
        ),
    ]
    rules = []
    for reason, match, source, channel in cases:
        sources = {source: {"id": channel}}
        targets = {"dst": {"id": 3}}
        route = (
            {"channels": {**sources, **targets}}
            if kind == "connect"
            else {"from": sources, "to": targets}
        )
        rules.append({"id": reason, "type": kind, "match": match, **route})
    bridge.apply_rules(rules)
    msg = message()
    report = preview(bridge, msg)
    assert [r["reason"] for r in report["results"]] == [c[0] for c in cases]
    assert report["matched_rules"] == 1
    assert all(not r["deliveries"] for r in report["results"][:-1])
    delivery = report["results"][-1]["deliveries"][0]
    assert delivery["rich_header"]["title"] == "Alice"
    assert store.method_calls == [call.get_global_user_id("src", "42")] * 3
    sender.assert_not_called()
    assert not metrics.method_calls

    await bridge.on_message(msg)
    metrics.inc_rule_match.assert_called_once_with("matched")
    store.save_mapping.assert_called_once_with(
        "matched:src:m1", "src", msg.channel, "m1"
    )
    sender.assert_awaited_once()
    assert sender.await_args is not None
    assert sender.await_args.args == (
        delivery["target_channel"],
        delivery["formatted_text"],
    )
    assert sender.await_args.kwargs["rich_header"] == delivery["rich_header"]


@pytest.mark.asyncio
@pytest.mark.parametrize("kind", ["connect", "forward"])
@pytest.mark.parametrize("strict", [False, True])
async def test_target_format_echo_and_webhook_parity(store, kind, strict, monkeypatch):
    monkeypatch.setattr("services.cqface.resolve_cqface", lambda face: "smile")
    bridge = Bridge()
    bridge.strict_echo_match = strict
    senders = {
        key: AsyncMock(return_value=None) for key in ("src", "hook", "bot", "echo")
    }
    bridge._senders = {
        key: ("discord" if key == "hook" else "qq", sender)
        for key, sender in senders.items()
    }
    sources = {"src": {"id": 1}}
    targets = {
        "hook": {"id": 2, "webhook_url": "https://example.invalid/hook"},
        "bot": {"id": 3, "msg": {"bot_msg_format": "override {msg}"}},
        "echo": {"id": 1},
    }
    route = (
        {"channels": {**sources, **targets}}
        if kind == "connect"
        else {"from": sources, "to": targets}
    )
    bridge.apply_rules(
        [
            {
                "id": "mixed",
                "type": kind,
                **route,
                "msg": {
                    "webhook_msg_format": "hook {msg}",
                    "bot_msg_format": "bot {msg}",
                    "webhook_title": "{user}",
                },
            }
        ]
    )
    msg = message(":cqface1:")
    report = preview(bridge, msg)
    deliveries = {d["target_instance"]: d for d in report["results"][0]["deliveries"]}
    assert list(deliveries) == (["hook", "bot", "echo"] if strict else ["hook", "bot"])
    assert deliveries["hook"]["formatted_text"] == "hook :cqface1:"
    assert deliveries["bot"]["formatted_text"] == (
        "override smile" if kind == "connect" else "hook smile"
    )
    assert deliveries["hook"]["target_channel"]["webhook_url"] == "***"
    assert "https://example.invalid/hook" not in json.dumps(report)
    assert not store.method_calls
    assert all(not sender.called for sender in senders.values())

    await bridge.on_message(msg)
    for key, sender in senders.items():
        if key not in deliveries:
            sender.assert_not_awaited()
            continue
        sender.assert_awaited_once()
        assert sender.await_args is not None
        channel, text = sender.await_args.args
        delivery = deliveries[key]
        if key == "hook":
            assert channel == targets["hook"]
            assert channel["webhook_url"] == "https://example.invalid/hook"
        else:
            assert delivery["target_channel"] == channel
        assert delivery["formatted_text"] == text
        assert delivery["webhook_title"] == sender.await_args.kwargs["webhook_title"]


@pytest.mark.asyncio
async def test_blocked_delivery_redacts_entire_preview(store):
    bridge = Bridge()
    bridge.load_sensitive_values({"token": "private-value"})
    sender = AsyncMock(return_value=None)
    bridge.register_sender("dst", sender)
    bridge.apply_rules(
        [
            {
                "type": "connect",
                "channels": {
                    "src": {"id": 1},
                    "dst": {"id": 2, "options": [{"api_key": "rule-only-value"}]},
                },
                "msg": {
                    "msg_format": '<richheader title="{user}" content="{msg}"/> {msg}',
                    "webhook_title": "title: {msg}",
                },
            }
        ]
    )
    msg = message("deploy private-value")
    report = preview(bridge, msg)
    delivery = report["results"][0]["deliveries"][0]
    assert delivery["blocked_sensitive"] is True
    assert delivery["formatted_text"] == "*** (blocked sensitive)"
    assert "private-value" not in json.dumps(report)
    assert "rule-only-value" not in json.dumps(report)
    await bridge.on_message(msg)
    sender.assert_not_awaited()


def test_preview_never_initializes_database(monkeypatch):
    monkeypatch.setattr(db, "_msg_db_instance", None)
    constructor = MagicMock()
    monkeypatch.setattr(db, "MessageDB", constructor)
    bridge = Bridge()
    bridge.apply_rules(
        [
            {
                "from": {"src": {"id": 1}},
                "to": {"offline": {"id": 2}},
                "match": {"users": {"include": ["42"]}},
            }
        ]
    )
    report = preview(bridge, message())
    constructor.assert_not_called()
    assert report["results"][0]["deliveries"][0]["target_platform"] == "unknown"
