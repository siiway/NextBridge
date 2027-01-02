import httpx
import pytest

from tests.test_webui_api import env as env


@pytest.mark.asyncio
async def test_driver_create_conflicts_and_edit(env):
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=env["app"]),
        base_url="http://test",
        auth=("admin", "secret-pass"),
    ) as client:
        url = "/admin/drivers/fakedrv/new_driver"
        data = {"config": {"ws_url": "ws://localhost:4001"}}
        created = await client.put(f"{url}?create_only=true", json=data)
        assert created.status_code == 200, created.text
        before = env["config_path"].read_bytes()
        data["config"]["ws_url"] = "ws://localhost:4002"
        for path in (
            f"{url}?create_only=true&force=true",
            "/admin/drivers/fakedrv/qq_main?create_only=true",
            "/admin/drivers/fakedrv/qq_main",
        ):
            conflict = await client.put(path, json=data)
            assert conflict.status_code == 409, conflict.text
            assert env["config_path"].read_bytes() == before
        edited = await client.put(url, json=data)
        assert edited.status_code == 200, edited.text
        assert b"localhost:4002" in env["config_path"].read_bytes()
