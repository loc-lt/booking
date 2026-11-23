"""Response shapes of the availability module, named exactly like contracts/openapi.yaml."""

from datetime import time
from typing import Any
from uuid import UUID

from modules.availability import service
from modules.availability.models import AvailabilityException
from modules.resources import service as resources


def weekly_json(rows: list[tuple[int, time, time]]) -> list[dict[str, Any]]:
    return [
        {"weekday": d, "opens": a.strftime("%H:%M"), "closes": b.strftime("%H:%M")}
        for d, a, b in rows
    ]


def exception_json(e: AvailabilityException) -> dict[str, Any]:
    return {
        "id": str(e.id),
        "siteId": str(e.location_id) if e.location_id else None,
        "resourceTypeId": str(e.resource_type_id) if e.resource_type_id else None,
        "resourceId": str(e.resource_id) if e.resource_id else None,
        "kind": e.kind.lower(),
        "start": e.during.lower.isoformat(),
        "end": e.during.upper.isoformat(),
        "reasonCode": e.reason_code,
        "note": e.note,
        "createdBy": str(e.created_by_membership_id) if e.created_by_membership_id else None,
        "createdAt": e.created_at.isoformat(),
    }


def exceptions_json(rows: list[AvailabilityException]) -> list[dict[str, Any]]:
    return [exception_json(e) for e in rows]


def present_site_hours(site_id: UUID) -> dict[str, Any]:
    site = resources.get_location(site_id)
    return {
        "siteId": str(site.id),
        "timezone": site.timezone,
        "inherited": False,
        "weekly": weekly_json(service.weekly_hours(location_id=site.id)),
    }


def present_resource_hours(resource_id: UUID) -> dict[str, Any]:
    resource = resources.get_resource(resource_id)
    own = service.weekly_hours(resource_id=resource.id)
    return {
        "resourceId": str(resource.id),
        "siteId": str(resource.location_id),
        "timezone": resource.location.timezone,
        "inherited": not own,
        "weekly": weekly_json(own or service.weekly_hours(location_id=resource.location_id)),
    }
