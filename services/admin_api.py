from __future__ import annotations

import asyncio
import copy
import hashlib
import json
import mimetypes
import secrets
import time
from collections.abc import AsyncIterator
from pathlib import Path
from typing import TYPE_CHECKING, Any

import yaml
import services.audit as audit
import services.config_io as config_io
import services.logger as log
from fastapi import Body, Depends, FastAPI, HTTPException, Request, Response
from fastapi.responses import (
    FileResponse,
    HTMLResponse,
    JSONResponse,
    RedirectResponse,
)
from fastapi.security import HTTPBasic, HTTPBasicCredentials
from fastapi.sse import EventSourceResponse, ServerSentEvent
from prometheus_client import CONTENT_TYPE_LATEST
from pydantic import BaseModel, ValidationError
from services.reload import HOT_RELOAD_GLOBAL_KEYS, ReloadEngine, ReloadError
from services.config_io import config_format_for_path
from services.platform_catalog import valid_platform_name
from services.routing_preview import simulate_routing
from services.util import get_data_path
from services.wallpapers import MAX_REQUEST_BYTES, WallpaperConflict, WallpaperStore
from services.webui_support import (
    SENSITIVE_KEY_HINTS as _SENSITIVE_KEY_HINTS,
    SESSION_COOKIE_NAME,
    SESSION_TTL_SECONDS,
    SessionManager,
    build_metrics_summary,
    diff_non_hot_global_keys,
    get_platform_catalog,
    merge_preserved_secrets,
    parse_raw_config_text,
    resolve_driver,
    validate_full_config,
)

if TYPE_CHECKING:
    from plugins.manager import PluginManager
    from services.bridge import Bridge
    from services.driver_manager import DriverManager
    from services.event_bus import EventBus
    from services.metrics import MetricsCollector

logger = log.get_logger("admin")

_JSON_HEADERS = {"Cache-Control": "no-store"}
_DEFAULT_WEBUI_DIR = Path(__file__).parent / "webui_assets"
_SSE_EVENTS = (
    "bridge.message",
    "driver.starting",
    "driver.started",
    "driver.crashed",
    "driver.stopped",
    "driver.abandoned",
    "driver.status",
    "health_changed",
    "plugin.loaded",
    "plugin.enabled",
    "plugin.disabled",
    "plugin.error",
)

_WEBUI_MISSING_HTML = """<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <meta name="color-scheme" content="light dark" />
  <title>NextBridge WebUI</title>
  <style>
    body { margin: 0; font: 15px/1.6 system-ui, sans-serif; display: grid; place-items: center; min-height: 100vh; }
    main { max-width: 34rem; padding: 24px; }
    h1 { margin: 0 0 12px; font-size: 20px; font-weight: 600; }
    pre { padding: 12px; border: 1px solid GrayText; border-radius: 8px; white-space: pre-wrap; }
  </style>
</head>
<body>
  <main>
    <h1>NextBridge WebUI 尚未构建</h1>
    <p>管理 API 仍可使用。请安装 Node.js 与 pnpm，在仓库根目录依次运行以下命令，然后刷新本页。</p>
    <p lang="en">The WebUI has not been built. The admin API is still available. Install Node.js and pnpm, run these commands from the repository root, then refresh this page.</p>
    <pre><code>pnpm --dir webui install
pnpm --dir webui run build</code></pre>
  </main>
</body>
</html>
"""


class AdminError(Exception):
    """Raised by admin routes to produce a structured error response."""

    def __init__(
        self,
        message: str,
        *,
        status: int = 400,
        code: str = "admin_error",
        details: Any = None,
    ) -> None:
        super().__init__(message)
        self.status = status
        self.code = code
        self.details = details


def _safe(value: Any) -> Any:
    """Best-effort JSON-safe conversion (pydantic errors contain exotic objs)."""
    try:
        return json.loads(json.dumps(value, default=str))
    except Exception:
        return str(value)


def _ok(data: Any = None) -> JSONResponse:
    return JSONResponse({"ok": True, "data": data}, headers=_JSON_HEADERS)


def _err(status: int, code: str, message: str, details: Any = None) -> JSONResponse:
    return JSONResponse(
        {
            "ok": False,
            "error": {
                "code": code,
                "message": message,
                "details": _safe(details) if details is not None else None,
            },
        },
        status_code=status,
        headers=_JSON_HEADERS,
    )


def _redact(obj: Any, sensitive: frozenset[str]) -> Any:
    if isinstance(obj, dict):
        out: dict[str, Any] = {}
        for key, value in obj.items():
            lowered = str(key).lower()
            if any(hint in lowered for hint in _SENSITIVE_KEY_HINTS):
                out[key] = "***"
            else:
                out[key] = _redact(value, sensitive)
        return out
    if isinstance(obj, list):
        return [_redact(item, sensitive) for item in obj]
    if isinstance(obj, str) and obj in sensitive:
        return "***"
    return obj


def _driver_config_model(platform: str) -> type[BaseModel]:
    entry = resolve_driver(platform)
    if entry is None:
        if not valid_platform_name(platform):
            raise AdminError("Invalid platform name", code="invalid_platform")
        raise AdminError(
            f"Unknown or unavailable platform: {platform}", code="unknown_platform"
        )
    return entry[0]


def _config_io_error(exc: OSError) -> AdminError:
    # Do not include filesystem paths or OS exception details in responses.
    if isinstance(exc, FileNotFoundError):
        return AdminError("Config file not found", status=404, code="config_not_found")
    if isinstance(exc, PermissionError):
        return AdminError(
            "NextBridge cannot access the config file. Check file and directory permissions.",
            status=403,
            code="config_permission_denied",
        )
    return AdminError("Config file I/O failed", status=500, code="config_io_error")


def _validated_config(content: Any, path: Path) -> tuple[str, dict[str, Any]]:
    if not isinstance(content, str):
        raise AdminError("'content' must be a string", code="invalid_body")
    try:
        parsed = parse_raw_config_text(content, path)
    except (ValueError, yaml.YAMLError) as exc:
        # Parser exceptions may quote the entire line, including secrets.
        raise AdminError(
            "Invalid configuration syntax or unsupported format. Use JSON, YAML or TOML.",
            code="config_parse_error",
        ) from exc
    _, errors = validate_full_config(parsed)
    if errors:
        raise AdminError(
            "Configuration validation failed", code="invalid_config", details=errors
        )
    return content, parsed


def _write_structured(data: dict, path: Path, *, backup: bool = True) -> None:
    if config_format_for_path(path) == "yaml":
        config_io.dump_yaml_roundtrip(data, path, backup=backup)
    else:
        config_io.save_config(data, path, backup=backup)


def _merge_global_patch(
    existing: Any, incoming: dict[str, Any], path: str = ""
) -> None:
    """Deep-merge *incoming* into *existing*, preserving masked secrets."""
    for key, value in incoming.items():
        lowered = str(key).lower()
        if (
            any(hint in lowered for hint in _SENSITIVE_KEY_HINTS)
            and value in ("", "***")
            and isinstance(existing, dict)
            and key in existing
        ):
            continue
        child_path = f"{path}.{key}" if path else str(key)
        if isinstance(value, dict) and isinstance(existing.get(key), dict):
            _merge_global_patch(existing[key], value, child_path)
        else:
            existing[key] = value


def _status_for_reload(code: str) -> int:
    if code in {
        "config_not_found",
        "config_parse_error",
        "rules_parse_error",
        "invalid_rules",
        "invalid_config",
        "invalid_driver_config",
    }:
        return 400
    return 500


def _extract_expected_sha(request: Request, query_sha: str | None) -> str | None:
    if query_sha:
        return query_sha.strip()
    if_match = request.headers.get("if-match", "").strip()
    if not if_match:
        return None
    if if_match.startswith("W/"):
        if_match = if_match[2:].strip()
    return if_match.strip('"').strip("'") or None


def _is_webui_request(request: Request) -> bool:
    return request.headers.get("x-requested-with", "").lower() == "nextbridge-webui"


def _is_https_request(request: Request) -> bool:
    proto = request.headers.get("x-forwarded-proto", "").split(",")[0].strip().lower()
    return proto == "https" or request.url.scheme == "https"


def _normalize_sse_value(value: Any) -> Any:
    if isinstance(value, (str, int, float, bool)) or value is None:
        return value
    if isinstance(value, dict):
        return {str(k): _normalize_sse_value(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [_normalize_sse_value(v) for v in value]
    if hasattr(value, "value"):
        return getattr(value, "value")
    if hasattr(value, "instance_id"):
        return str(getattr(value, "instance_id"))
    return str(value)


def build_admin_app(
    *,
    version: str,
    debug: bool = False,
    bridge: Bridge | None = None,
    driver_manager: DriverManager | None = None,
    plugin_manager: PluginManager | None = None,
    reload_engine: ReloadEngine | None = None,
    metrics: MetricsCollector | None = None,
    event_bus: EventBus | None = None,
    admin_enabled: bool = False,
    admin_user: str = "",
    admin_password: str = "",
    session_ttl_seconds: int = SESSION_TTL_SECONDS,
    webui_enabled: bool = False,
    started_at: float | None = None,
    commit_hash: str | None = None,
    is_dev: bool = False,
    webui_dir: Path | None = None,
) -> FastAPI:
    """Build the ``/_nextbridge`` API & optional WebUI sub-app.

    The public health route is always registered.  All other routes are only
    registered when *admin_enabled* is true, so a disabled admin API is
    entirely absent (fail-closed) rather than silently unauthenticated.
    """
    app = FastAPI()
    security = HTTPBasic(auto_error=False)
    sessions = SessionManager(ttl_seconds=session_ttl_seconds)
    boot_time = started_at if started_at is not None else time.time()
    assets_root = (webui_dir or _DEFAULT_WEBUI_DIR).resolve()

    @app.exception_handler(AdminError)
    async def _on_admin_error(_request: Request, exc: AdminError) -> JSONResponse:
        return _err(exc.status, exc.code, str(exc), exc.details)

    @app.exception_handler(config_io.UnknownConfigFormat)
    async def _unknown_format(
        _request: Request, exc: config_io.UnknownConfigFormat
    ) -> JSONResponse:
        return _err(400, "config_parse_error", str(exc))

    @app.exception_handler(ReloadError)
    async def _on_reload_error(_request: Request, exc: ReloadError) -> JSONResponse:
        if isinstance(exc.__cause__, OSError) and exc.code == "config_parse_error":
            error = _config_io_error(exc.__cause__)
            return _err(error.status, error.code, str(error))
        return _err(_status_for_reload(exc.code), exc.code, str(exc), exc.details)

    @app.get("/health")
    async def _health() -> JSONResponse:
        payload: dict[str, object] = {"status": "ok", "version": version}
        if debug and driver_manager is not None:
            payload["drivers"] = list(driver_manager.drivers)
        return JSONResponse(payload, headers=_JSON_HEADERS)

    if not admin_enabled:
        return app

    def _valid_credentials(username: str, password: str) -> bool:
        # compare_digest only accepts ASCII strings; WebUI credentials can be UTF-8.
        user_ok = secrets.compare_digest(username.encode(), admin_user.encode())
        pass_ok = secrets.compare_digest(password.encode(), admin_password.encode())
        return bool(admin_password) and user_ok and pass_ok

    def _resolve_session_user(request: Request) -> str | None:
        token = request.cookies.get(SESSION_COOKIE_NAME, "")
        if not token:
            return None
        return sessions.verify(token, admin_user)

    def _require_auth(
        request: Request,
        credentials: HTTPBasicCredentials | None = Depends(security),
    ) -> str:
        session_user = _resolve_session_user(request)
        if session_user is not None:
            return session_user
        unauth_headers = (
            None if _is_webui_request(request) else {"WWW-Authenticate": "Basic"}
        )
        if credentials is None:
            raise HTTPException(status_code=401, headers=unauth_headers)
        if not _valid_credentials(credentials.username, credentials.password):
            audit.record(
                "auth.failure",
                actor=credentials.username,
                request=request,
                result="fail",
            )
            raise HTTPException(status_code=401, headers=unauth_headers)
        return credentials.username

    def _engine() -> ReloadEngine:
        if reload_engine is None:
            raise AdminError(
                "Reload engine not available",
                status=503,
                code="reload_engine_unavailable",
            )
        return reload_engine

    def _load_config_roundtrip(engine: ReloadEngine) -> dict:
        path = engine.config_path
        if path is not None and config_format_for_path(path) == "yaml":
            try:
                data = config_io.load_yaml_roundtrip(path)
            except OSError as exc:
                raise _config_io_error(exc) from exc
            except Exception as exc:
                raise AdminError(
                    f"Failed to read config file: {exc}",
                    code="config_parse_error",
                    details=str(exc),
                ) from exc
            if not isinstance(data, dict):
                raise AdminError(
                    "Config file must contain a mapping",
                    code="invalid_config",
                )
            return data
        return engine.read_config_file()

    def _load_rules() -> tuple[dict, Path]:
        data, path = _engine().read_rules_file()
        if path is None:
            raise AdminError(
                "No rules file configured",
                status=404,
                code="rules_not_found",
            )
        if config_format_for_path(path) == "yaml":
            try:
                data = config_io.load_yaml_roundtrip(path)
            except Exception as exc:
                raise AdminError(
                    f"Failed to read rules file: {exc}",
                    code="rules_parse_error",
                    details=str(exc),
                ) from exc
        if not isinstance(data, dict):
            raise AdminError(
                "Rules file must contain a mapping",
                code="invalid_rules_file",
            )
        if data.get("rules") is None:
            data["rules"] = []
        if not isinstance(data["rules"], list):
            raise AdminError(
                "Rules file 'rules' must be an array",
                code="invalid_rules_file",
            )
        return data, path

    def _conflict_guard(path: Path, expected: str | None, force: bool) -> None:
        if force or not expected:
            return
        try:
            current = config_io.file_sha256(path)
        except OSError as exc:
            raise _config_io_error(exc) from exc
        if current != expected:
            raise AdminError(
                "File changed on disk; re-read and retry or pass force=true",
                status=409,
                code="conflict",
                details={"current_sha256": current, "expected_sha256": expected},
            )

    async def _commit_rules(
        data: dict,
        path: Path,
        *,
        event: str,
        actor: str,
        request: Request,
        target: str = "",
        before: Any = None,
    ) -> JSONResponse:
        engine = _engine()
        async with engine.lock:
            rules = engine.parse_rules(data)
            if (
                config_format_for_path(path) == "yaml"
                and isinstance(data.get("rules"), list)
                and len(data["rules"]) == len(rules)
            ):
                existing_list = data["rules"]
                for idx, norm in enumerate(rules):
                    cur = existing_list[idx]
                    if isinstance(cur, dict):
                        cur["id"] = norm["id"]
                    else:
                        existing_list[idx] = norm
            else:
                data["rules"] = rules
            backup_path = config_io.backup_file(path)
            _write_structured(data, path, backup=False)
            engine.apply_rules(rules)
        audit.record(
            event,
            actor=actor,
            request=request,
            target=target,
            before=before,
            after={"rules": len(rules)},
            result="ok",
        )
        return _ok(
            {
                "rules": len(rules),
                "backup": str(backup_path) if backup_path else None,
                "sha256": config_io.file_sha256(path),
            }
        )

    # ------------------------------------------------------------------
    # Session auth endpoints (cookie-based for WebUI; Basic Auth still works)
    # ------------------------------------------------------------------
    @app.post("/auth/login")
    async def _auth_login(
        request: Request,
        body: dict = Body(...),
    ) -> JSONResponse:
        ip = audit.client_ip(request)
        if not sessions.check_rate_limit(ip):
            raise AdminError(
                "Too many failed login attempts. Try again later.",
                status=429,
                code="rate_limited",
            )
        username = str(body.get("username") or "")
        password = str(body.get("password") or "")
        if not _valid_credentials(username, password):
            sessions.record_failure(ip)
            audit.record(
                "auth.failure",
                actor=username,
                request=request,
                result="fail",
            )
            raise AdminError(
                "Invalid username or password",
                status=401,
                code="invalid_credentials",
            )
        sessions.clear_failures(ip)
        token = sessions.issue(admin_user)
        audit.record("auth.login", actor=admin_user, request=request, result="ok")
        resp = _ok({"user": admin_user, "expires_in": sessions.ttl_seconds})
        resp.set_cookie(
            key=SESSION_COOKIE_NAME,
            value=token,
            max_age=sessions.ttl_seconds,
            httponly=True,
            samesite="strict",
            secure=_is_https_request(request),
            path=request.scope.get("root_path") or "/",
        )
        return resp

    @app.post("/auth/logout")
    async def _auth_logout(request: Request) -> JSONResponse:
        actor = _resolve_session_user(request) or ""
        if actor:
            audit.record(
                "auth.logout",
                actor=actor,
                request=request,
                result="ok",
            )
        resp = _ok({"logged_out": True})
        resp.delete_cookie(
            key=SESSION_COOKIE_NAME, path=request.scope.get("root_path") or "/"
        )
        return resp

    @app.get("/auth/me")
    async def _auth_me(request: Request) -> JSONResponse:
        session_user = _resolve_session_user(request)
        if session_user is not None:
            return _ok(
                {"authenticated": True, "user": session_user, "method": "cookie"}
            )
        auth_header = request.headers.get("authorization", "")
        if auth_header.lower().startswith("basic "):
            creds = await security(request)
            if creds is not None and _valid_credentials(creds.username, creds.password):
                return _ok(
                    {"authenticated": True, "user": creds.username, "method": "basic"}
                )
        return _ok({"authenticated": False, "user": None, "method": None})

    # ------------------------------------------------------------------
    # Read endpoints
    # ------------------------------------------------------------------
    @app.get("/summary")
    async def _summary(_actor: str = Depends(_require_auth)) -> JSONResponse:
        db_stats: dict[str, int] | None = None
        try:
            from services.db import msg_db

            db_stats = msg_db().stats()
        except Exception:
            db_stats = None

        rules_count = len(getattr(bridge, "_rules", []) or [])
        drivers_status = driver_manager.get_status() if driver_manager else {}
        plugins_status = plugin_manager.get_status() if plugin_manager else {}

        return _ok(
            {
                "version": version,
                "commit_hash": commit_hash,
                "is_dev": is_dev,
                "uptime_seconds": max(0, int(time.time() - boot_time)),
                "metrics": build_metrics_summary(metrics),
                "db": db_stats,
                "counts": {
                    "rules": rules_count,
                    "drivers": len(drivers_status),
                    "drivers_healthy": sum(
                        1
                        for d in drivers_status.values()
                        if d.get("health") == "healthy"
                    ),
                    "plugins": len(plugins_status),
                    "plugins_enabled": sum(
                        1
                        for p in plugins_status.values()
                        if p.get("state") == "ENABLED"
                    ),
                },
                "hot_reload_keys": sorted(HOT_RELOAD_GLOBAL_KEYS),
                "log_memory_limit": log.memory_limit(),
                "config_path": str(reload_engine.config_path)
                if reload_engine
                else None,
            }
        )

    @app.get("/platforms")
    async def _platforms(_actor: str = Depends(_require_auth)) -> JSONResponse:
        return _ok({"platforms": get_platform_catalog(discover=True)})

    @app.get("/logs")
    async def _logs(
        limit: int = 200,
        level: str | None = None,
        source: str | None = None,
        _actor: str = Depends(_require_auth),
    ) -> JSONResponse:
        entries = log.get_recent_logs(limit=limit, level=level, name=source)
        return _ok({"logs": entries})

    @app.get("/audit")
    async def _audit(
        limit: int = 100,
        _actor: str = Depends(_require_auth),
    ) -> JSONResponse:
        return _ok({"entries": audit.get_recent_entries(limit=limit)})

    @app.get("/bindings")
    async def _bindings(
        q: str = "",
        limit: int = 200,
        _actor: str = Depends(_require_auth),
    ) -> JSONResponse:
        try:
            from services.db import msg_db

            db = msg_db()
            raw_groups = db.list_binding_groups()
        except Exception as exc:
            raise AdminError(
                f"Database unavailable: {exc}",
                status=503,
                code="db_unavailable",
            ) from exc

        needle = q.strip().lower()
        groups: list[dict[str, Any]] = []
        for group in raw_groups:
            global_id = str(group.get("global_user_id") or "")
            raw_members = group.get("members") or []
            members: list[dict[str, Any]] = []
            hit = not needle or needle in global_id.lower()
            for member in raw_members:
                inst_id = str(member.get("instance_id") or "")
                uid = str(member.get("platform_user_id") or "")
                display_name = ""
                try:
                    display_name = db.get_user_name(inst_id, uid) or ""
                except Exception:
                    display_name = ""
                if (
                    needle
                    and not hit
                    and (
                        needle in inst_id.lower()
                        or needle in uid.lower()
                        or needle in display_name.lower()
                    )
                ):
                    hit = True
                members.append(
                    {
                        "instance_id": inst_id,
                        "platform_user_id": uid,
                        "display_name": display_name,
                    }
                )
            if hit:
                groups.append({"global_user_id": global_id, "members": members})
            if len(groups) >= max(1, min(int(limit), 500)):
                break
        return _ok({"bindings": groups, "total": len(groups)})

    @app.post("/admin/bindings")
    async def _add_binding(
        request: Request,
        body: dict = Body(...),
        actor: str = Depends(_require_auth),
    ) -> JSONResponse:
        from services.db import msg_db

        def account(key: str) -> tuple[str, str]:
            member = body.get(key)
            if not isinstance(member, dict):
                raise AdminError("Missing account", code="invalid_binding")
            instance = member.get("instance_id")
            user = member.get("platform_user_id")
            if (
                not isinstance(instance, str)
                or not isinstance(user, str)
                or not user.strip()
            ):
                raise AdminError("Invalid account", code="invalid_binding")
            if driver_manager is None:
                raise AdminError(
                    "Driver manager unavailable",
                    status=503,
                    code="driver_manager_unavailable",
                )
            if instance not in driver_manager.drivers:
                raise AdminError("Unknown instance", code="invalid_binding")
            return instance, user.strip()

        source, target = account("source"), account("target")
        try:
            global_id = msg_db().add_user_binding(source, target)
        except ValueError as exc:
            raise AdminError(str(exc), status=409, code="binding_conflict") from exc
        except Exception as exc:
            raise AdminError(
                "Database unavailable", status=503, code="db_unavailable"
            ) from exc
        audit.record(
            "binding.add", actor=actor, request=request, target=global_id, result="ok"
        )
        return _ok({"global_user_id": global_id})

    @app.delete("/admin/bindings/{instance_id}/{platform_user_id:path}")
    async def _delete_binding(
        request: Request,
        instance_id: str,
        platform_user_id: str,
        actor: str = Depends(_require_auth),
    ) -> JSONResponse:
        try:
            from services.db import msg_db

            removed = msg_db().remove_user_binding(
                instance_id, platform_user_id, instance_id
            )
        except Exception as exc:
            raise AdminError(
                f"Database unavailable: {exc}",
                status=503,
                code="db_unavailable",
            ) from exc
        if not removed:
            raise AdminError(
                f"Binding not found: {instance_id}/{platform_user_id}",
                status=404,
                code="binding_not_found",
            )
        audit.record(
            "binding.delete",
            actor=actor,
            request=request,
            target=f"{instance_id}:{platform_user_id}",
            result="ok",
        )
        return _ok(
            {
                "removed": True,
                "instance_id": instance_id,
                "platform_user_id": platform_user_id,
            }
        )

    @app.post("/admin/rules/test")
    async def _test_rules(
        body: dict = Body(...),
        _actor: str = Depends(_require_auth),
    ) -> JSONResponse:
        if bridge is None:
            raise AdminError(
                "Bridge not available",
                status=503,
                code="bridge_unavailable",
            )
        try:
            result = simulate_routing(bridge, body)
        except ValueError as exc:
            raise AdminError(str(exc), code="invalid_body") from exc
        return _ok(result)

    @app.get("/drivers")
    async def _drivers(_actor: str = Depends(_require_auth)) -> JSONResponse:
        if driver_manager is None:
            raise AdminError(
                "Driver manager not available",
                status=503,
                code="driver_manager_unavailable",
            )
        return _ok({"drivers": driver_manager.get_status()})

    @app.get("/plugins")
    async def _plugins(_actor: str = Depends(_require_auth)) -> JSONResponse:
        if plugin_manager is None:
            raise AdminError(
                "Plugin manager not available",
                status=503,
                code="plugin_manager_unavailable",
            )
        return _ok({"plugins": plugin_manager.get_status()})

    @app.get("/metrics")
    async def _metrics(_actor: str = Depends(_require_auth)) -> Response:
        if metrics is None:
            raise AdminError(
                "Metrics not available",
                status=503,
                code="metrics_unavailable",
            )
        return Response(content=metrics.render(), media_type=CONTENT_TYPE_LATEST)

    @app.get("/rules")
    async def _get_rules(_actor: str = Depends(_require_auth)) -> JSONResponse:
        data, path = _engine().read_rules_file()
        rules = data.get("rules", []) if isinstance(data, dict) else []
        return _ok(
            {
                "rules": rules,
                "path": str(path) if path else None,
                "format": config_format_for_path(path) if path else None,
                "sha256": config_io.file_sha256(path) if path else None,
            }
        )

    @app.get("/config")
    async def _get_config(_actor: str = Depends(_require_auth)) -> JSONResponse:
        engine = _engine()
        raw = engine.read_config_file()
        sensitive = frozenset(getattr(bridge, "_sensitive", frozenset()))
        return _ok(
            {
                "config": _redact(raw, sensitive),
                "path": str(engine.config_path),
                "format": config_format_for_path(engine.config_path),
                "sha256": config_io.file_sha256(engine.config_path),
            }
        )

    # ------------------------------------------------------------------
    # Raw rules file editor
    # ------------------------------------------------------------------
    def _rules_path() -> Path:
        path = config_io.find_rules(Path(get_data_path()))
        if path is None:
            raise AdminError(
                "No rules file configured", status=404, code="rules_not_found"
            )
        return path

    def _validated_rules_content(
        content: Any, path: Path
    ) -> tuple[str, dict[str, Any]]:
        if not isinstance(content, str):
            raise AdminError("'content' must be a string", code="invalid_body")
        try:
            parsed = parse_raw_config_text(content, path)
        except (ValueError, yaml.YAMLError) as exc:
            raise AdminError(
                "Invalid rules syntax or unsupported format. Use JSON, YAML or TOML.",
                code="rules_parse_error",
            ) from exc
        if not isinstance(parsed.get("rules", []), list):
            raise AdminError(
                "Rules file 'rules' must be an array",
                code="invalid_rules_file",
            )
        try:
            _engine().parse_rules(parsed)
        except ReloadError as exc:
            raise AdminError(
                "Rules validation failed", code=exc.code, details=exc.details
            ) from exc
        return content, parsed

    @app.get("/admin/rules/raw")
    async def _get_rules_raw(_actor: str = Depends(_require_auth)) -> JSONResponse:
        path = _rules_path()
        try:
            payload = path.read_bytes()
            content = payload.decode("utf-8")
        except OSError as exc:
            raise _config_io_error(exc) from exc
        except UnicodeDecodeError as exc:
            raise AdminError(
                "Rules file must be UTF-8", code="rules_encoding_error"
            ) from exc
        return _ok(
            {
                "content": content,
                "format": config_format_for_path(path, content),
                "path": str(path),
                # Hash exactly what was returned, even if the file changes mid-request.
                "sha256": hashlib.sha256(payload).hexdigest(),
            }
        )

    @app.post("/admin/rules/validate")
    async def _validate_rules_raw(
        body: dict = Body(...),
        _actor: str = Depends(_require_auth),
    ) -> JSONResponse:
        path = _rules_path()
        _, parsed = _validated_rules_content(body.get("content"), path)
        rules = _engine().parse_rules(parsed)
        return _ok({"valid": True, "rules": len(rules)})

    @app.put("/admin/rules/raw")
    async def _put_rules_raw(
        request: Request,
        body: dict = Body(...),
        expected_sha256: str | None = None,
        force: bool = False,
        actor: str = Depends(_require_auth),
    ) -> JSONResponse:
        engine = _engine()
        path = _rules_path()
        content, parsed = _validated_rules_content(body.get("content"), path)
        async with engine.lock:
            _conflict_guard(
                path, _extract_expected_sha(request, expected_sha256), force
            )
            rules = engine.parse_rules(parsed)
            payload = content.encode("utf-8")
            try:
                backup_path = config_io.backup_file(path)
                config_io._atomic_write(path, payload)
            except OSError as exc:
                raise _config_io_error(exc) from exc
            new_sha = hashlib.sha256(payload).hexdigest()
            engine.apply_rules(rules)
        audit.record(
            "rules.raw_update",
            actor=actor,
            request=request,
            after={"rules": len(rules)},
            result="ok",
        )
        return _ok(
            {
                "saved": True,
                "rules": len(rules),
                "sha256": new_sha,
                "backup": str(backup_path) if backup_path else None,
            }
        )

    @app.put("/admin/config/global")
    async def _put_config_global(
        request: Request,
        body: dict = Body(...),
        expected_sha256: str | None = None,
        force: bool = False,
        actor: str = Depends(_require_auth),
    ) -> JSONResponse:
        engine = _engine()
        incoming = body.get("global") if "global" in body else body
        if not isinstance(incoming, dict):
            raise AdminError("'global' must be an object", code="invalid_body")
        async with engine.lock:
            raw = _load_config_roundtrip(engine)
            _conflict_guard(
                engine.config_path,
                _extract_expected_sha(request, expected_sha256),
                force,
            )
            global_section = raw.get("global")
            if not isinstance(global_section, dict):
                global_section = {}
                raw["global"] = global_section
            old_global = copy.deepcopy(global_section)
            _merge_global_patch(global_section, incoming)
            _, errors = validate_full_config(raw)
            if errors:
                raise AdminError(
                    "Configuration validation failed",
                    code="invalid_config",
                    details=errors,
                )
            restart_keys = diff_non_hot_global_keys(
                {"global": old_global}, {"global": global_section}
            )
            backup_path = config_io.backup_file(engine.config_path)
            _write_structured(raw, engine.config_path, backup=False)
            engine.apply_config(raw)
        before, after = audit.config_diff(
            {"global": old_global}, {"global": global_section}
        )
        audit.record(
            "config.global_update",
            actor=actor,
            request=request,
            before=before,
            after=after,
            result="ok",
        )
        return _ok(
            {
                "updated": sorted(incoming),
                "backup": str(backup_path) if backup_path else None,
                "sha256": config_io.file_sha256(engine.config_path),
                "restart_required": bool(restart_keys),
                "restart_keys": restart_keys,
            }
        )

    # ------------------------------------------------------------------
    # Rule write endpoints
    # ------------------------------------------------------------------
    @app.post("/admin/rules")
    async def _create_rule(
        request: Request,
        rule: dict = Body(...),
        expected_sha256: str | None = None,
        force: bool = False,
        actor: str = Depends(_require_auth),
    ) -> JSONResponse:
        data, path = _load_rules()
        _conflict_guard(path, _extract_expected_sha(request, expected_sha256), force)
        if not isinstance(rule, dict):
            raise AdminError("Rule must be an object", code="invalid_body")
        data["rules"].append(rule)
        return await _commit_rules(
            data, path, event="rule.create", actor=actor, request=request
        )

    @app.put("/admin/rules")
    async def _replace_rules(
        request: Request,
        body: dict = Body(...),
        expected_sha256: str | None = None,
        force: bool = False,
        actor: str = Depends(_require_auth),
    ) -> JSONResponse:
        data, path = _load_rules()
        _conflict_guard(path, _extract_expected_sha(request, expected_sha256), force)
        rules = body.get("rules")
        if not isinstance(rules, list):
            raise AdminError("Body must contain a 'rules' array", code="invalid_body")
        data["rules"] = rules
        return await _commit_rules(
            data, path, event="rule.replace", actor=actor, request=request
        )

    @app.put("/admin/rules/{rule_id}")
    async def _replace_rule(
        request: Request,
        rule_id: str,
        rule: dict = Body(...),
        expected_sha256: str | None = None,
        force: bool = False,
        actor: str = Depends(_require_auth),
    ) -> JSONResponse:
        data, path = _load_rules()
        _conflict_guard(path, _extract_expected_sha(request, expected_sha256), force)
        if not isinstance(rule, dict):
            raise AdminError("Rule must be an object", code="invalid_body")
        target_idx = None
        for idx, existing in enumerate(data["rules"]):
            if isinstance(existing, dict) and str(existing.get("id", "")) == rule_id:
                target_idx = idx
                break
        if target_idx is None:
            raise AdminError(
                f"Unknown rule: {rule_id}", status=404, code="rule_not_found"
            )
        target = data["rules"][target_idx]
        before = dict(target)
        new_rule = {**rule, "id": rule_id}
        if config_format_for_path(path) == "yaml" and isinstance(target, dict):
            for key in list(target.keys()):
                if key not in new_rule:
                    del target[key]
            for key, value in new_rule.items():
                target[key] = value
        else:
            data["rules"][target_idx] = new_rule
        return await _commit_rules(
            data,
            path,
            event="rule.update",
            actor=actor,
            request=request,
            target=rule_id,
            before=before,
        )

    @app.patch("/admin/rules/{rule_id}")
    async def _update_rule(
        request: Request,
        rule_id: str,
        patch: dict = Body(...),
        expected_sha256: str | None = None,
        force: bool = False,
        actor: str = Depends(_require_auth),
    ) -> JSONResponse:
        data, path = _load_rules()
        _conflict_guard(path, _extract_expected_sha(request, expected_sha256), force)
        target = None
        for rule in data["rules"]:
            if isinstance(rule, dict) and str(rule.get("id", "")) == rule_id:
                target = rule
                break
        if target is None:
            raise AdminError(
                f"Unknown rule: {rule_id}", status=404, code="rule_not_found"
            )
        before = dict(target)
        target.update(patch)
        target["id"] = rule_id
        return await _commit_rules(
            data,
            path,
            event="rule.update",
            actor=actor,
            request=request,
            target=rule_id,
            before=before,
        )

    @app.delete("/admin/rules/{rule_id}")
    async def _delete_rule(
        request: Request,
        rule_id: str,
        expected_sha256: str | None = None,
        force: bool = False,
        actor: str = Depends(_require_auth),
    ) -> JSONResponse:
        data, path = _load_rules()
        _conflict_guard(path, _extract_expected_sha(request, expected_sha256), force)
        remaining = [
            rule
            for rule in data["rules"]
            if not (isinstance(rule, dict) and str(rule.get("id", "")) == rule_id)
        ]
        if len(remaining) == len(data["rules"]):
            raise AdminError(
                f"Unknown rule: {rule_id}", status=404, code="rule_not_found"
            )
        data["rules"] = remaining
        return await _commit_rules(
            data,
            path,
            event="rule.delete",
            actor=actor,
            request=request,
            target=rule_id,
        )

    # ------------------------------------------------------------------
    # Config write endpoint
    # ------------------------------------------------------------------
    @app.patch("/admin/config")
    async def _patch_config(
        request: Request,
        patch: dict = Body(...),
        expected_sha256: str | None = None,
        force: bool = False,
        actor: str = Depends(_require_auth),
    ) -> JSONResponse:
        engine = _engine()
        keys = set(patch)
        rejected = keys - HOT_RELOAD_GLOBAL_KEYS
        if rejected:
            raise AdminError(
                "Keys are not hot-reloadable: " + ", ".join(sorted(rejected)),
                code="not_hot_reloadable",
                details={"allowed": sorted(HOT_RELOAD_GLOBAL_KEYS)},
            )
        async with engine.lock:
            raw = _load_config_roundtrip(engine)
            _conflict_guard(
                engine.config_path,
                _extract_expected_sha(request, expected_sha256),
                force,
            )
            global_section = raw.setdefault("global", {})
            if not isinstance(global_section, dict):
                raise AdminError(
                    "global section is not an object", code="invalid_config"
                )
            before = {key: global_section.get(key) for key in patch}
            global_section.update(patch)
            engine.validate_global(raw)
            backup_path = config_io.backup_file(engine.config_path)
            _write_structured(raw, engine.config_path, backup=False)
            engine.apply_config(raw)
        audit.record(
            "config.update",
            actor=actor,
            request=request,
            before=before,
            after=patch,
            result="ok",
        )
        return _ok(
            {
                "updated": sorted(keys),
                "backup": str(backup_path) if backup_path else None,
                "sha256": config_io.file_sha256(engine.config_path),
            }
        )

    # ------------------------------------------------------------------
    # Plugin endpoints
    # ------------------------------------------------------------------
    @app.post("/admin/plugins/{name}/{action}")
    async def _plugin_action(
        request: Request,
        name: str,
        action: str,
        force: bool = False,
        actor: str = Depends(_require_auth),
    ) -> JSONResponse:
        if plugin_manager is None:
            raise AdminError(
                "Plugin manager not available",
                status=503,
                code="plugin_manager_unavailable",
            )
        engine = _engine()
        try:
            async with engine.lock:
                if action == "enable":
                    await plugin_manager.enable_plugin(name)
                elif action == "disable":
                    await plugin_manager.disable_plugin(name, force=force)
                elif action == "restart":
                    await plugin_manager.restart_plugin(name)
                else:
                    raise AdminError(
                        f"Unknown action: {action}",
                        status=404,
                        code="unknown_action",
                    )
        except Exception as exc:
            status = 409 if type(exc).__name__ == "PluginDependencyError" else 400
            audit.record(
                f"plugin.{action}",
                actor=actor,
                request=request,
                target=name,
                result="fail",
                error=str(exc),
            )
            raise AdminError(str(exc), status=status, code="plugin_error") from exc
        audit.record(
            f"plugin.{action}",
            actor=actor,
            request=request,
            target=name,
            result="ok",
        )
        return _ok({"name": name, "action": action})

    # ------------------------------------------------------------------
    # Driver endpoints
    # ------------------------------------------------------------------
    @app.post("/admin/drivers/{instance_id}/restart")
    async def _restart_driver(
        request: Request,
        instance_id: str,
        actor: str = Depends(_require_auth),
    ) -> JSONResponse:
        if driver_manager is None:
            raise AdminError(
                "Driver manager not available",
                status=503,
                code="driver_manager_unavailable",
            )
        if instance_id not in driver_manager.drivers:
            raise AdminError(
                f"Unknown driver: {instance_id}",
                status=404,
                code="driver_not_found",
            )
        engine = _engine()
        async with engine.lock:
            await driver_manager.restart_driver(instance_id)
        audit.record(
            "driver.restart",
            actor=actor,
            request=request,
            target=instance_id,
            result="ok",
        )
        return _ok({"instance_id": instance_id, "action": "restart"})

    @app.post("/admin/drivers/{instance_id}/reload")
    async def _reload_driver(
        request: Request,
        instance_id: str,
        actor: str = Depends(_require_auth),
    ) -> JSONResponse:
        if driver_manager is None:
            raise AdminError(
                "Driver manager not available",
                status=503,
                code="driver_manager_unavailable",
            )
        if instance_id not in driver_manager.drivers:
            raise AdminError(
                f"Unknown driver: {instance_id}",
                status=404,
                code="driver_not_found",
            )
        engine = _engine()
        raw = engine.read_config_file()
        from drivers.registry import all_drivers

        inst_raw = None
        config_cls = None
        for platform, (cls, _driver) in all_drivers().items():
            candidate = (raw.get(platform, {}) or {}).get(instance_id)
            if candidate is not None:
                inst_raw, config_cls = candidate, cls
                break
        if inst_raw is None or config_cls is None:
            raise AdminError(
                f"No configuration for driver: {instance_id}",
                status=404,
                code="driver_config_not_found",
            )
        try:
            cfg = config_cls.model_validate(inst_raw)
        except Exception as exc:
            raise AdminError(
                f"Invalid driver configuration: {exc}",
                code="invalid_driver_config",
            ) from exc
        async with engine.lock:
            await driver_manager.reload_driver(instance_id, cfg)
            engine.note_driver_config(instance_id, inst_raw)
        audit.record(
            "driver.reload",
            actor=actor,
            request=request,
            target=instance_id,
            result="ok",
        )
        return _ok({"instance_id": instance_id, "action": "reload"})

    @app.get("/admin/config/raw")
    async def _get_config_raw(_actor: str = Depends(_require_auth)) -> JSONResponse:
        engine = _engine()
        path = engine.config_path
        try:
            payload = path.read_bytes()
            content = payload.decode("utf-8")
        except OSError as exc:
            raise _config_io_error(exc) from exc
        except UnicodeDecodeError as exc:
            raise AdminError(
                "Config file must be UTF-8", code="config_encoding_error"
            ) from exc
        return _ok(
            {
                "content": content,
                "format": config_format_for_path(path, content),
                "path": str(path),
                # Hash exactly what was returned, even if the file changes mid-request.
                "sha256": hashlib.sha256(payload).hexdigest(),
            }
        )

    @app.post("/admin/config/validate")
    async def _validate_config_raw(
        body: dict = Body(...),
        _actor: str = Depends(_require_auth),
    ) -> JSONResponse:
        engine = _engine()
        _, parsed = _validated_config(body.get("content"), engine.config_path)
        old_raw = engine.read_config_file()
        restart_keys = diff_non_hot_global_keys(old_raw, parsed)
        return _ok({"valid": True, "restart_keys": restart_keys})

    @app.put("/admin/config/raw")
    async def _put_config_raw(
        request: Request,
        body: dict = Body(...),
        expected_sha256: str | None = None,
        force: bool = False,
        actor: str = Depends(_require_auth),
    ) -> JSONResponse:
        engine = _engine()
        content, parsed = _validated_config(body.get("content"), engine.config_path)
        apply_reload = bool(body.get("apply_reload", True))

        reloaded_info: dict[str, Any] | None = None
        async with engine.lock:
            _conflict_guard(
                engine.config_path,
                _extract_expected_sha(request, expected_sha256),
                force,
            )
            old_raw = engine.read_config_file()
            restart_keys = diff_non_hot_global_keys(old_raw, parsed)
            payload = content.encode("utf-8")
            try:
                backup_path = config_io.backup_file(engine.config_path)
                config_io._atomic_write(engine.config_path, payload)
            except OSError as exc:
                raise _config_io_error(exc) from exc
            new_sha = hashlib.sha256(payload).hexdigest()

        before, after = audit.config_diff(old_raw, parsed)
        if apply_reload:
            try:
                reloaded_info = await engine.reload_all()
            except ReloadError as exc:
                audit.record(
                    "config.raw_update",
                    actor=actor,
                    request=request,
                    before=before,
                    after=after,
                    result="fail",
                    error=exc.code,
                )
                return _err(
                    _status_for_reload(exc.code),
                    exc.code,
                    f"Config saved, but reload failed: {exc}",
                    {
                        "saved": True,
                        "sha256": new_sha,
                        "backup": str(backup_path) if backup_path else None,
                        "reload_error": _safe(exc.details),
                    },
                )

        audit.record(
            "config.raw_update",
            actor=actor,
            request=request,
            before=before,
            after=after,
            result="ok",
        )
        return _ok(
            {
                "saved": True,
                "sha256": new_sha,
                "backup": str(backup_path) if backup_path else None,
                "reloaded": reloaded_info,
                "restart_required": bool(restart_keys),
                "restart_keys": restart_keys,
            }
        )

    @app.put("/admin/drivers/{platform}/{instance_id}")
    async def _upsert_driver_config(
        request: Request,
        platform: str,
        instance_id: str,
        body: dict = Body(...),
        create_only: bool = False,
        expected_sha256: str | None = None,
        force: bool = False,
        actor: str = Depends(_require_auth),
    ) -> JSONResponse:
        config_cls = _driver_config_model(platform)
        clean_id = instance_id.strip()
        if not clean_id:
            raise AdminError("Instance ID cannot be empty", code="invalid_instance_id")
        raw_cfg = (
            body.get("config")
            if "config" in body and isinstance(body.get("config"), dict)
            else body
        )
        if not isinstance(raw_cfg, dict):
            raise AdminError("Driver config must be an object", code="invalid_body")

        engine = _engine()

        async with engine.lock:
            full_raw = _load_config_roundtrip(engine)
            _conflict_guard(
                engine.config_path,
                _extract_expected_sha(request, expected_sha256),
                force,
            )
            for name, section in full_raw.items():
                if name == "global" or (name == platform and not create_only):
                    continue
                if isinstance(section, dict) and clean_id in section:
                    raise AdminError(
                        f"Instance ID already exists on {name}: {clean_id}",
                        status=409,
                        code="duplicate_instance_id",
                    )
            platform_section = full_raw.get(platform)
            existing_inst = (
                dict(platform_section.get(clean_id, {}))
                if isinstance(platform_section, dict)
                and isinstance(platform_section.get(clean_id), dict)
                else {}
            )
            merged_cfg = merge_preserved_secrets(existing_inst, raw_cfg)
            try:
                config_cls.model_validate(merged_cfg)
            except ValidationError as exc:
                raise AdminError(
                    "Invalid driver configuration",
                    code="invalid_driver_config",
                    details=exc.errors(include_input=False, include_context=False),
                ) from exc

            if not isinstance(platform_section, dict):
                full_raw[platform] = {}
            full_raw[platform][clean_id] = merged_cfg
            backup_path = config_io.backup_file(engine.config_path)
            _write_structured(full_raw, engine.config_path, backup=False)
            new_sha = config_io.file_sha256(engine.config_path)
            updated_drivers: list[str] = []
            if bridge is not None:
                bridge.load_sensitive_values(full_raw)
            if driver_manager is not None:
                updated_drivers = await engine.reload_drivers_locked()

        before, after = audit.config_diff(
            {platform: {clean_id: existing_inst}}, {platform: {clean_id: merged_cfg}}
        )
        audit.record(
            "driver.config_update",
            actor=actor,
            request=request,
            target=f"{platform}.{clean_id}",
            before=before,
            after=after,
            result="ok",
        )
        return _ok(
            {
                "platform": platform,
                "instance_id": clean_id,
                "sha256": new_sha,
                "backup": str(backup_path) if backup_path else None,
                "updated_drivers": updated_drivers,
            }
        )

    @app.delete("/admin/drivers/{platform}/{instance_id}")
    async def _delete_driver_config(
        request: Request,
        platform: str,
        instance_id: str,
        expected_sha256: str | None = None,
        force: bool = False,
        actor: str = Depends(_require_auth),
    ) -> JSONResponse:
        _driver_config_model(platform)
        engine = _engine()
        async with engine.lock:
            full_raw = _load_config_roundtrip(engine)
            _conflict_guard(
                engine.config_path,
                _extract_expected_sha(request, expected_sha256),
                force,
            )
            platform_section = full_raw.get(platform)
            if (
                not isinstance(platform_section, dict)
                or instance_id not in platform_section
            ):
                raise AdminError(
                    f"Driver config not found: {platform}.{instance_id}",
                    status=404,
                    code="driver_config_not_found",
                )
            del platform_section[instance_id]
            if not platform_section:
                del full_raw[platform]
            backup_path = config_io.backup_file(engine.config_path)
            _write_structured(full_raw, engine.config_path, backup=False)
            new_sha = config_io.file_sha256(engine.config_path)
            if driver_manager is not None:
                await engine.reload_drivers_locked()

        audit.record(
            "driver.config_delete",
            actor=actor,
            request=request,
            target=f"{platform}.{instance_id}",
            result="ok",
        )
        return _ok(
            {
                "platform": platform,
                "instance_id": instance_id,
                "sha256": new_sha,
                "backup": str(backup_path) if backup_path else None,
            }
        )

    # ------------------------------------------------------------------
    # Real-time Server-Sent Events stream
    # ------------------------------------------------------------------
    @app.get("/stream", response_class=EventSourceResponse)
    async def _stream(
        _actor: str = Depends(_require_auth),
    ) -> AsyncIterator[ServerSentEvent]:
        # FastAPI owns framing, keep-alives, proxy headers and disconnects.
        log_q = log.subscribe_logs(asyncio.get_running_loop(), maxsize=200)
        events: asyncio.Queue[tuple[str, dict[str, Any]]] = asyncio.Queue(maxsize=200)
        handlers: list[tuple[str, Any]] = []

        def handler_for(name: str):
            async def enqueue(**kwargs: Any) -> None:
                payload = {k: _normalize_sse_value(v) for k, v in kwargs.items()}
                if name == "bridge.message" and "text" in payload:
                    text = str(payload["text"] or "")
                    payload["text"] = (
                        "***" if log.contains_sensitive(text) else text[:120]
                    )
                if events.full():
                    events.get_nowait()
                events.put_nowait((name, payload))

            return enqueue

        # Keep both reads alive: cancelling a losing read on every event can
        # discard a log or notification that arrived during the other yield.
        log_read = asyncio.create_task(log_q.get())
        event_read = asyncio.create_task(events.get())
        try:
            if event_bus is not None:
                for name in _SSE_EVENTS:
                    handler = handler_for(name)
                    event_bus.on(name, handler)
                    handlers.append((name, handler))
            yield ServerSentEvent(event="connected", data={"ts": time.time()})
            while True:
                done, _ = await asyncio.wait(
                    (log_read, event_read), return_when=asyncio.FIRST_COMPLETED
                )
                if log_read in done:
                    entry = log_read.result()
                    log_read = asyncio.create_task(log_q.get())
                    yield ServerSentEvent(event="log", data=entry)
                if event_read in done:
                    name, payload = event_read.result()
                    event_read = asyncio.create_task(events.get())
                    yield ServerSentEvent(
                        event=name, data={"event": name, "ts": time.time(), **payload}
                    )
        finally:
            log_read.cancel()
            event_read.cancel()
            log.unsubscribe_logs(log_q)
            if event_bus is not None:
                for name, handler in handlers:
                    event_bus.off(name, handler)

    # ------------------------------------------------------------------
    # Full reload + deprecated alias
    # ------------------------------------------------------------------
    @app.post("/admin/reload")
    async def _reload_all(
        request: Request,
        actor: str = Depends(_require_auth),
    ) -> JSONResponse:
        result = await _engine().reload_all()
        audit.record(
            "reload.full",
            actor=actor,
            request=request,
            result="ok",
            after=result,
        )
        return _ok(result)

    @app.post("/admin/reload/{instance_id}")
    async def _reload_instance_deprecated(
        request: Request,
        instance_id: str,
        actor: str = Depends(_require_auth),
    ) -> JSONResponse:
        if driver_manager is None:
            raise AdminError(
                "Driver manager not available",
                status=503,
                code="driver_manager_unavailable",
            )
        if instance_id not in driver_manager.drivers:
            raise AdminError(
                f"Unknown driver: {instance_id}",
                status=404,
                code="driver_not_found",
            )
        engine = _engine()
        async with engine.lock:
            await driver_manager.restart_driver(instance_id)
        audit.record(
            "driver.restart",
            actor=actor,
            request=request,
            target=instance_id,
            result="ok",
        )
        return _ok(
            {
                "instance_id": instance_id,
                "action": "restart",
                "deprecated": True,
                "use": f"/_nextbridge/admin/drivers/{instance_id}/restart",
            }
        )

    # ------------------------------------------------------------------
    # Built-in shadcn/ui WebUI static serving
    # ------------------------------------------------------------------
    if webui_enabled:
        if not (assets_root / "index.html").is_file():
            logger.warning(
                "WebUI not built; Admin API remains available. From the repository "
                "root run `pnpm --dir webui install` then `pnpm --dir webui run build`."
            )

        wallpapers = WallpaperStore(Path(get_data_path()) / "webui")

        def _wallpaper_snapshot(*, public: bool) -> JSONResponse:
            try:
                return _ok(wallpapers.snapshot(public=public))
            except (OSError, ValueError):
                return _err(
                    503, "wallpaper_unavailable", "Could not load wallpaper settings"
                )

        @app.get("/wallpapers")
        def _login_wallpapers() -> JSONResponse:
            return _wallpaper_snapshot(public=True)

        @app.get("/wallpapers/{asset}")
        def _login_wallpaper_image(asset: str) -> Response:
            try:
                image = wallpapers.image(asset)
            except (OSError, ValueError):
                image = None
            if image is None:
                raise HTTPException(status_code=404)
            content, media_type = image
            return Response(
                content,
                media_type=media_type,
                headers={
                    "Cache-Control": "no-cache",
                    "X-Content-Type-Options": "nosniff",
                    "Content-Security-Policy": "default-src 'none'; sandbox",
                },
            )

        @app.get("/admin/wallpapers")
        def _wallpaper_settings(_actor: str = Depends(_require_auth)) -> JSONResponse:
            return _wallpaper_snapshot(public=False)

        @app.put("/admin/wallpapers")
        @app.delete("/admin/wallpapers")
        async def _publish_wallpapers(
            request: Request, actor: str = Depends(_require_auth)
        ) -> JSONResponse:
            body = None
            if request.method == "PUT":
                if (
                    request.headers.get("content-type", "")
                    .split(";")[0]
                    .strip()
                    .lower()
                    != "application/json"
                ):
                    raise AdminError(
                        "Expected JSON", code="invalid_wallpapers", status=415
                    )
                size = request.headers.get("content-length")
                if (
                    size is not None
                    and size.isdecimal()
                    and (len(size) > 12 or int(size) > MAX_REQUEST_BYTES)
                ):
                    raise AdminError(
                        "Wallpaper request too large",
                        code="wallpaper_too_large",
                        status=413,
                    )
                body = bytearray()
                async for chunk in request.stream():
                    if len(body) + len(chunk) > MAX_REQUEST_BYTES:
                        raise AdminError(
                            "Wallpaper request too large",
                            code="wallpaper_too_large",
                            status=413,
                        )
                    body.extend(chunk)
            try:
                result = await asyncio.to_thread(
                    wallpapers.publish, body, _extract_expected_sha(request, None)
                )
            except WallpaperConflict as exc:
                raise AdminError(
                    "Wallpaper settings changed. Reload before saving.",
                    code="conflict",
                    status=409,
                ) from exc
            except ValueError as exc:
                raise AdminError(
                    "Invalid wallpaper settings or image", code="invalid_wallpapers"
                ) from exc
            except OSError as exc:
                raise AdminError(
                    "Could not save wallpaper settings",
                    code="wallpaper_io_error",
                    status=500,
                ) from exc
            audit.record(
                "wallpapers.reset" if body is None else "wallpapers.update",
                actor=actor,
                request=request,
                after={
                    "count": len(result["config"]["items"]) if result["config"] else 0
                },
            )
            return _ok(result)

        def _asset_path(name: str) -> Path:
            if Path(name).anchor or ".." in Path(name).parts:
                raise HTTPException(status_code=404)
            try:
                path = (assets_root / name).resolve()
            except (OSError, ValueError, RuntimeError) as exc:
                raise HTTPException(status_code=404) from exc
            if not path.is_relative_to(assets_root):
                raise HTTPException(status_code=404)
            return path

        @app.get("/ui", include_in_schema=False)
        async def _ui_redirect(request: Request) -> RedirectResponse:
            return RedirectResponse(url=request.url.path + "/", status_code=307)

        @app.get("/ui/{asset_path:path}", include_in_schema=False)
        async def _ui_static(asset_path: str) -> Response:
            if asset_path and asset_path != "index.html":
                candidate = _asset_path(asset_path)
                if candidate.is_file():
                    media_type, _ = mimetypes.guess_type(str(candidate))
                    cache_ctrl = (
                        "public, max-age=31536000, immutable"
                        if asset_path.startswith("assets/")
                        else "no-cache"
                    )
                    return FileResponse(
                        candidate,
                        media_type=media_type or "application/octet-stream",
                        headers={"Cache-Control": cache_ctrl},
                    )
                if asset_path.startswith("assets/") or "." in Path(asset_path).name:
                    raise HTTPException(status_code=404)
            index_file = _asset_path("index.html")
            if not index_file.is_file():
                return HTMLResponse(
                    _WEBUI_MISSING_HTML,
                    status_code=503,
                    headers={"Cache-Control": "no-store"},
                )
            return FileResponse(
                index_file,
                media_type="text/html; charset=utf-8",
                headers={"Cache-Control": "no-cache"},
            )

    logger.info("Admin API routes registered (/_nextbridge/*)")
    return app
