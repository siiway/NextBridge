from __future__ import annotations

import json
from collections import deque
from unittest.mock import Mock

import pytest
from starlette.requests import Request

from services import audit, logger


@pytest.fixture(autouse=True)
def isolated_audit(monkeypatch):
    monkeypatch.setattr(audit, "_audit_buffer", deque(maxlen=200))
    monkeypatch.setattr(logger, "_sensitive", set())
    yield
    audit.configure(None)


def test_request_metadata_is_minimal_and_identical_in_all_sinks(tmp_path):
    bus = Mock()
    audit.configure(str(tmp_path), event_bus=bus)
    logger.register_sensitive(frozenset({'private"value'}))
    request = Request(
        {
            "type": "http",
            "client": ("2001:db8::1", 1234),
            "headers": [
                (b"authorization", b"Bearer auth-secret"),
                (b"cookie", b"session=cookie-secret"),
                (b"x-forwarded-for", b"203.0.113.1"),
                (b"forwarded", b"for=203.0.113.2"),
                (b"x-real-ip", b"203.0.113.3"),
                (
                    b"user-agent",
                    b'Client/1.2 {x}<fake>\n\r\0\x1bprivate"value' + b"x" * 300,
                ),
            ],
        }
    )
    before, after = audit.config_diff(
        {"global": {"plugins": {"admin": {"password": "old-secret"}}}},
        {"global": {"plugins": {"admin": {"password": "new-secret"}}}},
    )
    entry = audit.record(
        "config.raw_update",
        request=request,
        before=before,
        after=after,
        actor='private"value',
        error='failure private"value',
    )
    assert audit.client_ip(request) == entry["source_ip"] == "2001:db8::1"
    agent = entry["user_agent"]
    assert agent.startswith("Client/1.2 {x}<fake>") and agent.isprintable()
    assert len(agent) == 256 and agent.endswith("...")
    assert entry["actor"] == "***" and entry["error"] == "failure ***"
    assert "secret" not in str(entry) and "private" not in str(entry)
    assert "203.0.113" not in str(entry)
    assert json.loads((tmp_path / "audit.log").read_text(encoding="utf-8")) == entry
    assert audit.get_recent_entries() == [entry]
    bus.emit.assert_called_once_with(
        "audit.config.raw_update", **{k: v for k, v in entry.items() if k != "event"}
    )
    audit.configure(None)
    assert audit.get_recent_entries() == [entry]


def test_missing_peer_and_legacy_source_ip():
    request = Request({"type": "http", "headers": [(b"x-forwarded-for", b"fake")]})
    entry = audit.record("auth.login", request=request)
    assert entry["source_ip"] == entry["user_agent"] == ""
    legacy = audit.record("auth.login", source_ip="127.0.0.1")
    assert legacy["source_ip"] == "127.0.0.1" and legacy["user_agent"] == ""


def test_config_diff_only_exposes_safe_values_and_changed_paths():
    before, after = audit.config_diff(
        {
            "global": {
                "http": {"port": 9080, "host": "localhost"},
                "log": {"level": "INFO"},
                "plugins": {"admin": {"password": "old-secret"}},
                "proxy": "https://user:secret@example.invalid",
            }
        },
        {
            "global": {
                "http": {"port": 9081, "host": "localhost"},
                "log": {"level": "DEBUG"},
                "plugins": {"admin": {"password": "new-secret"}},
                "strict_echo_match": True,
                "database": {"url": "postgresql://user:secret@example.invalid/db"},
            }
        },
    )
    assert not before["truncated"] and not after["truncated"]
    assert before["changes"] == {
        "global.http.port": 9080,
        "global.log.level": "INFO",
        "global.plugins.admin.password": "[redacted]",
        "global.proxy": "[redacted]",
        "global.strict_echo_match": "[missing]",
        "global.database.url": "[missing]",
    }
    assert after["changes"] == {
        "global.http.port": 9081,
        "global.log.level": "DEBUG",
        "global.plugins.admin.password": "[redacted]",
        "global.proxy": "[missing]",
        "global.strict_echo_match": True,
        "global.database.url": "[redacted]",
    }


def test_config_diff_never_logs_third_party_keys_or_values():
    raw = {
        "private-platform": {
            "private-instance": {
                "private-key": {"private-header": "private-value"},
                "send_timeout": 12345,
                "level": "DEBUG",
            }
        },
        "global": {
            "plugins": {
                "config": {"private-plugin": {"option": ["private-value"]}},
                "admin": {"password": False},
            },
            "private-field": True,
        },
    }
    before, after = audit.config_diff({}, raw)
    assert before["changes"].keys() == after["changes"].keys()
    assert "drivers[0].instances[0].fields[0]" in after["changes"]
    assert "global.plugins.config" in after["changes"]
    assert set(before["changes"].values()) == {"[missing]"}
    assert set(after["changes"].values()) == {"[redacted]"}
    assert "private" not in str((before, after))
    unchanged = {"changes": {}, "truncated": False}
    assert audit.config_diff(raw, raw) == (unchanged, unchanged)


def test_config_diff_stays_valid_json_when_truncated(tmp_path):
    audit.configure(str(tmp_path))
    raw = {"platform": {"instance": {f"name{i}": "sensitive" for i in range(500)}}}
    before, after = audit.config_diff({}, raw)
    assert before["truncated"] and after["truncated"]
    assert 0 < len(before["changes"]) < 500
    assert before["changes"].keys() == after["changes"].keys()
    audit.record("config.raw_update", before=before, after=after)
    entry = audit.get_recent_entries()[0]
    assert json.loads(entry["before"]) == before
    assert json.loads(entry["after"]) == after
    assert max(len(entry["before"]), len(entry["after"])) <= 500


def test_registered_secrets_masked_before_json_escaping_and_truncation():
    secret = 'credential"' + "x" * 600
    logger.register_sensitive(frozenset({secret}))
    entry = audit.record("config.update", after={"option": [secret]})
    assert json.loads(entry["after"]) == {"option": ["***"]}
