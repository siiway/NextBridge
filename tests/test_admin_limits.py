from collections import deque
from unittest.mock import AsyncMock

import httpx
import pytest
from pydantic import ValidationError

from services import http_server, logger as log
from services.config_schema import GlobalConfig
from services.webui_support import SESSION_TTL_SECONDS


def test_admin_limit_defaults():
    config = GlobalConfig()
    assert config.plugins.admin.session_ttl_seconds == SESSION_TTL_SECONDS == 43_200
    assert config.log.memory_limit == log.DEFAULT_MEMORY_LIMIT == 300


@pytest.mark.parametrize("ttl, capacity", [(60, 1), (2_592_000, 10_000)])
def test_admin_limit_boundaries(ttl, capacity):
    config = GlobalConfig.model_validate(
        {
            "plugins": {"admin": {"session_ttl_seconds": ttl}},
            "log": {"memory_limit": capacity},
        }
    )
    assert config.plugins.admin.session_ttl_seconds == ttl
    assert config.log.memory_limit == capacity


@pytest.mark.parametrize("ttl", [59, 2_592_001, True, "600", 600.0])
def test_invalid_session_lifetime(ttl):
    with pytest.raises(ValidationError, match="session_ttl_seconds"):
        GlobalConfig.model_validate(
            {"plugins": {"admin": {"session_ttl_seconds": ttl}}}
        )


@pytest.mark.parametrize("capacity", [0, 10_001, True, "300", 300.0])
def test_invalid_memory_limit(capacity):
    with pytest.raises(ValidationError, match="memory_limit"):
        GlobalConfig.model_validate({"log": {"memory_limit": capacity}})
    with pytest.raises(ValueError):
        log.set_memory_limit(capacity)


def test_log_buffer_capacity_redaction_and_resize(monkeypatch):
    monkeypatch.setattr(log, "_log_buffer", deque(maxlen=300))
    monkeypatch.setattr(log, "_sensitive", {"private-value"})
    log.set_memory_limit(350)
    logger = log.get_logger("limit-test")
    for index in range(360):
        logger.debug("private-value {}", index)

    assert log.memory_limit() == 350
    entries = log.get_recent_logs(limit=100_000)
    assert [row["message"] for row in entries] == [f"*** {i}" for i in range(10, 360)]
    assert log.get_recent_logs(limit=320, name="LIMIT-test") == entries[-320:]
    assert log.get_recent_logs(limit=0) == entries[-1:]

    log.set_memory_limit(2)
    assert log.memory_limit() == 2
    assert log.get_recent_logs() == entries[-2:]
    log.set_memory_limit(400)
    assert log.get_recent_logs() == entries[-2:]


@pytest.mark.asyncio
async def test_shared_server_applies_session_lifetime(monkeypatch):
    monkeypatch.setattr(http_server, "_configure_uvicorn_logging", lambda level: None)
    monkeypatch.setattr(http_server.uvicorn.Server, "serve", AsyncMock())
    server = http_server.HttpServerManager(start_without_mounts=True)
    server.configure_admin(
        enabled=True, user="admin", password="test-pass", session_ttl_seconds=7200
    )
    await server.run()
    assert server._server is not None
    assert server._server.config.proxy_headers is False
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=server._root_app), base_url="http://test"
    ) as client:
        login = await client.post(
            "/_nextbridge/auth/login",
            json={"username": "admin", "password": "test-pass"},
        )
        assert login.status_code == 200
        assert login.json()["data"]["expires_in"] == 7200
        assert "max-age=7200" in login.headers["set-cookie"].lower()
