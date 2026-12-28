"""Shared routing decisions for new messages, before any delivery side effects."""

from __future__ import annotations

from collections.abc import Callable, Iterator
from dataclasses import dataclass
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from services.bridge import Bridge
    from services.message import NormalizedMessage

LookupGlobalID = Callable[[str, str], str | None]


def condition_failure(
    msg: NormalizedMessage, match_cfg: dict | None, lookup: LookupGlobalID
) -> str | None:
    """Check keywords first, then platform and global IDs (exclude wins)."""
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
        global_id = lookup(msg.instance_id, msg.user_id)
        if global_id:
            identity.add(str(global_id))
    if exclude and identity & exclude:
        return "user_excluded"
    if include and not (identity & include):
        return "user_not_included"
    return None


@dataclass(frozen=True, slots=True)
class RuleMatch:
    connect: bool
    reason: str

    @property
    def type(self) -> str:
        return "connect" if self.connect else "forward"

    @property
    def matched(self) -> bool:
        return self.reason == "matched"


def evaluate_rule(
    bridge: Bridge, msg: NormalizedMessage, rule: dict, lookup: LookupGlobalID
) -> RuleMatch:
    connect = rule.get("type") == "connect"
    failure = condition_failure(msg, rule.get("match"), lookup)
    if failure:
        return RuleMatch(connect, failure)
    sources = rule.get("channels" if connect else "from")
    if not isinstance(sources, dict) or msg.instance_id not in sources:
        return RuleMatch(connect, "instance_not_in_rule")
    matches = bridge._matches_channel if connect else bridge._matches_from
    if not matches(msg, sources):
        return RuleMatch(connect, "channel_mismatch")
    return RuleMatch(connect, "matched")


@dataclass(slots=True)
class Delivery:
    instance_id: str
    channel: dict
    platform: str | None
    text: str
    extra: dict
    blocked_sensitive: bool


def iter_deliveries(
    bridge: Bridge, msg: NormalizedMessage, rule: dict, *, connect: bool
) -> Iterator[Delivery]:
    """Resolve non-echo targets lazily, including offline and blocked diagnostics."""
    targets = rule.get("channels" if connect else "to")
    if not isinstance(targets, dict):
        return
    raw_base = rule.get("msg")
    base = raw_base if isinstance(raw_base, dict) else {}
    shared = None
    if not connect:
        # Forward formats once for the entire rule, even for mixed destinations.
        webhook = any(
            isinstance(ch, dict) and "webhook_url" in ch for ch in targets.values()
        )
        shared = bridge._build_formatted(msg, base, is_webhook=webhook)

    for target_id, target in targets.items():
        if not isinstance(target, dict):
            continue
        channel = {k: v for k, v in target.items() if k != "msg"} if connect else target
        if bridge._should_skip_echo(target_id, channel, msg):
            continue
        if shared is None:
            # Only connect supports per-target message overrides.
            override = target.get("msg")
            merged = {**base, **override} if isinstance(override, dict) else dict(base)
            webhook = "webhook_url" in target
            if webhook:
                merged["webhook_url"] = target["webhook_url"]
            formatted, extra = bridge._build_formatted(msg, merged, is_webhook=webhook)
        else:
            formatted, extra = shared

        blocked = bridge._is_sensitive(formatted)
        sender = bridge._senders.get(target_id)
        platform = sender[0] if sender else None
        text, kwargs = formatted, extra
        if not blocked and sender is not None:
            text, kwargs = bridge._normalize_target_cqface(platform, formatted, extra)
        yield Delivery(target_id, channel, platform, text, kwargs, blocked)
