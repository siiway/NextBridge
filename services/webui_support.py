"""Support utilities for the built-in NextBridge shadcn/ui WebUI."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import secrets
import time
import tomllib
from collections import defaultdict, deque
from pathlib import Path
from typing import TYPE_CHECKING, Any

from pydantic import ValidationError

from services.config_io import config_format_for_path
from services.config_schema import GlobalConfig
from services.platform_catalog import (
    get_platform_catalog as get_platform_catalog,
    resolve_driver,
    valid_platform_name,
)
from services.reload import HOT_RELOAD_GLOBAL_KEYS

if TYPE_CHECKING:
    from services.metrics import MetricsCollector

SESSION_COOKIE_NAME = "nb_session"
SESSION_TTL_SECONDS = 12 * 3600
_RATE_WINDOW_SECONDS = 5 * 60
_RATE_MAX_FAILURES = 8

# Credential keys for config redaction, preservation and preview masking.
# Message filtering uses registered secret values, not these substrings.
SENSITIVE_KEY_HINTS = (
    "password",
    "secret",
    "token",
    "webhook_url",
    "api_key",
    "apikey",
    "access_key",
    "private_key",
    "credential",
)


# ---------------------------------------------------------------------------
# Signed session cookie + simple per-IP brute-force protection
# ---------------------------------------------------------------------------


class SessionManager:
    """Process-local HMAC-signed session tokens with login failure throttling."""

    def __init__(
        self,
        *,
        secret: bytes | None = None,
        ttl_seconds: int = SESSION_TTL_SECONDS,
        max_failures: int = _RATE_MAX_FAILURES,
        window_seconds: int = _RATE_WINDOW_SECONDS,
    ) -> None:
        self._secret = secret or secrets.token_bytes(32)
        self.ttl_seconds = ttl_seconds
        self._max_failures = max_failures
        self._window_seconds = window_seconds
        self._failures: dict[str, deque[float]] = defaultdict(deque)

    def issue(self, username: str) -> str:
        payload = {
            "u": username,
            "exp": int(time.time()) + self.ttl_seconds,
            "n": secrets.token_hex(8),
        }
        raw = json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
        encoded = base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")
        sig = hmac.new(
            self._secret, encoded.encode("ascii"), hashlib.sha256
        ).hexdigest()
        return f"{encoded}.{sig}"

    def verify(self, token: str, expected_user: str) -> str | None:
        if not token.isascii() or "." not in token:
            return None
        encoded, sig = token.rsplit(".", 1)
        expected_sig = hmac.new(
            self._secret, encoded.encode("ascii"), hashlib.sha256
        ).hexdigest()
        if not hmac.compare_digest(sig, expected_sig):
            return None
        pad = "=" * ((4 - len(encoded) % 4) % 4)
        try:
            payload = json.loads(base64.urlsafe_b64decode(encoded + pad))
        except Exception:
            return None
        if not isinstance(payload, dict):
            return None
        exp = payload.get("exp")
        user = payload.get("u")
        if not isinstance(exp, int) or exp <= int(time.time()):
            return None
        if not isinstance(user, str) or user != expected_user:
            return None
        return user

    def _prune_ip(self, ip: str, now: float) -> deque[float]:
        bucket = self._failures[ip]
        cutoff = now - self._window_seconds
        while bucket and bucket[0] < cutoff:
            bucket.popleft()
        return bucket

    def check_rate_limit(self, ip: str) -> bool:
        """Return True if *ip* is allowed to attempt login."""
        if not ip:
            return True
        now = time.monotonic()
        return len(self._prune_ip(ip, now)) < self._max_failures

    def record_failure(self, ip: str) -> None:
        if not ip:
            return
        now = time.monotonic()
        bucket = self._prune_ip(ip, now)
        bucket.append(now)

    def clear_failures(self, ip: str) -> None:
        self._failures.pop(ip, None)


# ---------------------------------------------------------------------------
# Metrics aggregation
# ---------------------------------------------------------------------------


def build_metrics_summary(metrics: MetricsCollector | None) -> dict[str, Any]:
    """Return structured runtime metrics ready for the WebUI overview."""
    totals = {
        "recv": 0,
        "sent": 0,
        "failures": 0,
        "timeouts": 0,
        "reloads": 0,
        "restarts": 0,
    }
    by_platform: dict[str, dict[str, int]] = {}
    by_instance: dict[str, dict[str, Any]] = {}
    by_rule: dict[str, int] = {}

    if metrics is None:
        return {
            "totals": totals,
            "by_platform": by_platform,
            "by_instance": by_instance,
            "by_rule": by_rule,
        }

    def _plat(name: str) -> dict[str, int]:
        key = name or "unknown"
        return by_platform.setdefault(
            key, {"recv": 0, "sent": 0, "failures": 0, "timeouts": 0}
        )

    def _inst(instance_id: str, platform: str) -> dict[str, Any]:
        key = instance_id or "unknown"
        entry = by_instance.setdefault(
            key,
            {"platform": platform or "unknown", "recv": 0, "sent": 0, "restarts": 0},
        )
        if platform and entry["platform"] == "unknown":
            entry["platform"] = platform
        return entry

    for family in metrics.collect():
        metric_name = family.name
        if not metric_name.endswith("_total"):
            metric_name = f"{metric_name}_total"
        for sample in family.samples:
            if sample.name.endswith("_created"):
                continue
            labels = sample.labels
            val = int(round(float(sample.value or 0.0)))
            if metric_name == "nextbridge_messages_total":
                platform = labels.get("platform", "") or "unknown"
                inst_id = labels.get("instance_id", "") or "unknown"
                direction = labels.get("direction", "")
                if direction == "recv":
                    totals["recv"] += val
                    _plat(platform)["recv"] += val
                    _inst(inst_id, platform)["recv"] += val
                elif direction == "sent":
                    totals["sent"] += val
                    _plat(platform)["sent"] += val
                    _inst(inst_id, platform)["sent"] += val
            elif metric_name == "nextbridge_rule_matches_total":
                rule_id = labels.get("rule_id", "")
                if rule_id:
                    by_rule[rule_id] = by_rule.get(rule_id, 0) + val
            elif metric_name == "nextbridge_send_failures_total":
                platform = labels.get("platform", "") or "unknown"
                totals["failures"] += val
                _plat(platform)["failures"] += val
            elif metric_name == "nextbridge_send_timeouts_total":
                platform = labels.get("platform", "") or "unknown"
                totals["timeouts"] += val
                _plat(platform)["timeouts"] += val
            elif metric_name == "nextbridge_config_reloads_total":
                totals["reloads"] += val
            elif metric_name == "nextbridge_driver_restarts_total":
                platform = labels.get("platform", "") or "unknown"
                inst_id = labels.get("instance_id", "") or "unknown"
                totals["restarts"] += val
                _inst(inst_id, platform)["restarts"] += val

    return {
        "totals": totals,
        "by_platform": by_platform,
        "by_instance": by_instance,
        "by_rule": by_rule,
    }


# ---------------------------------------------------------------------------
# Full config parsing, validation, and secret preservation
# ---------------------------------------------------------------------------


def parse_raw_config_text(text: str, path: Path) -> dict[str, Any]:
    """Parse raw config text according to *path*'s extension."""
    fmt = config_format_for_path(path, text)
    if fmt == "yaml":
        import yaml

        parsed = yaml.safe_load(text)
    elif fmt == "toml":
        parsed = tomllib.loads(text)
    else:
        parsed = json.loads(text)
    if parsed is None:
        return {}
    if not isinstance(parsed, dict):
        raise ValueError("Config file root must be a mapping/object")
    return parsed


def validate_full_config(
    raw: dict[str, Any], *, require_admin_password: bool = True
) -> tuple[GlobalConfig | None, list[dict[str, Any]]]:
    """Validate global config and every driver instance section."""
    errors: list[dict[str, Any]] = []
    validated_global: GlobalConfig | None = None

    global_raw = raw.get("global", {})
    if global_raw is None:
        global_raw = {}
    if not isinstance(global_raw, dict):
        errors.append({"section": "global", "message": "global must be an object"})
    else:
        try:
            validated_global = GlobalConfig.model_validate(global_raw)
            if (
                require_admin_password
                and validated_global.plugins.admin.enable
                and not validated_global.plugins.admin.password
            ):
                errors.append(
                    {
                        "section": "global.plugins.admin.password",
                        "message": "password must not be empty when admin.enable is true",
                    }
                )
        except ValidationError as exc:
            errors.append(
                {
                    "section": "global",
                    "errors": exc.errors(include_input=False, include_context=False),
                }
            )

    external = set()
    if validated_global is not None:
        drivers = validated_global.plugins.drivers
        for name, entry in drivers.external.items():
            if valid_platform_name(name) and entry.module.strip():
                external.add(name)
            else:
                errors.append(
                    {
                        "section": f"global.plugins.drivers.external.{name}",
                        "message": "Invalid external driver name or empty module",
                    }
                )
        for name in drivers.enabled:
            if name in external or (name in raw and name != "global"):
                continue  # Instance sections are checked below.
            if resolve_driver(name) is None:
                errors.append(
                    {
                        "section": "global.plugins.drivers.enabled",
                        "message": f"Unknown or unavailable platform: {name}",
                    }
                )

    for platform, instances in raw.items():
        if platform == "global":
            continue
        if not isinstance(instances, dict):
            errors.append(
                {
                    "section": str(platform),
                    "message": f"'{platform}' must be an object mapping instance IDs to configs",
                }
            )
            continue
        reg_entry = resolve_driver(platform)
        if reg_entry is None and platform not in external:
            errors.append(
                {
                    "section": str(platform),
                    "message": f"Unknown or unavailable platform: {platform}",
                }
            )
            continue
        for inst_id, inst_raw in instances.items():
            if reg_entry is None:
                # A newly declared external driver might only load after restart.
                # Never import a module specified by an untrusted config draft.
                if not isinstance(inst_raw, dict):
                    errors.append(
                        {
                            "section": f"{platform}.{inst_id}",
                            "message": "Driver config must be an object",
                        }
                    )
                continue
            config_cls, _ = reg_entry
            try:
                config_cls.model_validate(inst_raw)
            except ValidationError as exc:
                errors.append(
                    {
                        "section": f"{platform}.{inst_id}",
                        "errors": exc.errors(
                            include_input=False, include_context=False
                        ),
                    }
                )

    return validated_global, errors


def merge_preserved_secrets(existing: Any, incoming: Any) -> Any:
    """Preserve existing secrets for empty or masked editor fields."""
    if isinstance(incoming, dict):
        existing_dict = existing if isinstance(existing, dict) else {}
        out: dict[str, Any] = {}
        for key, value in incoming.items():
            lowered = str(key).lower()
            is_sensitive_key = any(hint in lowered for hint in SENSITIVE_KEY_HINTS)
            if is_sensitive_key and value in ("", "***") and key in existing_dict:
                out[key] = existing_dict[key]
            else:
                out[key] = merge_preserved_secrets(existing_dict.get(key), value)
        return out
    return incoming


def diff_non_hot_global_keys(
    old_raw: dict[str, Any], new_raw: dict[str, Any]
) -> list[str]:
    """Return sorted global config keys changed outside ``HOT_RELOAD_GLOBAL_KEYS``."""
    raw_old_global = old_raw.get("global")
    old_global: dict[str, Any] = (
        raw_old_global if isinstance(raw_old_global, dict) else {}
    )
    raw_new_global = new_raw.get("global")
    new_global: dict[str, Any] = (
        raw_new_global if isinstance(raw_new_global, dict) else {}
    )
    all_keys = set(old_global) | set(new_global)
    changed: list[str] = []
    for key in all_keys:
        if key in HOT_RELOAD_GLOBAL_KEYS:
            continue
        if old_global.get(key) != new_global.get(key):
            changed.append(str(key))
    return sorted(changed)
