from __future__ import annotations

import os
import logging
import sys
from collections import deque
from contextlib import contextmanager
from datetime import datetime
import asyncio
import threading
from typing import Any, Generator

import loguru
from loguru import logger

# ── ANSI colors (used by the custom console format function) ──
_RESET = "\033[0m"
_DIM = "\033[2m"
_CYAN = "\033[36m"
_YELLOW = "\033[33m"
_RED = "\033[31m"
_RED_BOLD = "\033[1;31m"

_LEVEL_COLORS = {
    "TRACE": _DIM,
    "DEBUG": _DIM + _CYAN,
    "INFO": "",
    "WARNING": _YELLOW,
    "ERROR": _RED,
    "CRITICAL": _RED_BOLD,
}

_LEVEL_ICONS = {
    "TRACE": "TRC",
    "DEBUG": "DBG",
    "INFO": "INF",
    "WARNING": "WRN",
    "ERROR": "ERR",
    "CRITICAL": "CRT",
}

# ── Global state ──
LOG_DIR: str | None = None
LOG_FILE_PATH: str | None = None

LOG_ROTATION_SIZE = "100 MB"
LOG_RETENTION_DAYS = 7
LOG_COMPRESSION = "zip"
LOG_FILE_LEVEL = "DEBUG"

_console_id: int | None = None
_file_id: int | None = None
_stdlib_logging_configured = False

_sensitive: set[str] = set()

# "auto" → show source only for DEBUG/TRACE; "always" / "never"
_show_source_mode: str = "always"

# ── In-memory redacted log buffer for WebUI / SSE ──
DEFAULT_MEMORY_LIMIT = 300
MAX_MEMORY_LIMIT = 10_000
_LOG_LEVEL_NO = {
    "TRACE": 5,
    "DEBUG": 10,
    "INFO": 20,
    "WARNING": 30,
    "ERROR": 40,
    "CRITICAL": 50,
}
_log_lock = threading.Lock()
_log_buffer: deque[dict[str, Any]] = deque(maxlen=DEFAULT_MEMORY_LIMIT)
_log_seq = 0
_log_subscribers: list[
    tuple[asyncio.AbstractEventLoop, asyncio.Queue[dict[str, Any]]]
] = []
_memory_sink_id: int | None = None


# ── Sensitive value redaction ──


def register_sensitive(values: frozenset[str]) -> None:
    _sensitive.clear()
    _sensitive.update(v for v in values if len(v) >= 1)


def replace_sensitive(msg: str) -> str:
    if not _sensitive:
        return msg
    for secret in _sensitive:
        if secret in msg:
            msg = msg.replace(secret, "***")
    return msg


def contains_sensitive(msg: str) -> bool:
    return bool(_sensitive) and any(secret in msg for secret in _sensitive)


# ── Format callables ──


def _console_format(record: "loguru.Record") -> str:
    ts = record["time"].strftime("%Y-%m-%d %H:%M:%S")
    lvl_name = record["level"].name
    icon = _LEVEL_ICONS.get(lvl_name, lvl_name[:3].upper())
    lvl_color = _LEVEL_COLORS.get(lvl_name, "")
    msg = record["message"].replace("{", "{{").replace("}", "}}")

    source = record["extra"].get("source", "")
    show_source = record["extra"].get("_show_source", True)

    name = record["extra"].get("name", "")
    is_instance = record["extra"].get("_instance", False)
    name_color = _YELLOW if is_instance else _CYAN

    parts = [
        f"{_DIM}[{ts}]{_RESET}",
        f"{lvl_color}[{icon}]{_RESET}",
    ]
    if show_source and source:
        parts.append(f"| {_DIM}{source}{_RESET}")
    if name:
        parts.append(f"| {name_color}{name}{_RESET}")
    parts.append(f"| {msg}")

    result = " ".join(parts) + "\n"
    # Escape < to prevent loguru from parsing message content
    # (e.g. Discord emoji <:neuro:xxx>, source file <string>:N) as markup tags.
    # Two-step: protect existing \< first, then escape bare <.
    result = result.replace("\\<", "\\\\<")
    return result.replace("<", "\\<")


def _file_format(record: "loguru.Record") -> str:
    ts = record["time"].strftime("%Y-%m-%d %H:%M:%S")
    lvl_name = record["level"].name
    icon = _LEVEL_ICONS.get(lvl_name, lvl_name[:3].upper())
    msg = record["message"].replace("{", "{{").replace("}", "}}")
    source = record["extra"].get("source", "")
    name = record["extra"].get("name", "")
    exc = record["exception"]
    parts = [
        f"[{ts}]",
        f"[{icon}]",
    ]
    if source:
        parts.append(f"| {source}")
    if name:
        parts.append(f"| {name}")
    parts.append(f"| {msg}")
    if exc:
        parts.append(str(exc))
    result = " ".join(parts) + "\n"
    result = result.replace("\\<", "\\\\<")
    return result.replace("<", "\\<")


def _masking_filter(record: "loguru.Record") -> bool:
    # Audit entries are written only to the dedicated audit sink.
    if "audit" in record.get("extra", {}):
        return False

    if record.get("extra", {}).get("_uvicorn"):
        record["extra"]["source"] = ""
        record["extra"]["name"] = "uvicorn"
    else:
        if "source" not in record.get("extra", {}):
            record["extra"]["source"] = f"{record['file'].name}:{record['line']}"
        if "name" not in record.get("extra", {}):
            record["extra"]["name"] = ""

    # Determine whether to show source file location
    if "source" in record.get("extra", {}):
        override = record["extra"].get("_show_source_override")
        mode = override if override is not None else _show_source_mode
        if mode == "always":
            record["extra"]["_show_source"] = True
        elif mode == "never":
            record["extra"]["_show_source"] = False
        else:  # "auto"
            record["extra"]["_show_source"] = (
                record["level"].no <= logger.level("DEBUG").no
            )

    if _sensitive:
        msg = record["message"]
        msg = replace_sensitive(msg)
        record["message"] = msg

    return True


class _InterceptHandler(logging.Handler):
    def emit(self, record: logging.LogRecord) -> None:
        try:
            level = loguru.logger.level(record.levelname).name
        except ValueError:
            level = record.levelno

        noisy_prefixes = (
            "apscheduler",
            "httpcore",
            "httpx",
            "requests",
            "telegram",
            "urllib3",
        )
        if record.name.startswith(noisy_prefixes) and level == "INFO":
            level = "DEBUG"

        loguru.logger.bind(
            name=record.name,
            source=f"{record.filename}:{record.lineno}",
        ).opt(exception=record.exc_info).log(level, record.getMessage())


def _configure_stdlib_logging() -> None:
    global _stdlib_logging_configured
    if _stdlib_logging_configured:
        return

    logging.basicConfig(handlers=[_InterceptHandler()], level=0, force=True)
    for name in ("httpx", "urllib3", "requests"):
        logging.getLogger(name).handlers.clear()
        logging.getLogger(name).propagate = True
    for name in ("apscheduler", "httpcore", "telegram"):
        logging.getLogger(name).handlers.clear()
        logging.getLogger(name).propagate = True
    _stdlib_logging_configured = True


# ── Level icons ──
logger.level("TRACE", icon="TRC")
logger.level("DEBUG", icon="DBG")
logger.level("INFO", icon="INF")
logger.level("WARNING", icon="WRN")
logger.level("ERROR", icon="ERR")
logger.level("CRITICAL", icon="CRT")

# ── Remove default sink ──
logger.remove()

_configure_stdlib_logging()


def _push_queue_item(q: asyncio.Queue[dict[str, Any]], entry: dict[str, Any]) -> None:
    if q.full():
        try:
            q.get_nowait()
        except asyncio.QueueEmpty:
            pass
    try:
        q.put_nowait(entry)
    except asyncio.QueueFull:
        pass


def _memory_sink(message: "loguru.Message") -> None:
    global _log_seq
    record = message.record
    lvl = record["level"].name
    msg = record["message"]
    if _sensitive:
        msg = replace_sensitive(msg)
    source = str(record["extra"].get("source", "") or "")
    name = str(record["extra"].get("name", "") or "")
    with _log_lock:
        _log_seq += 1
        entry = {
            "seq": _log_seq,
            "ts": record["time"].isoformat(),
            "level": lvl,
            "name": name,
            "source": source,
            "message": msg,
        }
        _log_buffer.append(entry)
        subs = list(_log_subscribers)
    for loop, q in subs:
        if loop.is_closed():
            continue
        try:
            loop.call_soon_threadsafe(_push_queue_item, q, entry)
        except RuntimeError:
            pass


def memory_limit() -> int:
    """Return the capacity of the redacted in-memory log buffer."""
    with _log_lock:
        assert _log_buffer.maxlen is not None
        return _log_buffer.maxlen


def set_memory_limit(limit: int) -> None:
    """Resize the redacted log buffer, retaining the newest entries in order."""
    global _log_buffer
    if type(limit) is not int or not 1 <= limit <= MAX_MEMORY_LIMIT:
        raise ValueError(
            f"Log memory limit must be an integer from 1 to {MAX_MEMORY_LIMIT}"
        )
    with _log_lock:
        if _log_buffer.maxlen != limit:
            _log_buffer = deque(_log_buffer, maxlen=limit)


def get_recent_logs(
    limit: int = 200,
    level: str | None = None,
    name: str | None = None,
) -> list[dict[str, Any]]:
    """Return recent matching entries, bounded by the redacted ring buffer capacity."""
    limit = max(1, int(limit))
    min_no = _LOG_LEVEL_NO.get(level.upper(), 0) if level else 0
    needle = name.strip().lower() if name else ""
    with _log_lock:
        items = list(_log_buffer)
    if not min_no and not needle:
        return items[-limit:]
    out: list[dict[str, Any]] = []
    for entry in reversed(items):
        if min_no and _LOG_LEVEL_NO.get(entry["level"], 0) < min_no:
            continue
        if needle:
            hay = f"{entry.get('name', '')} {entry.get('source', '')}".lower()
            if needle not in hay:
                continue
        out.append(entry)
        if len(out) == limit:
            break
    out.reverse()
    return out


def subscribe_logs(
    loop: asyncio.AbstractEventLoop, maxsize: int = 200
) -> asyncio.Queue[dict[str, Any]]:
    """Register an asyncio queue to receive live redacted log entries."""
    q: asyncio.Queue[dict[str, Any]] = asyncio.Queue(maxsize=maxsize)
    with _log_lock:
        _log_subscribers.append((loop, q))
    return q


def unsubscribe_logs(q: asyncio.Queue[dict[str, Any]]) -> None:
    """Remove a previously registered log subscriber queue."""
    with _log_lock:
        _log_subscribers[:] = [
            (lp, sub_q) for lp, sub_q in _log_subscribers if sub_q is not q
        ]


# ── Console sink ──
_console_id = logger.add(
    sys.stdout,
    level="INFO",
    format=_console_format,
    filter=_masking_filter,
)

# ── In-memory redacted buffer sink ──
_memory_sink_id = logger.add(
    _memory_sink,
    level="DEBUG",
    filter=_masking_filter,
)


# ── Public API ──


def get_logger(name: str = "", instance: bool = False) -> "loguru.Logger":
    """Return a logger bound with *name* as the context prefix.

    Args:
        name: The prefix name to show in log output.
        instance: If True, marks as a driver instance logger (yellow prefix).
    """
    if name:
        return logger.bind(name=name, _instance=instance)
    return logger


@contextmanager
def log_context(ctx: str) -> Generator[None, None, None]:
    """Temporarily add extra context to the current logger scope.

    Usage::

        with log_context("upload"):
            logger.info("starting...")
    """
    with logger.contextualize(_context=ctx):
        yield


def set_log_dir(log_dir: str | None) -> None:
    global LOG_DIR, LOG_FILE_PATH, _file_id

    if _file_id is not None:
        logger.remove(_file_id)
        _file_id = None

    LOG_DIR = log_dir
    if LOG_DIR is not None:
        os.makedirs(LOG_DIR, exist_ok=True)
        _log_filename = datetime.now().strftime("%Y%m%d-%H%M%S%f")[:-3] + ".log"
        LOG_FILE_PATH = os.path.join(LOG_DIR, _log_filename)
        _file_id = logger.add(
            LOG_FILE_PATH,
            level=LOG_FILE_LEVEL,
            format=_file_format,
            encoding="utf-8",
            filter=_masking_filter,
            rotation=LOG_ROTATION_SIZE,
            retention=f"{LOG_RETENTION_DAYS} days",
            compression=LOG_COMPRESSION,
        )
    else:
        LOG_FILE_PATH = None


def set_log_rotation(
    rotation_size: str | None = None,
    retention_days: int | None = None,
    compression: str | None = None,
    file_level: str | None = None,
) -> None:
    global \
        LOG_ROTATION_SIZE, \
        LOG_RETENTION_DAYS, \
        LOG_COMPRESSION, \
        LOG_FILE_LEVEL, \
        _file_id

    if rotation_size is not None:
        LOG_ROTATION_SIZE = rotation_size
    if retention_days is not None:
        LOG_RETENTION_DAYS = retention_days
    if compression is not None:
        LOG_COMPRESSION = compression
    if file_level is not None:
        LOG_FILE_LEVEL = file_level

    if _file_id is not None and LOG_DIR is not None:
        logger.remove(_file_id)
        _file_id = None
        _log_filename = datetime.now().strftime("%Y%m%d-%H%M%S%f")[:-3] + ".log"
        LOG_FILE_PATH = os.path.join(LOG_DIR, _log_filename)
        _file_id = logger.add(
            LOG_FILE_PATH,
            level="DEBUG",
            format=_file_format,
            encoding="utf-8",
            filter=_masking_filter,
            rotation=LOG_ROTATION_SIZE,
            retention=f"{LOG_RETENTION_DAYS} days",
            compression=LOG_COMPRESSION,
        )


def set_console_level(level: str) -> None:
    global _console_id
    logger.remove(_console_id)
    _console_id = logger.add(
        sys.stdout,
        level=level,
        format=_console_format,
        filter=_masking_filter,
    )
    logger.debug(f"Console log level set to: {level}")


def set_show_source(mode: str) -> None:
    """Control whether the source file location is shown in log output.

    Args:
        mode: ``"auto"`` (show only for DEBUG/TRACE), ``"always"``, or ``"never"``.
    """
    global _show_source_mode
    if mode not in ("auto", "always", "never"):
        raise ValueError(f"Invalid show_source mode: {mode!r}")
    _show_source_mode = mode


def set_stdlib_levels(project_level: str, third_party_level: str = "INFO") -> None:
    """Apply verbose stdlib logging only to NextBridge modules."""
    logging.getLogger().setLevel(third_party_level)
    for name in ("drivers", "services", "main"):
        logging.getLogger(name).setLevel(project_level)
