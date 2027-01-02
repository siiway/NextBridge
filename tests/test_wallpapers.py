from __future__ import annotations

import base64
import io

import httpx
import pytest
from PIL import Image

from services import config_io
from services.admin_api import build_admin_app

AUTH = ("admin", "test-password")


@pytest.fixture
def server(tmp_path, monkeypatch):
    monkeypatch.setenv("NEXTBRIDGE_DATA_PATH", str(tmp_path))

    def start(*, admin=True, webui=True):
        app = build_admin_app(
            version="test",
            admin_enabled=admin,
            webui_enabled=webui,
            admin_user=AUTH[0],
            admin_password=AUTH[1],
        )
        return httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://test"
        )

    return start


def upload():
    buffer = io.BytesIO()
    Image.new("RGB", (16, 8), "navy").save(buffer, format="PNG")
    return {
        "source": "upload",
        "label": "private filename",
        "data": "data:image/png;base64," + base64.b64encode(buffer.getvalue()).decode(),
    }


@pytest.mark.asyncio
async def test_save_restart_and_reset(server, tmp_path):
    photo = upload()
    payload = {
        "items": [
            photo,
            {
                "source": "url",
                "url": "https://example.org/bg.jpg",
                "label": "private note",
            },
        ],
        "rotationEnabled": False,
        "order": "random",
        "blurStrength": 7,
        "intervalSeconds": 15,
    }
    async with server() as client:
        initial = (await client.get("/wallpapers")).json()["data"]
        assert initial["config"] is None
        assert (await client.get("/admin/wallpapers")).status_code == 401
        assert (await client.put("/admin/wallpapers", json=payload)).status_code == 401
        assert (await client.delete("/admin/wallpapers")).status_code == 401
        response = await client.put(
            "/admin/wallpapers",
            json=payload,
            auth=AUTH,
            headers={"If-Match": initial["revision"]},
        )
        assert response.status_code == 200, response.text
        saved = response.json()["data"]
        item = saved["config"]["items"][0]
        assert item["label"] == photo["label"] and "data" not in item
        asset = item["asset"]
        image_path = tmp_path / "webui" / "wallpapers" / asset
        assert image_path.read_bytes() == base64.b64decode(photo["data"].split(",")[1])
        assert "data:image" not in (tmp_path / "webui" / "wallpapers.json").read_text()

    # A fresh app and a separate cookie jar must see the published settings.
    async with server() as client:
        public = await client.get("/wallpapers")
        assert public.headers["cache-control"] == "no-store"
        assert "private" not in public.text and "data:image" not in public.text
        config = public.json()["data"]["config"]
        assert config["items"][0]["asset"] == asset and config["blurStrength"] == 7
        assert config["rotationEnabled"] is False and config["order"] == "random"
        assert (await client.get("/admin/wallpapers", auth=AUTH)).json()[
            "data"
        ] == saved
        picture = await client.get(f"/wallpapers/{asset}")
        assert picture.content == image_path.read_bytes()
        assert picture.headers["content-type"] == "image/png"
        assert picture.headers["x-content-type-options"] == "nosniff"
        assert (await client.get("/wallpapers/wallpapers.json")).status_code == 404
        stale = await client.delete(
            "/admin/wallpapers", auth=AUTH, headers={"If-Match": "default"}
        )
        assert stale.status_code == 409 and image_path.is_file()
        edited = {**saved["config"], "blurStrength": 21}
        changed = await client.put("/admin/wallpapers", json=edited, auth=AUTH)
        assert changed.json()["data"]["config"] == edited
        reset = await client.delete("/admin/wallpapers", auth=AUTH)
        assert reset.json()["data"] == initial
        assert not image_path.exists()
        assert (await client.get(f"/wallpapers/{asset}")).status_code == 404


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "item",
    [
        {"source": "url", "url": "//example.com/file.jpg"},
        {"source": "url", "url": "http://unsafe.example/image.jpg"},
        {"source": "url", "url": "https://user:secret@example.org/file.jpg"},
        {"source": "upload", "asset": "../config.yaml"},
        {"source": "upload", "asset": "a" * 64 + ".png"},
        {"source": "upload", "data": "data:image/png;base64,PHN2Zy8+"},
        {"source": "builtin", "builtin": "bridge", "url": "/etc/file"},
    ],
)
async def test_reject_unsafe_wallpaper_and_keep_published(server, item):
    async with server() as client:
        old = {"items": [{"source": "builtin", "builtin": "bridge"}]}
        published = await client.put("/admin/wallpapers", auth=AUTH, json=old)
        assert published.status_code == 200
        for invalid in ({"items": [item]}, {"items": []}, {**old, "blurStrength": 49}):
            result = await client.put("/admin/wallpapers", auth=AUTH, json=invalid)
            assert result.status_code == 400
        assert (
            await client.get("/admin/wallpapers", auth=AUTH)
        ).json() == published.json()


@pytest.mark.asyncio
async def test_reject_large_files_and_failed_publication(server, tmp_path, monkeypatch):
    async with server() as client:

        def fail_manifest(path, payload):
            if path.name == "wallpapers.json":
                raise PermissionError("secret file path")
            write(path, payload)

        write = config_io._atomic_write
        monkeypatch.setattr(config_io, "_atomic_write", fail_manifest)
        result = await client.put(
            "/admin/wallpapers", auth=AUTH, json={"items": [upload()]}
        )
        assert result.status_code == 500 and "secret file path" not in result.text
        assert not list((tmp_path / "webui" / "wallpapers").iterdir())
        assert (await client.get("/wallpapers")).json()["data"]["config"] is None
        monkeypatch.setattr("services.admin_api.MAX_REQUEST_BYTES", 64)
        assert (
            await client.put("/admin/wallpapers", auth=AUTH, json={"items": [upload()]})
        ).status_code == 413


@pytest.mark.asyncio
@pytest.mark.parametrize("admin,webui", [(False, True), (True, False)])
async def test_wallpaper_routes_disabled(server, admin, webui):
    async with server(admin=admin, webui=webui) as client:
        assert (await client.get("/wallpapers")).status_code == 404
        assert (
            await client.put("/admin/wallpapers", auth=AUTH, json={})
        ).status_code == 404
