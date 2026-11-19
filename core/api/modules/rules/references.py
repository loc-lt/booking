"""How a rule's scope is checked against the rest of the system.

A rule can point at a site, a resource type or a resource, and `require_payment` needs a priced
type. The rules module must not know those tables, so the checks are handed to `publish()` as
plain callables built here from the other modules' public services.
"""

from collections.abc import Callable
from typing import Any
from uuid import UUID

from kernel.errors import NotFound
from modules.config import service as config
from modules.resources import service as resources


def _exists(lookup: Callable[[UUID], Any]) -> Callable[[str], bool]:
    def check(value: str) -> bool:
        try:
            lookup(UUID(value))
        except (NotFound, ValueError):
            return False
        return True

    return check


def _priced(scope_key: str, value: str) -> bool:
    """Does this resource type (or this resource's type) have a price to charge?"""
    try:
        if scope_key == "resourceId":
            resource_type = resources.get_resource(UUID(value)).resource_type
        else:
            resource_type = resources.get_resource_type(UUID(value))
    except (NotFound, ValueError):
        return False
    if resource_type.current_policy_version_id is None:
        return False
    body = config.get_policy(resource_type.current_policy_version_id).body
    return int((body.get("price") or {}).get("amount_minor", 0)) > 0


def scope_checks() -> dict[str, Any]:
    """The keyword arguments `rules.service.publish()` expects for its reference checks."""
    return {
        "site_exists": _exists(resources.get_location),
        "type_exists": _exists(resources.get_resource_type),
        "resource_exists": _exists(resources.get_resource),
        "priced": _priced,
    }
