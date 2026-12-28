"""Unified config file I/O supporting JSON, YAML, and TOML.

Known file extensions take precedence over content detection:
  .json        → JSON
  .yaml / .yml → YAML  (requires pyyaml)
  .toml        → TOML  (read: stdlib tomllib; write: tomli-w)

Writes are atomic (temp file + fsync + ``os.replace``).  YAML additionally
supports a round-trip mode that preserves comments and anchors via
``ruamel.yaml``.
"""

from __future__ import annotations

import hashlib
import json
import os
import shutil
import tempfile
import tomllib
from pathlib import Path
from typing import Any

_YAML_EXTS = {".yaml", ".yml"}
_TOML_EXTS = {".toml"}

_CONFIG_NAMES = ["config.json", "config.yaml", "config.yml", "config.toml"]
_RULES_NAMES = ["rules.json", "rules.yaml", "rules.yml", "rules.toml"]


def find_config(directory: Path) -> Path | None:
    """Return the first existing config file found in *directory*."""
    for name in _CONFIG_NAMES:
        p = directory / name
        if p.is_file():
            return p
    return None


def find_rules(directory: Path) -> Path | None:
    """Return the first existing rules file found in *directory*."""
    for name in _RULES_NAMES:
        p = directory / name
        if p.is_file():
            return p
    return None


class UnknownConfigFormat(ValueError):
    """No supported configuration mapping could be identified."""


def config_format_for_path(path: Path, text: str | None = None) -> str:
    """Trust known extensions. For an existing custom path require a mapping."""
    ext = path.suffix.lower()
    if ext in _YAML_EXTS:
        return "yaml"
    if ext in _TOML_EXTS:
        return "toml"
    if ext == ".json":
        return "json"
    if text is None:
        text = path.read_text(encoding="utf-8")
    import yaml

    # JSON is a YAML subset; try the more specific parsers first.
    for fmt, parse in (
        ("json", json.loads),
        ("toml", tomllib.loads),
        ("yaml", yaml.safe_load),
    ):
        try:
            if isinstance(parse(text), dict) and text.strip():
                return fmt
        except (ValueError, yaml.YAMLError):
            continue
    raise UnknownConfigFormat(
        "Cannot identify config format; use .json, .yaml, .yml or .toml"
    )


def load_config(path: Path) -> dict[str, Any]:
    """Load a config file using the same format decision as the editor."""
    text = path.read_text(encoding="utf-8")
    fmt = config_format_for_path(path, text)
    if fmt == "yaml":
        import yaml

        return yaml.safe_load(text) or {}
    if fmt == "toml":
        return tomllib.loads(text)
    return json.loads(text)


def _strip_none_for_toml(obj: Any) -> Any:
    """Recursively remove ``None`` entries because TOML has no null type."""
    if isinstance(obj, dict):
        return {k: _strip_none_for_toml(v) for k, v in obj.items() if v is not None}
    if isinstance(obj, list):
        return [_strip_none_for_toml(item) for item in obj if item is not None]
    return obj


def _serialize(data: dict[str, Any], ext: str) -> bytes:
    """Serialize *data* to bytes according to the file extension."""
    if ext in _YAML_EXTS:
        import yaml  # pyyaml

        return yaml.dump(
            data, allow_unicode=True, sort_keys=False, default_flow_style=False
        ).encode("utf-8")
    if ext in _TOML_EXTS:
        import tomli_w

        return tomli_w.dumps(_strip_none_for_toml(data)).encode("utf-8")
    return json.dumps(data, ensure_ascii=False, indent=2).encode("utf-8")


def _atomic_write(path: Path, payload: bytes) -> None:
    """Write *payload* to *path* atomically (temp file + fsync + os.replace)."""
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(
        dir=str(path.parent), prefix=f".{path.name}.", suffix=".tmp"
    )
    try:
        with os.fdopen(fd, "wb") as f:
            f.write(payload)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, path)
    except BaseException:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise
    if hasattr(os, "O_DIRECTORY"):
        try:
            dfd = os.open(str(path.parent), os.O_DIRECTORY)
            try:
                os.fsync(dfd)
            finally:
                os.close(dfd)
        except OSError:
            pass


def backup_file(path: Path) -> Path | None:
    """Copy *path* to ``<name>.bak`` before a write; returns the backup path."""
    if not path.is_file():
        return None
    bak = path.with_name(path.name + ".bak")
    shutil.copy2(path, bak)
    return bak


def file_sha256(path: Path) -> str | None:
    """Return the SHA-256 hex digest of *path*, or ``None`` if missing."""
    if not path.is_file():
        return None
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def save_config(data: dict[str, Any], path: Path, *, backup: bool = False) -> None:
    """Atomically save *data* to *path*; format inferred from the extension."""
    if backup:
        backup_file(path)
    ext = path.suffix.lower()
    if ext not in _YAML_EXTS | _TOML_EXTS | {".json"} and path.is_file():
        ext = "." + config_format_for_path(path)
    _atomic_write(path, _serialize(data, ext))


def load_yaml_roundtrip(path: Path):
    """Load YAML with comments/anchors preserved (ruamel round-trip)."""
    from ruamel.yaml import YAML

    yaml = YAML(typ="rt")
    yaml.preserve_quotes = True
    with open(path, "r", encoding="utf-8") as f:
        return yaml.load(f)


def dump_yaml_roundtrip(data: Any, path: Path, *, backup: bool = True) -> None:
    """Atomically dump round-trip YAML, preserving comments and anchors."""
    import io

    from ruamel.yaml import YAML

    yaml = YAML(typ="rt")
    yaml.preserve_quotes = True
    yaml.allow_unicode = True
    buf = io.StringIO()
    yaml.dump(data, buf)
    if backup:
        backup_file(path)
    _atomic_write(path, buf.getvalue().encode("utf-8"))
