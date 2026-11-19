"""Response shapes of the resources module, named exactly like contracts/openapi.yaml."""

from datetime import datetime
from typing import Any
from zoneinfo import ZoneInfo

from modules.resources import service
from modules.resources.models import Location, Resource
from modules.resources.service import ResourceTypeView


def _current_offset(timezone_name: str) -> str:
    """The zone's UTC offset right now, "+07:00". Display only: it changes across DST."""
    raw = datetime.now(ZoneInfo(timezone_name)).strftime("%z")  # "+0700"
    return f"{raw[:3]}:{raw[3:]}"


def site_json(row: Location) -> dict[str, Any]:
    return {
        "id": str(row.id),
        "code": row.code,
        "name": row.name,
        "timezone": row.timezone,
        "currentOffset": _current_offset(row.timezone),
        "address": row.address,
        "status": row.status.lower(),
        "createdAt": row.created_at.isoformat(),
        "updatedAt": row.updated_at.isoformat(),
    }


def sites_json(rows: list[Location]) -> list[dict[str, Any]]:
    return [site_json(row) for row in rows]


def resource_json(row: Resource) -> dict[str, Any]:
    return {
        "id": str(row.id),
        "resourceTypeId": str(row.resource_type_id),
        "siteId": str(row.location_id),
        "label": row.name,
        "code": row.code,
        "status": row.status.lower(),
        "capacity": row.capacity,
        "customFieldValues": row.attributes,
        "createdAt": row.created_at.isoformat(),
        "updatedAt": row.updated_at.isoformat(),
    }


def resources_json(rows: list[Resource]) -> list[dict[str, Any]]:
    return [resource_json(row) for row in rows]


def _availability_config_json(row: Any, flow_config: dict[str, Any]) -> dict[str, Any]:
    """The gap between two bookings is what the policy keeps after one plus before the next."""
    buffers = flow_config.get("buffers") or {}
    return {
        "slotMinutes": row.slot_minutes or 30,
        "bufferMinutes": buffers.get("beforeMinutes", 0) + buffers.get("afterMinutes", 0),
    }


def resource_type_json(view: ResourceTypeView) -> dict[str, Any]:
    row = view.row
    return {
        "id": str(row.id),
        "key": row.code,
        "label": row.name,
        "version": view.version,
        "slotMinutes": row.slot_minutes,
        "bookingMode": row.booking_mode.lower(),
        "fields": view.fields,
        "flowConfig": view.flow_config,
        "availabilityConfig": _availability_config_json(row, view.flow_config),
        "createdAt": row.created_at.isoformat(),
        "updatedAt": row.updated_at.isoformat(),
    }


def present_resource_types(rows: list[Any]) -> list[dict[str, Any]]:
    return [resource_type_json(view) for view in service.describe_types(rows)]


def present_resource_type(row: Any) -> dict[str, Any]:
    return present_resource_types([row])[0]


def policy_version_json(v: Any) -> dict[str, Any]:
    return {
        "version": v.version,
        "status": v.status.lower(),
        "basedOnVersion": v.based_on_version,
        "flowConfig": v.flow_config,
        "publishedBy": (
            str(v.published_by_membership_id) if v.published_by_membership_id else None
        ),
        "publishedAt": v.published_at.isoformat() if v.published_at else None,
    }
