"""Server-owned login wallpaper manifest and content-addressed image files."""

from __future__ import annotations

import base64
import binascii
import hashlib
import io
import re
import threading
from pathlib import Path
from typing import Literal
from urllib.parse import urlsplit

from pydantic import BaseModel, ConfigDict, Field, model_validator

from services import config_io
from services.logger import get_logger

logger = get_logger("wallpapers")
MAX_IMAGE_BYTES = 2_000_000
MAX_IMAGES = 20
# JSON carries base64 only for newly uploaded images.
MAX_REQUEST_BYTES = MAX_IMAGES * ((MAX_IMAGE_BYTES + 2) // 3 * 4 + 16384)
_IMAGE_TYPES = ("jpeg", "png", "webp", "gif", "avif")
_ASSET = re.compile(r"[0-9a-f]{64}[.](jpeg|png|webp|gif|avif)")


class WallpaperConflict(Exception):
    """The currently published manifest is not the one that was edited."""


class WallpaperItem(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    source: Literal["builtin", "url", "upload"]
    label: str = Field(default="", max_length=255)
    builtin: Literal["bridge", "template"] | None = None
    url: str | None = Field(default=None, max_length=4096)
    asset: str | None = Field(default=None, max_length=72)
    data: str | None = Field(default=None, max_length=2_666_700)

    @model_validator(mode="after")
    def check_source(self) -> WallpaperItem:
        if (
            sum(v is not None for v in (self.builtin, self.url, self.asset, self.data))
            != 1
        ):
            raise ValueError("Expected one wallpaper source")
        if self.source == "builtin" and self.builtin:
            return self
        if self.source == "url" and self.url:
            url = self.url
            parsed = urlsplit(url)
            if (
                url != url.strip()
                or not url.isprintable()
                or "\\" in url
                or parsed.username is not None
                or parsed.password is not None
            ):
                raise ValueError("Invalid wallpaper URL")
            # URLs are loaded by browsers, never fetched by the server.
            if url.startswith("/") and not url.startswith("//"):
                return self
            if parsed.scheme == "https" and parsed.hostname and parsed.port != 0:
                return self
        if self.source == "upload" and (
            self.data or (self.asset and _ASSET.fullmatch(self.asset))
        ):
            return self
        raise ValueError("Invalid wallpaper source")


class Wallpapers(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    items: list[WallpaperItem] = Field(min_length=1, max_length=MAX_IMAGES)
    rotationEnabled: bool = True
    intervalSeconds: int = Field(default=8, ge=3, le=300)
    order: Literal["sequential", "random"] = "sequential"
    blurStrength: int = Field(default=14, ge=0, le=48)

    def assets(self) -> set[str]:
        return {item.asset for item in self.items if item.asset}


def _decode_image(data: str) -> tuple[str, bytes]:
    from PIL import Image

    header, _, encoded = data.partition(",")
    try:
        raw = base64.b64decode(encoded, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise ValueError("Invalid image encoding") from exc
    if not raw or len(raw) > MAX_IMAGE_BYTES:
        raise ValueError("Invalid image size")
    try:
        with Image.open(
            io.BytesIO(raw), formats=[x.upper() for x in _IMAGE_TYPES]
        ) as image:
            kind = (image.format or "").lower()
            if (
                header != f"data:image/{kind};base64"
                or image.width * image.height > 24_000_000
            ):
                raise ValueError("Invalid image type or dimensions")
            image.verify()
        # verify() alone accepts truncated JPEG data. Decode the first frame.
        with Image.open(io.BytesIO(raw), formats=[kind.upper()]) as image:
            image.load()
    except (OSError, SyntaxError, Image.DecompressionBombError) as exc:
        raise ValueError("Invalid wallpaper image") from exc
    return f"{hashlib.sha256(raw).hexdigest()}.{kind}", raw


class WallpaperStore:
    def __init__(self, directory: Path):
        self._manifest = directory / "wallpapers.json"
        self._images = directory / "wallpapers"
        self._lock = threading.Lock()

    def _read(self) -> tuple[Wallpapers | None, str]:
        try:
            raw = self._manifest.read_bytes()
        except FileNotFoundError:
            return None, "default"
        config = Wallpapers.model_validate_json(raw)
        if any(item.data is not None for item in config.items):
            raise ValueError("Unexpected inline wallpaper")
        return config, hashlib.sha256(raw).hexdigest()

    def snapshot(self, *, public: bool) -> dict:
        config, revision = self._read()
        # Original filenames and administrator notes do not belong on the login page.
        result = config.model_dump(exclude_none=True) if config else None
        if public and result:
            for item in result["items"]:
                item.pop("label", None)
        return {"config": result, "revision": revision}

    def image(self, name: str) -> tuple[bytes, str] | None:
        match = _ASSET.fullmatch(name)
        if not match:
            return None
        with self._lock:
            current, _ = self._read()
            if current is None or name not in current.assets():
                return None
            path = self._images / name
            if path.is_symlink() or not path.is_file():
                return None
            return path.read_bytes(), f"image/{match[1]}"

    def _remove_unused(self, names: set[str]) -> None:
        for name in names:
            try:
                (self._images / name).unlink(missing_ok=True)
            except OSError:
                # The published manifest already prevents any further access.
                logger.warning("Could not clean up a retired wallpaper")

    def publish(self, body: bytearray | None, expected: str | None) -> dict:
        """Validate all images before atomically publishing the new list. None resets it."""
        config = Wallpapers.model_validate_json(body) if body is not None else None
        images: dict[str, bytes] = {}
        if config:
            for item in config.items:
                if item.data:
                    name, raw = _decode_image(item.data)
                    images[name] = raw
                    item.asset = name
                    item.data = None

        with self._lock:
            current, revision = self._read()
            if expected is not None and expected != revision:
                raise WallpaperConflict
            old = current.assets() if current else set()
            active = config.assets() if config else set()
            for name in active - images.keys():
                path = self._images / name
                if name not in old or path.is_symlink() or not path.is_file():
                    raise ValueError("Unknown wallpaper")
            try:
                if config is None:
                    self._manifest.unlink(missing_ok=True)
                else:
                    for name, raw in images.items():
                        config_io._atomic_write(self._images / name, raw)
                    config_io._atomic_write(
                        self._manifest,
                        config.model_dump_json(exclude_none=True).encode(),
                    )
            except OSError:
                self._remove_unused(images.keys() - old)
                raise
            self._remove_unused(old - active)
            return self.snapshot(public=False)
