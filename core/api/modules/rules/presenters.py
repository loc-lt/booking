"""Response shapes of the rules module, named exactly like contracts/openapi.yaml."""

from typing import Any

from modules.rules.models import RuleSetVersion


def rule_set_json(row: RuleSetVersion | None, with_rules: bool = True) -> dict[str, Any]:
    if row is None:
        return {"version": 0, "rules": [], "note": None, "publishedBy": None, "publishedAt": None}
    out: dict[str, Any] = {
        "version": row.version,
        "note": row.note,
        "publishedBy": str(row.published_by_membership_id)
        if row.published_by_membership_id
        else None,
        "publishedAt": row.published_at.isoformat(),
        "ruleCount": len(row.rules),
    }
    if with_rules:
        out["rules"] = row.rules
    return out


def rule_json(rule: dict[str, Any]) -> dict[str, Any]:
    """A stored rule as the contract's Rule: the defaults the contract promises are filled in."""
    return {
        "label": rule["id"],
        "scope": {},
        "priority": 0,
        "enabled": True,
        "version": 1,
        **rule,
    }


def rule_list_json(version: int, rules: list[dict[str, Any]]) -> dict[str, Any]:
    """GET /rules. `ruleSetVersion` is the baseVersion a later PUT /rules must send."""
    return {
        "data": [rule_json(r) for r in rules],
        "nextCursor": None,
        "ruleSetVersion": version,
    }


def rule_set_summary_json(row: RuleSetVersion) -> dict[str, Any]:
    return rule_set_json(row, with_rules=False)
