from __future__ import annotations

import json
from collections import deque

import pytest
from pydantic import ValidationError
from starlette.requests import Request

import services.audit as audit
from services import logger
from services.config_schema import GlobalConfig


@pytest.fixture(autouse=True)
def isolated_audit(monkeypatch):
    monkeypatch.setattr(audit, "_audit_buffer", deque(maxlen=200))
    monkeypatch.setattr(logger, "_sensitive", set())
    yield
    audit.configure(None)


def _request(
    headers: list[tuple[bytes, bytes]],
    client: tuple[str, int] | None = ("2001:db8::1", 1234),
) -> Request:
    scope: dict = {"type": "http", "headers": headers}
    if client is not None:
        scope["client"] = client
    return Request(scope)


def test_client_ip_header_defaults_to_none_and_ignores_forwarded_headers():
    assert GlobalConfig().http.client_ip_header is None
    request = _request(
        [
            (b"x-forwarded-for", b"203.0.113.1"),
            (b"forwarded", b"for=203.0.113.2"),
            (b"x-real-ip", b"203.0.113.3"),
        ]
    )
    assert audit.client_ip(request) == "2001:db8::1"
    entry = audit.record("auth.login", request=request)
    assert entry["source_ip"] == "2001:db8::1"


def test_configured_client_ip_header_uses_first_value_and_sanitizes():
    audit.configure(None, client_ip_header="  X-Forwarded-For  ")
    request = _request([(b"x-forwarded-for", b" 203.0.113.7, 10.0.0.2 ")])
    assert audit.client_ip(request) == "203.0.113.7"
    entry = audit.record("auth.login", request=request)
    assert entry["source_ip"] == "203.0.113.7"

    control = _request([(b"x-forwarded-for", b" 203.0.113.8\x00 ")])
    assert audit.client_ip(control) == "203.0.113.8"

    long_value = _request([(b"x-forwarded-for", b"a" * 200)])
    assert audit.client_ip(long_value) == "a" * 128


def test_configured_client_ip_header_falls_back_to_peer():
    audit.configure(None, client_ip_header="X-Real-IP")
    request = _request([(b"x-real-ip", b"   "), (b"x-forwarded-for", b"203.0.113.1")])
    assert audit.client_ip(request) == "2001:db8::1"
    missing = _request([])
    assert audit.client_ip(missing) == "2001:db8::1"
    no_peer = _request([(b"x-real-ip", b"203.0.113.4")], client=None)
    assert audit.client_ip(no_peer) == "203.0.113.4"
    assert audit.client_ip(_request([], client=None)) == ""


def test_configure_resets_client_ip_header():
    audit.configure(None, client_ip_header="X-Real-IP")
    request = _request([(b"x-real-ip", b"203.0.113.5")])
    assert audit.client_ip(request) == "203.0.113.5"
    audit.configure(None)
    assert audit.client_ip(request) == "2001:db8::1"


def test_client_ip_header_config_validation():
    config = GlobalConfig.model_validate({"http": {"client_ip_header": " X-Real-IP "}})
    assert config.http.client_ip_header == "X-Real-IP"
    blank = GlobalConfig.model_validate({"http": {"client_ip_header": "   "}})
    assert blank.http.client_ip_header is None
    for invalid in (
        123,
        True,
        "X Forwarded For",
        "X-Forwarded-For:",
        "X\nForwarded",
        "客户端",
    ):
        with pytest.raises(ValidationError, match="client_ip_header"):
            GlobalConfig.model_validate({"http": {"client_ip_header": invalid}})


def test_numeric_config_values_keep_numeric_types():
    before, after = audit.config_diff(
        {
            "global": {
                "send_timeout": 2,
                "http": {"port": 9080},
                "log": {"retention_days": 7},
            }
        },
        {
            "global": {
                "send_timeout": 3.5,
                "http": {"port": 9081},
                "log": {"retention_days": 14},
            }
        },
    )
    assert before["changes"] == {
        "global.send_timeout": 2,
        "global.http.port": 9080,
        "global.log.retention_days": 7,
    }
    assert after["changes"] == {
        "global.send_timeout": 3.5,
        "global.http.port": 9081,
        "global.log.retention_days": 14,
    }
    assert type(after["changes"]["global.http.port"]) is int
    assert type(after["changes"]["global.log.retention_days"]) is int
    assert type(after["changes"]["global.send_timeout"]) is float
    encoded = json.loads(json.dumps(after))
    assert encoded["changes"]["global.send_timeout"] == 3.5
    assert encoded["changes"]["global.http.port"] == 9081


def test_non_numeric_config_values_are_redacted_without_error():
    before, after = audit.config_diff(
        {
            "global": {
                "send_timeout": 2.0,
                "http": {"port": 9080},
                "log": {"retention_days": 7},
            }
        },
        {
            "global": {
                "send_timeout": "2.0",
                "http": {"port": True},
                "log": {"retention_days": None},
            }
        },
    )
    assert before["changes"] == {
        "global.send_timeout": 2.0,
        "global.http.port": 9080,
        "global.log.retention_days": 7,
    }
    assert after["changes"] == {
        "global.send_timeout": "[redacted]",
        "global.http.port": "[redacted]",
        "global.log.retention_days": "[redacted]",
    }
    assert type(before["changes"]["global.send_timeout"]) is float
    assert json.loads(json.dumps(before))["changes"]["global.send_timeout"] == 2.0


def test_numeric_config_values_out_of_range_are_redacted():
    before, after = audit.config_diff(
        {
            "global": {
                "send_timeout": -1.0,
                "http": {"port": 1_000_000_001},
                "log": {"retention_days": float("nan")},
            }
        },
        {
            "global": {
                "send_timeout": 0.0,
                "http": {"port": 0},
                "log": {"retention_days": 1_000_000_000},
            }
        },
    )
    assert before["changes"] == {
        "global.send_timeout": "[redacted]",
        "global.http.port": "[redacted]",
        "global.log.retention_days": "[redacted]",
    }
    assert after["changes"] == {
        "global.send_timeout": 0.0,
        "global.http.port": 0,
        "global.log.retention_days": 1_000_000_000,
    }
    assert type(after["changes"]["global.send_timeout"]) is float
    assert type(after["changes"]["global.http.port"]) is int
