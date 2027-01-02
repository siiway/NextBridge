from __future__ import annotations

import json
import os
import threading
from collections import deque
from collections.abc import Iterator
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Literal, get_args, get_origin

import loguru
import services.logger as log
from loguru import logger
from pydantic import BaseModel
from starlette.requests import Request

from services.config_schema import GlobalConfig

AUDIT_LEVEL = "AUDIT"
"""Custom loguru level used exclusively by the audit sink."""

_TRUNCATE_LIMIT = 500
_USER_AGENT_LIMIT = 256
_CLIENT_IP_LIMIT = 128
_MISSING = object()
_NUMERIC_CONTROL_PATHS = frozenset(
    {"global.send_timeout", "global.http.port", "global.log.retention_days"}
)
_sink_id: int | None = None
_event_bus: Any = None
_audit_log_path: Path | None = None
_client_ip_header: str | None = None
_audit_lock = threading.Lock()
_audit_buffer: deque[dict[str, Any]] = deque(maxlen=200)

try:
    logger.level(AUDIT_LEVEL, no=25, color="<yellow>", icon="AUD")
except ValueError:
    pass


def _audit_format(record: "loguru.Record") -> str:
    entry = record["extra"].get("audit", {})
    # Interpolate as data, not Loguru markup or a format template.
    record["extra"]["audit_line"] = json.dumps(entry, ensure_ascii=False, default=str)
    return "{extra[audit_line]}\n"


def _audit_filter(record: "loguru.Record") -> bool:
    return "audit" in record["extra"]


def client_ip(request: Request) -> str:
    """Read the configured proxy header, falling back to the ASGI peer address."""
    header = _client_ip_header
    if header:
        raw = request.headers.get(header, "")
        if raw:
            first = raw.split(",", 1)[0]
            text = "".join(c if c.isprintable() else " " for c in first).strip()
            if text:
                return text[:_CLIENT_IP_LIMIT]
    client = request.client
    return client.host if client and client.host else ""


def _user_agent(request: Request) -> str:
    raw = log.replace_sensitive(request.headers.get("user-agent", ""))
    text = "".join(c if c.isprintable() else " " for c in raw).strip()
    if len(text) > _USER_AGENT_LIMIT:
        return text[: _USER_AGENT_LIMIT - 3] + "..."
    return text


def _mask(value: Any) -> Any:
    # Mask before JSON escaping and truncation, and before fan-out to all sinks.
    if isinstance(value, str):
        return "***" if log.contains_sensitive(value) else value
    if isinstance(value, dict):
        return {k: _mask(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [_mask(v) for v in value]
    return value


def _truncate(value: Any, limit: int = _TRUNCATE_LIMIT) -> str | None:
    if value is None:
        return None
    value = _mask(value)
    text = value if isinstance(value, str) else json.dumps(value, default=str)
    return text if len(text) <= limit else text[:limit] + "..."


def _config_changes(
    before: dict, after: dict, prefix: str = "", model: type[BaseModel] | None = None
) -> Iterator[tuple[str, Any, Any]]:
    # Only schema-defined names may be logged. Driver/plugin keys can themselves
    # contain credentials (e.g. user-defined HTTP headers and account mappings).
    for index, key in enumerate(dict.fromkeys([*before, *after])):
        old, new = before.get(key, _MISSING), after.get(key, _MISSING)
        child: type[BaseModel] | None = None
        annotation = None
        expand = False
        if not prefix:
            if key == "global":
                path, child = "global", GlobalConfig
            else:
                path = f"drivers[{index}]"
                expand = True
        elif model is None:
            expand = "." not in prefix
            segment = "instances" if expand else "fields"
            path = f"{prefix}.{segment}[{index}]"
        elif key in model.model_fields:
            path = f"{prefix}.{key}"
            annotation = model.model_fields[key].annotation
            if isinstance(annotation, type) and issubclass(annotation, BaseModel):
                child = annotation
        else:
            path = f"{prefix}.*[{index}]"

        # Walk known sections and at most two driver levels (instance, field).
        if child or expand:
            left = {} if old is _MISSING else old
            right = {} if new is _MISSING else new
            if isinstance(left, dict) and isinstance(right, dict) and (left or right):
                yield from _config_changes(left, right, path, child)
                continue
        if type(old) is not type(new) or old != new:
            yield (
                path,
                _config_value(path, old, annotation),
                _config_value(path, new, annotation),
            )


def _config_value(path: str, value: Any, annotation: Any) -> Any:
    """Expose only global booleans, fixed choices, and selected numeric controls."""
    if value is _MISSING:
        return "[missing]"
    if annotation is bool and isinstance(value, bool):
        return value
    if get_origin(annotation) is Literal and value in get_args(annotation):
        return value
    if (
        path in _NUMERIC_CONTROL_PATHS
        and annotation in (int, float)
        and type(value) in (int, float)
        and 0 <= value <= 1_000_000_000
    ):
        return value
    return "[redacted]"


def config_diff(before: dict, after: dict) -> tuple[dict, dict]:
    """Return aligned snapshots of changed fields that fit the audit JSON limit."""
    left: dict[str, Any] = {"changes": {}, "truncated": False}
    right: dict[str, Any] = {"changes": {}, "truncated": False}
    for path, old, new in _config_changes(before, after):
        left["changes"][path] = old
        right["changes"][path] = new
        if any(len(json.dumps(item)) > _TRUNCATE_LIMIT for item in (left, right)):
            for item in (left, right):
                del item["changes"][path]
                item["truncated"] = True
            break
    return left, right


def configure(
    log_dir: str | None,
    *,
    rotation: str | None = "100 MB",
    retention: int = 7,
    compression: str | None = "zip",
    event_bus: Any = None,
    client_ip_header: str | None = None,
) -> bool:
    """Install the audit file sink under *log_dir*/audit.log.

    Returns ``True`` when a sink was installed.  When *log_dir* is falsy the
    file sink is removed and audit entries are only emitted on the event bus.
    """
    global _sink_id, _event_bus, _audit_log_path, _client_ip_header

    _event_bus = event_bus
    _client_ip_header = (
        client_ip_header.strip()
        if isinstance(client_ip_header, str) and client_ip_header.strip()
        else None
    )

    if _sink_id is not None:
        logger.remove(_sink_id)
        _sink_id = None

    if not log_dir:
        _audit_log_path = None
        return False

    os.makedirs(log_dir, exist_ok=True)
    _audit_log_path = Path(log_dir) / "audit.log"
    _sink_id = logger.add(
        str(_audit_log_path),
        level=AUDIT_LEVEL,
        format=_audit_format,
        filter=_audit_filter,
        encoding="utf-8",
        rotation=rotation,
        retention=f"{retention} days" if retention else None,
        compression=compression,
    )
    return True


def record(
    event: str,
    *,
    actor: str = "",
    request: Request | None = None,
    source_ip: str = "",
    target: str = "",
    before: Any = None,
    after: Any = None,
    result: str = "ok",
    error: str = "",
) -> dict:
    """Append a structured audit entry and emit it on the event bus.

    Returns the entry that was written so callers can reuse it in responses.
    """
    entry = {
        "ts": datetime.now(timezone.utc).isoformat(),
        "event": event,
        "actor": log.replace_sensitive(actor),
        "source_ip": log.replace_sensitive(
            client_ip(request) if request is not None else source_ip
        ),
        "user_agent": _user_agent(request) if request is not None else "",
        "target": log.replace_sensitive(target),
        "before": _truncate(before),
        "after": _truncate(after),
        "result": result,
        "error": log.replace_sensitive(error),
    }
    logger.bind(audit=entry).log(AUDIT_LEVEL, "")

    with _audit_lock:
        _audit_buffer.append(entry)

    if _event_bus is not None:
        payload = {k: v for k, v in entry.items() if k != "event"}
        try:
            _event_bus.emit(f"audit.{event}", **payload)
        except Exception:
            pass

    return entry


def get_recent_entries(limit: int = 100) -> list[dict[str, Any]]:
    """Return recent audit entries, newest first.

    Reads the tail of ``logs/audit.log`` when configured and present so history
    survives restarts; otherwise falls back to the in-memory ring buffer.
    """
    limit = max(1, min(int(limit), 500))
    path = _audit_log_path
    if path is not None and path.is_file():
        entries: list[dict[str, Any]] = []
        try:
            with open(path, "r", encoding="utf-8", errors="replace") as f:
                lines = deque(f, maxlen=limit)
            for line in reversed(lines):
                text = line.strip()
                if not text:
                    continue
                try:
                    obj = json.loads(text)
                except json.JSONDecodeError:
                    continue
                if isinstance(obj, dict):
                    entries.append(obj)
            return entries
        except OSError:
            pass
    with _audit_lock:
        return list(reversed(_audit_buffer))[:limit]
