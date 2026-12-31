"""Build the WebUI platform catalog from driver registrations and Pydantic models."""

from __future__ import annotations

from functools import cache
from importlib import import_module
from pathlib import Path
from typing import Any

from pydantic import BaseModel

import drivers
from drivers.registry import all_drivers, get_driver
from services.logger import get_logger
from services.plugin_loader import discover_local_drivers

logger = get_logger("platform_catalog")


@cache
def _builtin_platforms() -> frozenset[str]:
    """Only files in the installed drivers package can be imported on demand."""
    directory = Path(drivers.__file__).parent
    return frozenset(
        name
        for name in discover_local_drivers([str(directory)])
        if name != "registry" and name.isidentifier()
    )


def valid_platform_name(platform: str) -> bool:
    """Registry keys need not be Python identifiers, but must be URL segments."""
    return (
        isinstance(platform, str)
        and bool(platform)
        and platform not in {"global", ".", ".."}
        and platform.isprintable()
        and platform == platform.strip()
        and "/" not in platform
        and "\\" not in platform
    )


def resolve_driver(platform: str) -> tuple[type[BaseModel], type] | None:
    """Prefer registered drivers (including external overrides) over built-ins."""
    if not valid_platform_name(platform):
        return None
    registered = get_driver(platform)
    if registered is not None or platform not in _builtin_platforms():
        return registered
    try:
        import_module(f"drivers.{platform}")
    except Exception:
        # Import-time errors (including missing native libraries) are driver-local.
        logger.opt(exception=True).warning(f"Could not load driver: {platform}")
        return None
    return get_driver(platform)


def _schema(model: type[BaseModel] | None) -> dict[str, Any] | None:
    if model is None:
        return None
    try:
        return model.model_json_schema()
    except Exception:
        # A plugin may use types without a JSON Schema representation.
        logger.opt(exception=True).warning(f"Could not generate schema for {model}")
        return None


def _localized(translations: dict[str, str] | None, fallback: str) -> dict[str, str]:
    names = translations if isinstance(translations, dict) else {}
    return {
        **names,
        "zh": names.get("zh") or fallback,
        "en": names.get("en") or fallback,
    }


def _channel_fields(model: type[BaseModel] | None) -> list[dict[str, Any]]:
    schema = _schema(model) or {}
    required = set(schema.get("required", []))
    choices = {
        branch["required"][0]: _localized(branch["label"], branch["required"][0])
        for branch in schema.get("oneOf", [])
        if branch.get("label") and len(branch.get("required", [])) == 1
    }
    fields = []
    for key, prop in schema.get("properties", {}).items():
        label = _localized(prop.get("label"), prop.get("title") or key)
        examples = prop.get("examples") or []
        options = prop.get("enum")
        extra = {}
        if key in choices:
            extra["choice"] = choices[key]
        if options and all(isinstance(value, str) and value for value in options):
            extra["enum"] = options
            if prop.get("default") in options:
                extra["default"] = prop["default"]
        fields.append(
            {
                "key": key,
                "label": label,
                "label_zh": label["zh"],
                "label_en": label["en"],
                "placeholder": str(examples[0]) if examples else "",
                "required": key in required,
                **extra,
            }
        )
    return fields


def get_platform_catalog(*, discover: bool = True) -> list[dict[str, Any]]:
    """List built-ins and registered plugins without starting any driver."""
    builtins = _builtin_platforms()
    if discover:
        for platform in sorted(builtins):
            resolve_driver(platform)

    registry = all_drivers()
    items = []
    for platform in sorted(builtins | registry.keys()):
        if not valid_platform_name(platform):
            continue
        config_cls, driver_cls = registry.get(platform, (None, None))
        meta = getattr(driver_cls, "meta", None)
        name = _localized(
            getattr(meta, "names", None),
            getattr(meta, "display_name", None) or platform,
        )
        caps = getattr(meta, "capabilities", None) or ()
        items.append(
            {
                "platform": platform,
                "name": name,
                "name_zh": name["zh"],
                "name_en": name["en"],
                "channel_fields": _channel_fields(getattr(meta, "channel_model", None)),
                "loaded": driver_cls is not None,
                "capabilities": sorted(
                    getattr(c, "name", str(c)).lower() for c in caps
                ),
                "config_schema": _schema(config_cls),
            }
        )
    return items
