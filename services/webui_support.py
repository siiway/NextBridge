"""Support utilities for the built-in NextBridge shadcn/ui WebUI."""

from __future__ import annotations

import base64
import hashlib
import hmac
import importlib
import importlib.util
import json
import secrets
import sys
import time
import tomllib
from collections import defaultdict, deque
from pathlib import Path
from typing import TYPE_CHECKING, Any

from pydantic import ValidationError

from services.config_schema import GlobalConfig
from services.message import NormalizedMessage
from services.reload import HOT_RELOAD_GLOBAL_KEYS

if TYPE_CHECKING:
    from services.bridge import Bridge
    from services.metrics import MetricsCollector

SESSION_COOKIE_NAME = "nb_session"
SESSION_TTL_SECONDS = 12 * 3600
_RATE_WINDOW_SECONDS = 5 * 60
_RATE_MAX_FAILURES = 8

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
# Platform metadata & JSON Schema discovery
# ---------------------------------------------------------------------------


def _field(
    key: str,
    label_zh: str,
    label_en: str,
    placeholder: str = "",
    *,
    required: bool = True,
) -> dict[str, Any]:
    return {
        "key": key,
        "label_zh": label_zh,
        "label_en": label_en,
        "placeholder": placeholder,
        "required": required,
    }


PLATFORM_CATALOG: dict[str, dict[str, Any]] = {
    "qq": {
        "name_zh": "QQ (OneBot / NapCat)",
        "name_en": "QQ (OneBot / NapCat)",
        "channel_fields": [
            _field("group_id", "群号", "Group ID", "123456789", required=False),
            _field(
                "user_id", "私聊 QQ 号", "User ID (DM)", "987654321", required=False
            ),
        ],
    },
    "discord": {
        "name_zh": "Discord",
        "name_en": "Discord",
        "channel_fields": [
            _field("server_id", "服务器 ID", "Server ID", "123456789012345678"),
            _field("channel_id", "频道 ID", "Channel ID", "987654321098765432"),
        ],
    },
    "telegram": {
        "name_zh": "Telegram",
        "name_en": "Telegram",
        "channel_fields": [
            _field("chat_id", "会话 / 群组 ID", "Chat ID", "-1001234567890"),
        ],
    },
    "feishu": {
        "name_zh": "飞书 / Lark",
        "name_en": "Feishu / Lark",
        "channel_fields": [
            _field("chat_id", "群聊 ID", "Chat ID", "oc_xxxxxxxx"),
        ],
    },
    "dingtalk": {
        "name_zh": "钉钉",
        "name_en": "DingTalk",
        "channel_fields": [
            _field(
                "open_conversation_id",
                "会话 ID",
                "Open Conversation ID",
                "cidxxxxxxxx",
            ),
        ],
    },
    "yunhu": {
        "name_zh": "云湖",
        "name_en": "Yunhu",
        "channel_fields": [
            _field("chat_id", "群聊 / 用户 ID", "Chat ID", "12345678"),
            _field(
                "chat_type", "类型 (group/user)", "Chat Type", "group", required=False
            ),
        ],
    },
    "kook": {
        "name_zh": "KOOK",
        "name_en": "KOOK",
        "channel_fields": [
            _field("channel_id", "频道 ID", "Channel ID", "1234567890"),
        ],
    },
    "matrix": {
        "name_zh": "Matrix",
        "name_en": "Matrix",
        "channel_fields": [
            _field("room_id", "房间 ID", "Room ID", "!abc123:matrix.org"),
        ],
    },
    "mattermost": {
        "name_zh": "Mattermost",
        "name_en": "Mattermost",
        "channel_fields": [
            _field("channel_id", "频道 ID", "Channel ID", "channel_id"),
        ],
    },
    "rocketchat": {
        "name_zh": "Rocket.Chat",
        "name_en": "Rocket.Chat",
        "channel_fields": [
            _field("room_id", "房间 ID", "Room ID", "GENERAL"),
        ],
    },
    "signal": {
        "name_zh": "Signal",
        "name_en": "Signal",
        "channel_fields": [
            _field("recipient", "群组或手机号", "Recipient", "+12025551234"),
        ],
    },
    "slack": {
        "name_zh": "Slack",
        "name_en": "Slack",
        "channel_fields": [
            _field("channel_id", "频道 ID", "Channel ID", "C0123456789"),
        ],
    },
    "teams": {
        "name_zh": "Microsoft Teams",
        "name_en": "Microsoft Teams",
        "channel_fields": [
            _field("conversation_id", "会话 ID", "Conversation ID", "19:xxx@thread"),
            _field(
                "service_url",
                "服务地址",
                "Service URL",
                "https://smba.trafficmanager.net/apis/",
                required=False,
            ),
        ],
    },
    "googlechat": {
        "name_zh": "Google Chat",
        "name_en": "Google Chat",
        "channel_fields": [
            _field("space_name", "Space 名称", "Space Name", "spaces/AAAAxxxx"),
        ],
    },
    "vocechat": {
        "name_zh": "VoceChat",
        "name_en": "VoceChat",
        "channel_fields": [
            _field("gid", "群组 ID", "Group ID", "1", required=False),
            _field("uid", "私聊用户 ID", "User ID", "2", required=False),
        ],
    },
    "whatsapp": {
        "name_zh": "WhatsApp",
        "name_en": "WhatsApp",
        "channel_fields": [
            _field("chat_id", "会话 JID", "Chat JID", "1234567890@g.us"),
        ],
    },
    "webhook": {
        "name_zh": "Webhook",
        "name_en": "Webhook",
        "channel_fields": [
            _field("target", "目标标识", "Target Key", "default", required=False),
        ],
    },
}


def try_import_driver(platform: str) -> None:
    """Best-effort import of a built-in driver module to populate registry."""
    if not platform or not platform.isidentifier():
        return
    module_name = f"drivers.{platform}"
    if module_name in sys.modules:
        return
    try:
        if importlib.util.find_spec(module_name) is not None:
            importlib.import_module(module_name)
    except Exception:
        # Optional system/pip dependencies (e.g. libmagic for neonize) may be absent.
        pass


def get_platform_catalog(*, discover: bool = True) -> list[dict[str, Any]]:
    """Return platform metadata paired with registered Pydantic config schemas."""
    from drivers.registry import all_drivers

    if discover:
        for platform in PLATFORM_CATALOG:
            try_import_driver(platform)

    registry = all_drivers()
    names = sorted(set(PLATFORM_CATALOG) | set(registry))
    items: list[dict[str, Any]] = []
    for name in names:
        meta = PLATFORM_CATALOG.get(name, {})
        reg_entry = registry.get(name)
        schema: dict[str, Any] | None = None
        capabilities: list[str] = []
        loaded = reg_entry is not None
        if reg_entry is not None:
            config_cls, driver_cls = reg_entry
            try:
                schema = config_cls.model_json_schema()
            except Exception:
                schema = None
            driver_meta = getattr(driver_cls, "meta", None)
            caps = getattr(driver_meta, "capabilities", None) or ()
            capabilities = sorted(getattr(c, "name", str(c)).lower() for c in caps)
        items.append(
            {
                "platform": name,
                "name_zh": meta.get("name_zh", name),
                "name_en": meta.get("name_en", name),
                "channel_fields": meta.get("channel_fields", []),
                "loaded": loaded,
                "capabilities": capabilities,
                "config_schema": schema,
            }
        )
    return items


# ---------------------------------------------------------------------------
# Routing Dry-Run Simulator
# ---------------------------------------------------------------------------


def _diagnose_match_block(
    bridge: Bridge, msg: NormalizedMessage, match_cfg: dict | None
) -> str | None:
    if not match_cfg:
        return None
    keywords = match_cfg.get("keywords") or []
    if keywords:
        text = (msg.text or "").lower()
        if not any(str(k).lower() in text for k in keywords):
            return "keyword_mismatch"
    users = match_cfg.get("users") or {}
    include = {str(x) for x in (users.get("include") or [])}
    exclude = {str(x) for x in (users.get("exclude") or [])}
    if not include and not exclude:
        return None
    identity: set[str] = set()
    if msg.user_id:
        identity.add(str(msg.user_id))
        try:
            from services.db import msg_db

            global_id = msg_db().get_global_user_id(msg.instance_id, msg.user_id)
            if global_id:
                identity.add(str(global_id))
        except Exception:
            pass
    if exclude and identity & exclude:
        return "user_excluded"
    if include and not (identity & include):
        return "user_not_included"
    return None


def simulate_routing(bridge: Bridge, payload: dict[str, Any]) -> dict[str, Any]:
    """Dry-run routing evaluation without writing to DB or sending messages."""
    instance_id = str(payload.get("instance_id") or "").strip()
    if not instance_id:
        raise ValueError("instance_id is required")

    platform = str(payload.get("platform") or "").strip()
    if not platform and instance_id in bridge._senders:
        platform = str(bridge._senders[instance_id][0] or "")
    if not platform:
        platform = "unknown"

    channel = payload.get("channel") or {}
    if not isinstance(channel, dict):
        raise ValueError("channel must be an object")

    user = str(payload.get("user") or "Alice")
    user_id = str(payload.get("user_id") or "10001")
    username = str(payload.get("username") or "")
    text = str(payload.get("text") or "")

    msg = NormalizedMessage(
        platform=platform,
        instance_id=instance_id,
        channel=dict(channel),
        user_id=user_id,
        nickname=user,
        username=username,
        text=text,
        message_id="dry-run",
    )
    bridge.sanitize_names(msg)

    results: list[dict[str, Any]] = []
    matched_count = 0

    for idx, rule in enumerate(bridge._rules):
        if not isinstance(rule, dict):
            continue
        rule_id = str(rule.get("id") or f"rule-{idx + 1}")
        rule_type = "connect" if rule.get("type") == "connect" else "forward"
        raw_base_msg = rule.get("msg")
        base_msg_cfg: dict[str, Any] = (
            raw_base_msg if isinstance(raw_base_msg, dict) else {}
        )

        match_reason = _diagnose_match_block(bridge, msg, rule.get("match"))
        if match_reason is not None:
            results.append(
                {
                    "rule_id": rule_id,
                    "type": rule_type,
                    "matched": False,
                    "reason": match_reason,
                    "deliveries": [],
                }
            )
            continue

        if rule_type == "connect":
            raw_channels = rule.get("channels")
            channels: dict[str, Any] = (
                raw_channels if isinstance(raw_channels, dict) else {}
            )
            if instance_id not in channels:
                reason = "instance_not_in_rule"
                matched = False
            elif not bridge._matches_channel(msg, channels):
                reason = "channel_mismatch"
                matched = False
            else:
                reason = "matched"
                matched = True
            targets: dict[str, Any] = channels
        else:
            raw_from = rule.get("from")
            from_cfg: dict[str, Any] = raw_from if isinstance(raw_from, dict) else {}
            raw_to = rule.get("to")
            to_cfg: dict[str, Any] = raw_to if isinstance(raw_to, dict) else {}
            if instance_id not in from_cfg:
                reason = "instance_not_in_rule"
                matched = False
            elif not bridge._matches_from(msg, from_cfg):
                reason = "channel_mismatch"
                matched = False
            else:
                reason = "matched"
                matched = True
            targets = to_cfg

        deliveries: list[dict[str, Any]] = []
        if matched:
            matched_count += 1
            for target_id, raw_target in targets.items():
                if not isinstance(raw_target, dict):
                    continue
                target_channel = {k: v for k, v in raw_target.items() if k != "msg"}
                raw_override = raw_target.get("msg")
                override_msg: dict[str, Any] = (
                    raw_override if isinstance(raw_override, dict) else {}
                )
                merged_msg = {**base_msg_cfg, **override_msg}
                skipped_echo = bridge._should_skip_echo(target_id, target_channel, msg)
                if skipped_echo:
                    continue
                formatted_text, extra = bridge._build_formatted(msg, merged_msg)
                target_platform = ""
                if target_id in bridge._senders:
                    target_platform = str(bridge._senders[target_id][0] or "")
                blocked_sensitive = bridge._is_sensitive(formatted_text)
                deliveries.append(
                    {
                        "target_instance": target_id,
                        "target_platform": target_platform or "unknown",
                        "target_channel": target_channel,
                        "formatted_text": "*** (blocked sensitive)"
                        if blocked_sensitive
                        else formatted_text,
                        "rich_header": extra.get("rich_header"),
                        "webhook_title": extra.get("webhook_title"),
                        "blocked_sensitive": blocked_sensitive,
                        "skipped_echo": False,
                    }
                )

        results.append(
            {
                "rule_id": rule_id,
                "type": rule_type,
                "matched": matched,
                "reason": reason,
                "deliveries": deliveries,
            }
        )

    return {
        "input": {
            "instance_id": instance_id,
            "platform": platform,
            "channel": channel,
            "user": msg.user,
            "user_id": user_id,
            "text": msg.text,
        },
        "matched_rules": matched_count,
        "total_rules": len(results),
        "results": results,
    }


# ---------------------------------------------------------------------------
# Full config parsing, validation, and secret preservation
# ---------------------------------------------------------------------------


def config_format_for_path(path: Path) -> str:
    ext = path.suffix.lower()
    if ext in {".yaml", ".yml"}:
        return "yaml"
    if ext == ".toml":
        return "toml"
    return "json"


def parse_raw_config_text(text: str, path: Path) -> dict[str, Any]:
    """Parse raw config text according to *path*'s extension."""
    ext = path.suffix.lower()
    if ext in {".yaml", ".yml"}:
        import yaml

        parsed = yaml.safe_load(text)
    elif ext == ".toml":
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
    from drivers.registry import all_drivers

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
            errors.append({"section": "global", "errors": exc.errors()})

    for platform in raw:
        if platform == "global":
            continue
        try_import_driver(str(platform))

    registry = all_drivers()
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
        reg_entry = registry.get(platform)
        if reg_entry is None:
            continue
        config_cls, _ = reg_entry
        for inst_id, inst_raw in instances.items():
            try:
                config_cls.model_validate(inst_raw)
            except ValidationError as exc:
                errors.append(
                    {
                        "section": f"{platform}.{inst_id}",
                        "errors": exc.errors(),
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
