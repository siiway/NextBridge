"""Preview bridge routes without dispatching messages."""

from __future__ import annotations

from typing import TYPE_CHECKING, Any

from services import db, logger
from services.message import NormalizedMessage
from services.routing import evaluate_rule, iter_deliveries
from services.webui_support import SENSITIVE_KEY_HINTS

if TYPE_CHECKING:
    from services.bridge import Bridge


def _lookup_global_id(instance_id: str, user_id: str) -> str | None:
    # msg_db() would initialize the schema and purge mappings on first access.
    store = db._msg_db_instance
    if store is None:
        return None
    try:
        return store.get_global_user_id(instance_id, user_id)
    except Exception:
        # Preview can still check platform IDs when bindings are unavailable.
        return None


def _redact(value: Any) -> Any:
    """Never expose channel credentials, including URLs supplied only in rules."""
    if isinstance(value, dict):
        return {
            key: "***"
            if any(hint in str(key).lower() for hint in SENSITIVE_KEY_HINTS)
            else _redact(item)
            for key, item in value.items()
        }
    if isinstance(value, list):
        return [_redact(item) for item in value]
    if isinstance(value, str):
        return logger.replace_sensitive(value)
    return value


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
        match = evaluate_rule(bridge, msg, rule, _lookup_global_id)
        deliveries: list[dict[str, Any]] = []
        if match.matched:
            matched_count += 1
            for delivery in iter_deliveries(bridge, msg, rule, connect=match.connect):
                deliveries.append(
                    {
                        "target_instance": delivery.instance_id,
                        "target_platform": delivery.platform or "unknown",
                        "target_channel": delivery.channel,
                        "formatted_text": "*** (blocked sensitive)"
                        if delivery.blocked_sensitive
                        else delivery.text,
                        "rich_header": delivery.extra.get("rich_header"),
                        "webhook_title": delivery.extra.get("webhook_title"),
                        "blocked_sensitive": delivery.blocked_sensitive,
                        "skipped_echo": False,
                    }
                )

        results.append(
            {
                "rule_id": rule_id,
                "type": match.type,
                "matched": match.matched,
                "reason": match.reason,
                "deliveries": deliveries,
            }
        )

    return _redact(
        {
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
    )
