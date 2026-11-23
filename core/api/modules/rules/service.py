"""Public interface of the rules module: storing, publishing and applying booking rules.

A tenant's rules are one rule set with a version. Publishing replaces the whole set (with
baseVersion, like policies), so a booking can always name the exact rules it was checked
against. Adding, editing or deleting ONE rule is a shortcut for the same thing: read the current
set, change one rule, publish the result as the next version. Every rule also carries its own
`version`, `createdAt` and `updatedAt`, which publishing stamps by comparing with the previous
set (new rule: version 1; changed rule: version + 1; untouched rule: unchanged). The rule shape
is docs/examples/rule.json:

  {"id": "guests-max-2h", "label": "...", "scope": {"resourceTypeId": "<uuid>"},
   "priority": 10, "when": <JSONLogic>, "consequence": "deny",
   "limit": {"type": "max_duration", "minutes": 120}, "enabled": true}

scope: {} (whole tenant) | {"siteId"} | {"resourceTypeId"} | {"resourceId"}.
consequence: deny | require_approval | require_payment | set_price. `limit` only on deny rules,
`price` ({amountMinor, per: booking|hour}) only on set_price rules.
"""

import re
from collections.abc import Callable
from typing import Any
from uuid import UUID

from django.db import IntegrityError, transaction
from django.utils import timezone

from kernel.errors import NotFound, StaleVersion, ValidationFailed
from kernel.uuid7 import uuid7
from modules.events import service as events
from modules.rules import jsonlogic
from modules.rules.engine import (
    CONSEQUENCES,
    LIMITS,
    MAX_RULES,
    PRICE_PER,
    Decision,
    Rule,
    evaluate_rules,
)
from modules.rules.models import RuleSetVersion

RULE_SET_VERSION_NONE = 0
RULE_ID = re.compile(r"^[a-z0-9][a-z0-9_-]{0,62}$")
SCOPE_KEYS = ("siteId", "resourceTypeId", "resourceId")
STAMP_KEYS = ("version", "createdAt", "updatedAt")  # set by publish(), never by the caller

# limit type -> (required keys, optional keys)
LIMIT_KEYS: dict[str, tuple[tuple[str, ...], tuple[str, ...]]] = {
    "max_duration": (("minutes",), ()),
    "max_advance": (("days",), ()),
    "quota": (("per",), ("maxBookings", "maxMinutes")),
}


# ---------- reading ----------


def current_rule_set() -> tuple[int, list[dict[str, Any]], RuleSetVersion | None]:
    row = RuleSetVersion.objects.order_by("-version").first()
    if row is None:
        return RULE_SET_VERSION_NONE, [], None
    return row.version, row.rules, row


def list_versions() -> list[RuleSetVersion]:
    return list(RuleSetVersion.objects.order_by("-version"))


def get_version(version: int) -> RuleSetVersion:
    row = RuleSetVersion.objects.filter(version=version).first()
    if row is None:
        raise NotFound("No rule set with this version.")
    return row


def _scope_kind(scope: dict[str, Any]) -> str:
    if "resourceId" in scope:
        return "resource"
    if "resourceTypeId" in scope:
        return "resource_type"
    if "siteId" in scope:
        return "site"
    return "tenant"


def _applies(
    scope: dict[str, Any], location_id: UUID, resource_type_id: UUID, resource_id: UUID
) -> bool:
    kind = _scope_kind(scope)
    if kind == "resource":
        return scope["resourceId"] == str(resource_id)
    if kind == "resource_type":
        return scope["resourceTypeId"] == str(resource_type_id)
    if kind == "site":
        return scope["siteId"] == str(location_id)
    return True


def published_rules(
    *, location_id: UUID, resource_type_id: UUID, resource_id: UUID
) -> tuple[list[Rule], int]:
    """(enabled rules for this booking's scope, most general first; rule set version)."""
    version, raw, _ = current_rule_set()
    picked = [
        r
        for r in raw
        if r.get("enabled", True)
        and _applies(r.get("scope") or {}, location_id, resource_type_id, resource_id)
    ]
    rules = [to_engine(r, version) for r in picked]
    order = {"tenant": 0, "site": 1, "resource_type": 2, "resource": 3}
    return sorted(rules, key=lambda r: order[r.scope]), version


def to_engine(raw: dict[str, Any], version: int = 1) -> Rule:
    return Rule(
        id=raw["id"],
        scope=_scope_kind(raw.get("scope") or {}),
        when=raw.get("when"),
        consequence=raw["consequence"],
        limit=raw.get("limit"),
        price=raw.get("price"),
        priority=int(raw.get("priority", 0)),
        message=raw.get("message") or raw.get("label"),
        version=version,
    )


def decide(rules: list[Rule], context: dict[str, Any]) -> Decision:
    return evaluate_rules(rules, context)


# ---------- publishing ----------


def _check_price(rule: dict[str, Any], consequence: str, err: Callable[[str, str], None]) -> None:
    """A set_price rule carries its price; no other rule may."""
    if consequence != "set_price":
        if "price" in rule:
            err("price", "Only set_price rules have a price.")
        return
    price = rule.get("price")
    if not isinstance(price, dict):
        err("price", "A set_price rule needs a price: {amountMinor, per}.")
        return
    amount = price.get("amountMinor")
    if not isinstance(amount, int) or isinstance(amount, bool) or amount < 0:
        err("price.amountMinor", "Use a whole number, 0 or more.")
    if price.get("per") not in PRICE_PER:
        err("price.per", f"Use one of: {', '.join(PRICE_PER)}.")
    if set(price) - {"amountMinor", "per"}:
        err("price", "Only amountMinor and per.")
    if "limit" in rule:
        err("limit", "A set_price rule has no limit.")


def _check_consequence(i: int, rule: dict[str, Any], errors: list[dict[str, str]]) -> None:
    def err(name: str, message: str) -> None:
        errors.append({"field": f"rules[{i}].{name}", "message": message})

    consequence = rule.get("consequence")
    if consequence not in CONSEQUENCES:
        err("consequence", f"Use one of: {', '.join(CONSEQUENCES)}.")
        return
    _check_price(rule, consequence, err)
    if "limit" not in rule:
        return
    limit = rule["limit"]
    if consequence != "deny":
        err("limit", "Only deny rules have a limit.")
        return
    if not isinstance(limit, dict) or limit.get("type") not in LIMITS:
        err("limit.type", f"Use one of: {', '.join(LIMITS)}.")
        return
    required, optional = LIMIT_KEYS[limit["type"]]
    for key in required:
        if key not in limit:
            err(f"limit.{key}", "Required for this limit.")
    unknown = set(limit) - {"type", *required, *optional}
    if unknown:
        err("limit", f"Unknown key {sorted(unknown)[0]}.")
    for key in ("minutes", "days", "maxBookings", "maxMinutes"):
        if key in limit and (not isinstance(limit[key], int) or limit[key] < 0):
            err(f"limit.{key}", "Use a whole number, 0 or more.")
    if limit["type"] == "quota":
        if limit.get("per") not in ("day", "week"):
            err("limit.per", "Use day or week.")
        if "maxBookings" not in limit and "maxMinutes" not in limit:
            err("limit", "A quota needs maxBookings or maxMinutes.")


def _check_scope(
    i: int,
    rule: dict[str, Any],
    errors: list[dict[str, str]],
    exists: dict[str, Callable[[str], bool]],
    priced: Callable[[str, str], bool],
) -> None:
    scope = rule.get("scope") or {}
    if not isinstance(scope, dict) or len(scope) > 1:
        errors.append(
            {
                "field": f"rules[{i}].scope",
                "message": "Empty (whole tenant) or one of siteId, resourceTypeId, resourceId.",
            }
        )
        return
    unknown = set(scope) - set(SCOPE_KEYS)
    if unknown:
        errors.append(
            {"field": f"rules[{i}].scope", "message": f"Unknown key {sorted(unknown)[0]}."}
        )
        return
    for key, value in scope.items():
        if not exists[key](str(value)):
            errors.append({"field": f"rules[{i}].scope.{key}", "message": "Nothing with this id."})
            return
    # A rule can only switch payment on; the price comes from the resource type. When the
    # scope names one type or resource, a missing price is caught here, not at booking time.
    if rule.get("consequence") == "require_payment":
        for key in ("resourceTypeId", "resourceId"):
            if key in scope and not priced(key, str(scope[key])):
                errors.append(
                    {
                        "field": f"rules[{i}].consequence",
                        "message": "This resource type has no price "
                        "(flowConfig.payment.amountMinor), so there is nothing to charge.",
                    }
                )


def check_rules(
    rules: list[dict[str, Any]],
    *,
    site_exists: Callable[[str], bool],
    type_exists: Callable[[str], bool],
    resource_exists: Callable[[str], bool],
    priced: Callable[[str, str], bool],
) -> None:
    """Every check runs before anything is saved; errors are per field like custom fields.
    `priced(scope_key, id)`: does that resource type (or the resource's type) have a price?"""
    errors: list[dict[str, str]] = []
    seen: set[str] = set()
    exists = {"siteId": site_exists, "resourceTypeId": type_exists, "resourceId": resource_exists}
    if len(rules) > MAX_RULES:
        errors.append({"field": "rules", "message": f"At most {MAX_RULES} rules."})
    for i, rule in enumerate(rules):
        rid = rule.get("id", "")
        if not RULE_ID.match(str(rid)):
            errors.append({"field": f"rules[{i}].id", "message": "Use a-z, 0-9, - and _."})
        if rid in seen:
            errors.append({"field": f"rules[{i}].id", "message": "Duplicate rule id."})
        seen.add(rid)
        for gone, instead in (("stage", "consequence"), ("effect", "consequence and limit")):
            if gone in rule:
                errors.append(
                    {"field": f"rules[{i}].{gone}", "message": f"No longer used; use {instead}."}
                )
        if "enabled" in rule and not isinstance(rule["enabled"], bool):
            errors.append({"field": f"rules[{i}].enabled", "message": "Use true or false."})
        _check_scope(i, rule, errors, exists, priced)
        if rule.get("when") is not None:
            try:
                jsonlogic.check(rule["when"])
            except jsonlogic.JsonLogicError as exc:
                errors.append({"field": f"rules[{i}].when", "message": str(exc)})
        _check_consequence(i, rule, errors)
    if errors:
        raise ValidationFailed(errors)


@transaction.atomic
def publish(
    *,
    tenant_id: UUID,
    base_version: int,
    rules: list[dict[str, Any]],
    note: str | None,
    membership_id: UUID | None,
    site_exists: Callable[[str], bool],
    type_exists: Callable[[str], bool],
    resource_exists: Callable[[str], bool],
    priced: Callable[[str, str], bool],
) -> RuleSetVersion:
    """Replace the tenant's rules with a new version. Old versions stay for history and
    for bookings that were checked against them."""
    last = RuleSetVersion.objects.select_for_update().order_by("-version").first()
    current = last.version if last else 0
    if base_version != current:
        raise StaleVersion(
            f"This edit is based on rule set {base_version}; the current one is {current}."
        )
    check_rules(
        rules,
        site_exists=site_exists,
        type_exists=type_exists,
        resource_exists=resource_exists,
        priced=priced,
    )
    try:
        with transaction.atomic():
            row = RuleSetVersion.objects.create(
                tenant_id=tenant_id,
                version=current + 1,
                rules=_stamped(rules, last),
                note=note,
                published_by_membership_id=membership_id,
            )
    except IntegrityError:  # two first publishes at once
        raise StaleVersion("Someone published rules at the same moment.") from None
    events.emit_event(
        tenant_id=tenant_id,
        name="config.published",
        subject_type="rule_set",
        subject_id=row.id,
        actor=events.user_actor(membership_id) if membership_id else events.SYSTEM,
        changes={"ruleSetVersion": {"from": current, "to": row.version}},
        config_versions={"ruleSet": row.version},
    )
    return row


def _stamped(rules: list[dict[str, Any]], previous: RuleSetVersion | None) -> list[dict[str, Any]]:
    """Give every rule its own version and timestamps by comparing with the previous set."""
    now = timezone.now().isoformat()
    before_at = previous.published_at.isoformat() if previous else now
    before = {r["id"]: r for r in (previous.rules if previous else [])}
    out = []
    for rule in rules:
        content = {k: v for k, v in rule.items() if k not in STAMP_KEYS}
        old = before.get(rule["id"])
        if old is None:
            stamp = {"version": 1, "createdAt": now, "updatedAt": now}
        else:
            old_content = {k: v for k, v in old.items() if k not in STAMP_KEYS}
            version = old.get("version", 1)
            created = old.get("createdAt", before_at)
            if old_content == content:
                stamp = {
                    "version": version,
                    "createdAt": created,
                    "updatedAt": old.get("updatedAt", before_at),
                }
            else:
                stamp = {"version": version + 1, "createdAt": created, "updatedAt": now}
        out.append({**content, **stamp})
    return out


# ---------- one rule at a time ----------


def list_rules(
    *, scope: dict[str, Any], consequence: str | None
) -> tuple[int, list[dict[str, Any]]]:
    """(rule set version, rules at exactly this scope, highest priority first). An empty `scope`
    means no scope filter."""
    version, rules, _ = current_rule_set()
    picked = [
        r
        for r in rules
        if (not scope or (r.get("scope") or {}) == scope)
        and (consequence is None or r["consequence"] == consequence)
    ]
    return version, sorted(picked, key=lambda r: -int(r.get("priority", 0)))


def _find(rules: list[dict[str, Any]], rule_id: str) -> int:
    for i, rule in enumerate(rules):
        if rule["id"] == rule_id:
            return i
    raise NotFound("No rule with this id.")


def _publish_one(
    *,
    tenant_id: UUID,
    version: int,
    rules: list[dict[str, Any]],
    note: str,
    membership_id: UUID | None,
    checks: dict[str, Callable[..., bool]],
) -> RuleSetVersion:
    return publish(
        tenant_id=tenant_id,
        base_version=version,
        rules=rules,
        note=note,
        membership_id=membership_id,
        **checks,
    )


def _rule_in(row: RuleSetVersion, rule_id: str) -> dict[str, Any]:
    return row.rules[_find(row.rules, rule_id)]


def create_rule(
    *,
    tenant_id: UUID,
    fields: dict[str, Any],
    membership_id: UUID | None,
    checks: dict[str, Callable[..., bool]],
) -> dict[str, Any]:
    """Add one rule (published at once as the next rule set version)."""
    version, rules, _ = current_rule_set()
    rule = {"id": str(uuid7()), "enabled": True, **fields}
    row = _publish_one(
        tenant_id=tenant_id,
        version=version,
        rules=[*rules, rule],
        note=f"Add rule: {rule['label']}",
        membership_id=membership_id,
        checks=checks,
    )
    return _rule_in(row, rule["id"])


def update_rule(
    *,
    tenant_id: UUID,
    rule_id: str,
    base_version: int,
    changes: dict[str, Any],
    membership_id: UUID | None,
    checks: dict[str, Callable[..., bool]],
) -> dict[str, Any]:
    """Change label, priority, condition or enabled flag. Scope and consequence stay as created.
    `base_version` is the rule's own version: a stale edit is refused."""
    version, rules, _ = current_rule_set()
    i = _find(rules, rule_id)
    if rules[i].get("version", 1) != base_version:
        raise StaleVersion(
            f"This edit is based on rule version {base_version}; "
            f"the current one is {rules[i].get('version', 1)}."
        )
    edited = [*rules[:i], {**rules[i], **changes}, *rules[i + 1 :]]
    row = _publish_one(
        tenant_id=tenant_id,
        version=version,
        rules=edited,
        note=f"Edit rule: {edited[i].get('label', rule_id)}",
        membership_id=membership_id,
        checks=checks,
    )
    return _rule_in(row, rule_id)


def delete_rule(
    *,
    tenant_id: UUID,
    rule_id: str,
    membership_id: UUID | None,
    checks: dict[str, Callable[..., bool]],
) -> None:
    version, rules, _ = current_rule_set()
    i = _find(rules, rule_id)
    _publish_one(
        tenant_id=tenant_id,
        version=version,
        rules=[*rules[:i], *rules[i + 1 :]],
        note=f"Delete rule: {rules[i].get('label', rule_id)}",
        membership_id=membership_id,
        checks=checks,
    )


def condition_matches(when: dict[str, Any] | None, context: dict[str, Any]) -> bool:
    """Does a rule's condition hold for this context? Absent means always."""
    if when is None:
        return True
    try:
        jsonlogic.check(when)
    except jsonlogic.JsonLogicError as exc:
        raise ValidationFailed.one("when", str(exc)) from None
    return jsonlogic.truthy(jsonlogic.evaluate(when, context))
