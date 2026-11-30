"""Public interface of the resources module: sites, resource types, resources."""

import re
from dataclasses import dataclass
from datetime import datetime
from typing import Any
from uuid import UUID
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from django.db import transaction
from django.db.models import Count, QuerySet

from kernel.errors import (
    ApplicationError,
    InvalidTransition,
    NotFound,
    StaleVersion,
    ValidationFailed,
)
from kernel.history import record_status
from modules.config import service as config
from modules.events import service as events
from modules.resources.models import (
    ActiveStatus,
    Extra,
    Location,
    LocationStatus,
    Resource,
    ResourceStatus,
    ResourceType,
    ResourceTypeServices,
)

# ---------- sites ----------


def _slug(label: str, fallback: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", label.lower()).strip("-")[:40]
    return slug or fallback


def check_timezone(name: str, field: str = "timezone") -> str:
    try:
        ZoneInfo(name)
    except (ZoneInfoNotFoundError, ValueError):
        raise ValidationFailed.one(field, "Not an IANA timezone, e.g. Asia/Ho_Chi_Minh.") from None
    return name


@transaction.atomic
def create_location(
    *,
    tenant_id: UUID,
    code: str | None = None,
    name: str,
    timezone_name: str,
    address: dict[str, Any] | None = None,
) -> Location:
    """POST /sites and the create_tenant command (API_KICH_BAN.md 4.1)."""
    check_timezone(timezone_name)
    code = code or _slug(name, "site")
    if Location.objects.filter(code=code).exists():
        raise ValidationFailed.one("code", "A site with this code already exists.")
    return Location.objects.create(
        tenant_id=tenant_id,
        code=code,
        name=name,
        timezone=timezone_name,
        address=address or {},
    )


@transaction.atomic
def update_location(
    *, location_id: UUID, name: str | None, address: dict[str, Any] | None
) -> Location:
    """Timezone is fixed once a site exists: every stored local date depends on it."""
    location = get_location(location_id)
    if name is not None:
        location.name = name
    if address is not None:
        location.address = address
    location.save(update_fields=["name", "address", "updated_at"])
    return location


_SITE_MOVES = {
    "close": (LocationStatus.ACTIVE, LocationStatus.CLOSED),
    "reopen": (LocationStatus.CLOSED, LocationStatus.ACTIVE),
}


def move_location(*, location_id: UUID, move: str, membership_id: UUID | None) -> Location:
    """close: active -> closed. reopen: closed -> active. Nothing is deleted either way."""
    location = Location.objects.select_for_update().filter(id=location_id).first()
    if location is None:
        raise NotFound("No site with this id.")
    expected, target = _SITE_MOVES[move]
    if location.status != expected:
        raise InvalidTransition(f"Cannot {move} a site that is {location.status.lower()}.")
    before = location.status
    location.status = target
    location.save(update_fields=["status", "updated_at"])
    record_status(
        tenant_id=location.tenant_id,
        object_code="site",
        record_id=location.id,
        action=move,
        from_status=before,
        to_status=target,
        membership_id=membership_id,
    )
    events.emit_event(
        tenant_id=location.tenant_id,
        name="site.updated",
        subject_type="site",
        subject_id=location.id,
        actor=_actor(membership_id),
        changes={"status": {"from": before.lower(), "to": target.lower()}},
    )
    return location


def is_open_for_bookings(location: Location) -> bool:
    return location.status == LocationStatus.ACTIVE


def get_location(location_id: UUID) -> Location:
    try:
        return Location.objects.get(id=location_id)
    except Location.DoesNotExist:
        raise NotFound("No site with this id.") from None


def list_locations_qs() -> QuerySet[Location]:
    return Location.objects.exclude(status=LocationStatus.ARCHIVED)


# ---------- resource types ----------


def _actor(membership_id: UUID | None) -> dict[str, str]:
    return events.user_actor(membership_id) if membership_id else events.SYSTEM


def check_slot_minutes(value: int | None) -> int | None:
    if value is None:
        return None
    if not 5 <= value <= 240 or 1440 % value:
        raise ValidationFailed.one(
            "slotMinutes", "Use a length that divides a day: 5, 10, 15, 20, 30, 60, 120..."
        )
    return value


def _config_published(
    resource_type: ResourceType,
    membership_id: UUID | None,
    changes: dict[str, Any],
    versions: dict[str, int],
) -> None:
    events.emit_event(
        tenant_id=resource_type.tenant_id,
        name="config.published",
        subject_type="resource_type",
        subject_id=resource_type.id,
        actor=_actor(membership_id),
        changes=changes,
        config_versions=versions,
    )


@transaction.atomic
def create_resource_type(
    *,
    tenant_id: UUID,
    key: str,
    label: str,
    fields: list[dict[str, Any]],
    flow_config: dict[str, Any],
    membership_id: UUID | None,
    slot_minutes: int | None = 30,
    booking_form_id: UUID | None = None,
) -> ResourceType:
    """One transaction: resource_types, policy_versions v1, field_definitions,
    object_schema_versions, outbox config.published (API_KICH_BAN.md 4.4)."""
    if ResourceType.objects.filter(tenant_id=tenant_id, code=key).exists():
        raise ValidationFailed.one("key", "A resource type with this key already exists.")
    resource_type = ResourceType.objects.create(
        tenant_id=tenant_id,
        code=key,
        name=label,
        slot_minutes=check_slot_minutes(slot_minutes) if slot_minutes is not None else 30,
    )
    policy = config.publish_policy(
        tenant_id=tenant_id,
        resource_type_id=resource_type.id,
        flow_config=flow_config,
        base=None,
        membership_id=membership_id,
    )
    config.publish_fields(
        tenant_id=tenant_id,
        resource_type_id=resource_type.id,
        fields=fields,
        membership_id=membership_id,
        target_type_exists=lambda rt_id: rt_id == resource_type.id or _type_exists(rt_id),
    )
    _apply_booking_form(resource_type, {"bookingFormId": booking_form_id}, is_type=True)
    resource_type.current_policy_version_id = policy.id
    resource_type.save(update_fields=["current_policy_version", "booking_form", "updated_at"])
    _config_published(
        resource_type,
        membership_id,
        {"policyVersion": {"from": None, "to": policy.version}},
        {"flowConfig": policy.version},
    )
    return resource_type


@transaction.atomic
def update_flow_config(
    *,
    resource_type_id: UUID,
    base_version: int,
    flow_config: dict[str, Any] | None,
    membership_id: UUID | None,
    label: str | None = None,
    slot_minutes: int | None = None,
    field_definitions: list[dict[str, Any]] | None = None,
    base_updated_at: datetime | None = None,
    booking_form_data: dict | None = None,
) -> ResourceType:
    """Publish a new policy version. Stale baseVersion -> STALE_VERSION. Bookings already
    made keep pointing at their own policy version (API_KICH_BAN.md 4.5). An edit that
    changes nothing in the policy publishes nothing."""
    resource_type = _lock_type(resource_type_id)
    if base_updated_at is not None and resource_type.updated_at != base_updated_at:
        raise StaleVersion("This resource type changed. Reopen the editor to reload it.")
    if field_definitions is not None and base_updated_at is None:
        raise ValidationFailed.one(
            "baseUpdatedAt", "Required when editing custom field definitions."
        )
    current = config.get_policy(resource_type.current_policy_version_id)
    if base_version != current.version:
        raise StaleVersion(
            f"This edit is based on version {base_version}; the current version is "
            f"{current.version}."
        )
    fields = ["updated_at"]
    if booking_form_data:
        _apply_booking_form(resource_type, booking_form_data, is_type=True)
        fields.append("booking_form")
    if label is not None and label != resource_type.name:
        resource_type.name = label
        fields.append("name")
    if slot_minutes is not None and slot_minutes != resource_type.slot_minutes:
        resource_type.slot_minutes = check_slot_minutes(slot_minutes)
        fields.append("slot_minutes")
    body = config.body_from_flow_config(
        {**config.flow_config_from_body(current.body), **(flow_config or {})}, current.body
    )
    if not config.same_policy(body, current.body):
        policy = config.publish_body(
            tenant_id=resource_type.tenant_id,
            resource_type_id=resource_type.id,
            body=body,
            base=current,
            membership_id=membership_id,
        )
        resource_type.current_policy_version_id = policy.id
        fields.append("current_policy_version")
        _config_published(
            resource_type,
            membership_id,
            {"policyVersion": {"from": current.version, "to": policy.version}},
            {"flowConfig": policy.version},
        )
    if field_definitions is not None:
        forms = config.replace_fields(
            tenant_id=resource_type.tenant_id,
            resource_type_id=resource_type.id,
            fields=field_definitions,
            membership_id=membership_id,
            target_type_exists=_type_exists,
        )
        _config_published(
            resource_type,
            membership_id,
            {"fieldsUpdated": [field["key"] for field in field_definitions]},
            {f"form.{scope}": version for scope, version in forms.items()},
        )
    resource_type.save(update_fields=fields)
    if "name" in fields or "slot_minutes" in fields or "booking_form" in fields:
        events.emit_event(
            tenant_id=resource_type.tenant_id,
            name="resource_type.updated",
            subject_type="resource_type",
            subject_id=resource_type.id,
            actor=_actor(membership_id),
            changes={
                "label": resource_type.name,
                "slotMinutes": resource_type.slot_minutes,
                "bookingFormId": str(resource_type.booking_form_id)
                if resource_type.booking_form_id
                else None,
            },
        )
    return resource_type


@transaction.atomic
def restore_policy_version(
    *, resource_type_id: UUID, version: int, base_version: int, membership_id: UUID | None
) -> ResourceType:
    """Roll back: republish an earlier version's body as the newest version
    (docs/domain/configuration.md, step 5). History is never rewritten."""
    resource_type = _lock_type(resource_type_id)
    current = config.get_policy(resource_type.current_policy_version_id)
    if base_version != current.version:
        raise StaleVersion(
            f"This edit is based on version {base_version}; the current version is "
            f"{current.version}."
        )
    old = config.policy_by_version(resource_type.id, version)
    if old is None:
        raise NotFound("No policy version with this number.")
    if old.version == current.version:
        raise ValidationFailed.one("version", "This version is already the current one.")
    policy = config.publish_body(
        tenant_id=resource_type.tenant_id,
        resource_type_id=resource_type.id,
        body=dict(old.body),
        base=current,
        membership_id=membership_id,
    )
    resource_type.current_policy_version_id = policy.id
    resource_type.save(update_fields=["current_policy_version", "updated_at"])
    _config_published(
        resource_type,
        membership_id,
        {
            "policyVersion": {"from": current.version, "to": policy.version},
            "restoredFrom": old.version,
        },
        {"flowConfig": policy.version},
    )
    return resource_type


def _type_exists(rt_id: UUID) -> bool:
    return ResourceType.objects.exclude(status=ActiveStatus.ARCHIVED).filter(id=rt_id).exists()


@transaction.atomic
def add_fields(
    *, resource_type_id: UUID, fields: list[dict[str, Any]], membership_id: UUID | None
) -> ResourceType:
    resource_type = _lock_type(resource_type_id)
    forms = config.add_fields(
        tenant_id=resource_type.tenant_id,
        resource_type_id=resource_type.id,
        fields=fields,
        membership_id=membership_id,
        target_type_exists=_type_exists,
    )
    _config_published(
        resource_type,
        membership_id,
        {"fieldsAdded": [f["key"] for f in fields]},
        {f"form.{scope}": v for scope, v in forms.items()},
    )
    resource_type.save(update_fields=["updated_at"])
    return resource_type


@transaction.atomic
def archive_field(*, resource_type_id: UUID, key: str, membership_id: UUID | None) -> ResourceType:
    resource_type = _lock_type(resource_type_id)
    forms = config.archive_field(
        tenant_id=resource_type.tenant_id,
        resource_type_id=resource_type.id,
        key=key,
        membership_id=membership_id,
    )
    _config_published(
        resource_type,
        membership_id,
        {"fieldsArchived": [key]},
        {f"form.{scope}": v for scope, v in forms.items()},
    )
    resource_type.save(update_fields=["updated_at"])
    return resource_type


def _lock_type(resource_type_id: UUID) -> ResourceType:
    try:
        return (
            ResourceType.objects.select_for_update()
            .exclude(status=ActiveStatus.ARCHIVED)
            .get(id=resource_type_id)
        )
    except ResourceType.DoesNotExist:
        raise NotFound("No resource type with this id.") from None


def get_resource_type(resource_type_id: UUID) -> ResourceType:
    try:
        return ResourceType.objects.exclude(status=ActiveStatus.ARCHIVED).get(id=resource_type_id)
    except ResourceType.DoesNotExist:
        raise NotFound("No resource type with this id.") from None


def type_keys(resource_type_ids: list[UUID]) -> dict[UUID, str]:
    return dict(ResourceType.objects.filter(id__in=resource_type_ids).values_list("id", "code"))


@dataclass(frozen=True, slots=True)
class ResourceTypeView:
    """Everything the contract's ResourceType needs, gathered from three tables."""

    row: ResourceType
    version: int
    flow_config: dict[str, Any]
    fields: list[dict[str, Any]]


def describe_types(rows: list[ResourceType]) -> list[ResourceTypeView]:
    policies = config.get_policies([r.current_policy_version_id for r in rows])
    fields = config.fields_by_type([r.id for r in rows])
    return [
        ResourceTypeView(
            row=r,
            version=policies[r.current_policy_version_id].version,
            flow_config=config.flow_config_from_body(policies[r.current_policy_version_id].body),
            fields=fields[r.id],
        )
        for r in rows
    ]


def list_resource_types_qs() -> Any:
    return ResourceType.objects.exclude(status=ActiveStatus.ARCHIVED)


@transaction.atomic
def delete_resource_type(*, resource_type_id: UUID, membership_id: UUID | None) -> None:
    row = _lock_type(resource_type_id)
    if (
        Resource.objects.filter(resource_type_id=row.id)
        .exclude(status=ResourceStatus.ARCHIVED)
        .exists()
    ):
        raise InvalidTransition("Delete this type's resources at all sites first.")
    before = row.status
    row.status = ActiveStatus.ARCHIVED
    row.save(update_fields=["status", "updated_at"])
    record_status(
        tenant_id=row.tenant_id,
        object_code="resource_type",
        record_id=row.id,
        action="delete",
        from_status=before,
        to_status=row.status,
        membership_id=membership_id,
    )
    events.emit_event(
        tenant_id=row.tenant_id,
        name="resource_type.deleted",
        subject_type="resource_type",
        subject_id=row.id,
        actor=_actor(membership_id),
    )


# ---------- resources ----------


def _free_code(tenant_id: UUID, location_id: UUID, label: str) -> str:
    """The contract has no `code`; derive a readable one from the label."""
    base = _slug(label, "resource")
    taken = set(
        Resource.objects.filter(
            tenant_id=tenant_id, location_id=location_id, code__startswith=base
        ).values_list("code", flat=True)
    )
    if base not in taken:
        return base
    n = 2
    while f"{base}-{n}" in taken:
        n += 1
    return f"{base}-{n}"


def check_references(references: dict[str, str | list[str]], values: dict[str, Any]) -> None:
    """Validate descriptive references without allocating or checking availability."""
    for key, allowed in references.items():
        targets = allowed if isinstance(allowed, list) else [allowed]
        value = values[key]
        ids = value if isinstance(value, list) else [value]
        normalized = [str(UUID(str(item))) for item in ids]
        valid_ids = {
            str(item)
            for item in Resource.objects.filter(id__in=normalized, resource_type_id__in=targets)
            .exclude(status=ResourceStatus.ARCHIVED)
            .values_list("id", flat=True)
        }
        if len(set(normalized)) != len(normalized) or any(
            item not in valid_ids for item in normalized
        ):
            raise ValidationFailed.one(
                f"customFieldValues.{key}",
                "Choose distinct resources of the allowed types in this tenant.",
            )


@transaction.atomic
def create_resource(
    *,
    tenant_id: UUID,
    resource_type_id: UUID,
    location_id: UUID,
    label: str,
    custom_field_values: dict[str, Any],
    membership_id: UUID | None,
    capacity: int = 1,
    extra_ids: list[UUID] | None = None,
    excluded_extra_ids: list[UUID] | None = None,
    booking_form_data: dict | None = None,
) -> Resource:
    """Values are checked against the type's latest resource form (API_KICH_BAN.md 4.7)."""
    resource_type = _lock_type(resource_type_id)
    location = get_location(location_id)
    schema_id, references = config.validate_values(
        resource_type_id=resource_type.id, scope="resource", values=custom_field_values
    )
    check_references(references, custom_field_values)
    resource = Resource.objects.create(
        tenant_id=tenant_id,
        location=location,
        resource_type=resource_type,
        extra_ids=validate_extra_ids(extra_ids or [], location.id),
        excluded_extra_ids=validate_extra_ids(excluded_extra_ids or [], location.id),
        code=_free_code(tenant_id, location.id, label),
        name=label,
        capacity=capacity,
        attributes=custom_field_values,
        schema_id=schema_id,
    )
    if booking_form_data:
        _apply_booking_form(resource, booking_form_data)
        resource.save(update_fields=["booking_form", "booking_form_mode"])
    events.emit_event(
        tenant_id=tenant_id,
        name="resource.created",
        subject_type="resource",
        subject_id=resource.id,
        actor=_actor(membership_id),
    )
    return resource


@transaction.atomic
def update_resource(
    *,
    resource_id: UUID,
    label: str | None,
    custom_field_values: dict[str, Any] | None,
    membership_id: UUID | None,
    location_id: UUID | None = None,
    capacity: int | None = None,
    base_updated_at: datetime | None = None,
    access: Any = None,
    extra_ids: list[UUID] | None = None,
    excluded_extra_ids: list[UUID] | None = None,
    booking_form_data: dict | None = None,
) -> Resource:
    """New values are checked against the type's latest form, and the row then points at
    that form. Values the request leaves out are not touched."""
    resource = _lock_resource(resource_id)
    if access is not None:
        from kernel import permissions as perms
        from kernel.access import require_perm

        require_perm(access, perms.RESOURCE_MANAGE, resource.location_id)
        if location_id is not None:
            require_perm(access, perms.RESOURCE_MANAGE, location_id)
    if base_updated_at is not None and resource.updated_at != base_updated_at:
        raise StaleVersion("This resource changed. Reopen the editor to reload it.")
    changes: dict[str, Any] = {}
    if location_id is not None and location_id != resource.location_id:
        from modules.booking import service as booking

        destination = get_location(location_id)
        if destination.status != LocationStatus.ACTIVE:
            raise ValidationFailed.one("siteId", "Choose an active destination site.")
        booking.check_resource_relocation(resource.id)
        if Extra.objects.filter(resource_id=resource.id).exists():
            raise ValidationFailed.one(
                "siteId",
                "This resource is linked to an equipment service. "
                "Assign that service to another resource first.",
            )
        changes["siteId"] = {"from": str(resource.location_id), "to": str(location_id)}
        resource.location = destination
        if (
            Resource.objects.filter(location_id=location_id, code=resource.code)
            .exclude(id=resource.id)
            .exists()
        ):
            resource.code = _free_code(resource.tenant_id, location_id, label or resource.name)
        resource.extra_ids = []
        resource.excluded_extra_ids = []
        changes["extraIds"] = []
        changes["excludedExtraIds"] = []
    if capacity is not None and capacity != resource.capacity:
        changes["capacity"] = {"from": resource.capacity, "to": capacity}
        resource.capacity = capacity
    if label is not None and label != resource.name:
        changes["label"] = {"from": resource.name, "to": label}
        resource.name = label
    if custom_field_values is not None:
        schema_id, references = config.validate_values(
            resource_type_id=resource.resource_type_id,
            scope="resource",
            values=custom_field_values,
        )
        check_references(references, custom_field_values)
        changes["customFieldValues"] = sorted(
            k
            for k in set(resource.attributes) | set(custom_field_values)
            if resource.attributes.get(k) != custom_field_values.get(k)
        )
        active_keys = {
            field["key"]
            for field in config.list_fields(resource_type_id=resource.resource_type_id)
            if field.get("scope", "resource") == "resource"
        }
        resource.attributes = {
            **{key: value for key, value in resource.attributes.items() if key not in active_keys},
            **custom_field_values,
        }
        resource.schema_id = schema_id
    if extra_ids is not None:
        resource.extra_ids = validate_extra_ids(extra_ids, resource.location_id, resource.id)
        changes["extraIds"] = resource.extra_ids
    if excluded_extra_ids is not None:
        resource.excluded_extra_ids = validate_extra_ids(excluded_extra_ids, resource.location_id)
        changes["excludedExtraIds"] = resource.excluded_extra_ids
    if booking_form_data:
        _apply_booking_form(resource, booking_form_data)
        changes["bookingForm"] = {
            "mode": resource.booking_form_mode,
            "formId": str(resource.booking_form_id) if resource.booking_form_id else None,
        }
    resource.save()
    if changes:
        events.emit_event(
            tenant_id=resource.tenant_id,
            name="resource.updated",
            subject_type="resource",
            subject_id=resource.id,
            actor=_actor(membership_id),
            changes=changes,
        )
    return resource


# Resource status moves (API_KICH_BAN.md 4.8). Archived resources are gone from lists.
RESOURCE_MOVES: dict[str, tuple[frozenset[str], str]] = {
    "maintenance": (frozenset({ResourceStatus.ACTIVE}), ResourceStatus.MAINTENANCE),
    "deactivate": (
        frozenset({ResourceStatus.ACTIVE, ResourceStatus.MAINTENANCE}),
        ResourceStatus.INACTIVE,
    ),
    "activate": (
        frozenset({ResourceStatus.MAINTENANCE, ResourceStatus.INACTIVE}),
        ResourceStatus.ACTIVE,
    ),
}


@transaction.atomic
def move_resource(
    *, resource_id: UUID, move: str, membership_id: UUID | None, reason: str | None = None
) -> Resource:
    """Change a resource's status. Bookings already made are NOT cancelled: the caller
    returns them so an admin can decide (cancel one by one, or keep)."""
    resource = _lock_resource(resource_id)
    allowed_from, to = RESOURCE_MOVES[move]
    if resource.status not in allowed_from:
        raise InvalidTransition(f"Cannot {move} a resource that is {resource.status.lower()}.")
    before = resource.status
    resource.status = to
    resource.save(update_fields=["status", "updated_at"])
    record_status(
        tenant_id=resource.tenant_id,
        object_code="resource",
        record_id=resource.id,
        action=move,
        from_status=before,
        to_status=to,
        membership_id=membership_id,
        note=reason,
    )
    events.emit_event(
        tenant_id=resource.tenant_id,
        name="resource.updated",
        subject_type="resource",
        subject_id=resource.id,
        actor=_actor(membership_id),
        changes={"status": {"from": before.lower(), "to": to.lower()}},
        data={"reason": reason} if reason else None,
    )
    return resource


def _lock_resource(resource_id: UUID) -> Resource:
    try:
        return (
            Resource.objects.select_for_update()
            .exclude(status=ResourceStatus.ARCHIVED)
            .get(id=resource_id)
        )
    except Resource.DoesNotExist:
        raise NotFound("No resource with this id.") from None


def get_resource(resource_id: UUID) -> Resource:
    try:
        return (
            Resource.objects.select_related("location", "resource_type")
            .exclude(status=ResourceStatus.ARCHIVED)
            .get(id=resource_id)
        )
    except Resource.DoesNotExist:
        raise NotFound("No resource with this id.") from None


def bookable_resources(*, location_id: UUID, resource_type_id: UUID) -> list[Resource]:
    return list(
        Resource.objects.filter(
            location_id=location_id,
            resource_type_id=resource_type_id,
            status=ResourceStatus.ACTIVE,
        ).order_by("position", "name")
    )


@transaction.atomic
def delete_resource(*, resource_id: UUID, access: Any) -> None:
    from kernel import permissions as perms
    from kernel.access import require_perm
    from modules.booking import service as booking

    row = _lock_resource(resource_id)
    require_perm(access, perms.RESOURCE_MANAGE, row.location_id)
    if booking.has_unsettled_bookings(row.id):
        raise InvalidTransition(
            "This resource has upcoming or running bookings. Settle them before deleting it."
        )
    if Extra.objects.filter(resource_id=row.id).exists():
        raise InvalidTransition("Reassign this resource's equipment services before deleting it.")
    before = row.status
    row.status = ResourceStatus.ARCHIVED
    row.save(update_fields=["status", "updated_at"])
    record_status(
        tenant_id=row.tenant_id,
        object_code="resource",
        record_id=row.id,
        action="delete",
        from_status=before,
        to_status=row.status,
        membership_id=access.membership_id,
    )
    events.emit_event(
        tenant_id=row.tenant_id,
        name="resource.deleted",
        subject_type="resource",
        subject_id=row.id,
        actor=_actor(access.membership_id),
    )


def resource_ids_at(location_id: UUID) -> list[UUID]:
    return list(Resource.objects.filter(location_id=location_id).values_list("id", flat=True))


@transaction.atomic
def bulk_resource_action(
    *, access: Any, action: str, resource_ids: list[UUID], booking_form_data: dict | None = None
) -> dict:
    from kernel import permissions as perms
    from kernel.access import require_perm

    results = {}
    # Keep locks in stable order across overlapping bulk requests. Each item's savepoint
    # rolls back its own writes/events on failure without undoing successful items.
    for resource_id in sorted(resource_ids):
        try:
            with transaction.atomic():
                row = _lock_resource(resource_id)
                require_perm(access, perms.RESOURCE_MANAGE, row.location_id)
                target = {
                    "activate": ResourceStatus.ACTIVE,
                    "deactivate": ResourceStatus.INACTIVE,
                }.get(action)
                outcome = "updated"
                if action == "assign_form":
                    if not booking_form_data or "bookingFormMode" not in booking_form_data:
                        raise ValidationFailed.one(
                            "bookingFormMode", "Choose a form assignment mode."
                        )
                    update_resource(
                        resource_id=resource_id,
                        label=None,
                        custom_field_values=None,
                        membership_id=access.membership_id,
                        access=access,
                        booking_form_data=booking_form_data,
                    )
                elif action == "delete":
                    delete_resource(resource_id=resource_id, access=access)
                elif row.status == target:
                    outcome = "unchanged"
                else:
                    move_resource(
                        resource_id=resource_id, move=action, membership_id=access.membership_id
                    )
                results[resource_id] = {"resourceId": str(resource_id), "outcome": outcome}
        except ApplicationError as error:
            results[resource_id] = {
                "resourceId": str(resource_id),
                "outcome": "failed",
                "code": error.code,
                "message": error.detail or error.title,
            }
    return {"results": [results[resource_id] for resource_id in resource_ids]}


def is_active(resource: Resource) -> bool:
    return resource.status == ResourceStatus.ACTIVE


def exception_scope(
    *, site_id: UUID | None, resource_id: UUID | None, resource_type_id: UUID | None = None
) -> tuple[UUID, list[UUID]]:
    """(the site an availability exception applies at, the resources it covers): one resource,
    every resource of one type at the site, or every resource of the site."""
    if resource_id:
        resource = get_resource(resource_id)
        return resource.location_id, [resource.id]
    site = get_location(site_id)
    if resource_type_id:
        resource_type = get_resource_type(resource_type_id)
        covered = Resource.objects.filter(location_id=site.id, resource_type_id=resource_type.id)
        return site.id, list(covered.values_list("id", flat=True))
    return site.id, resource_ids_at(site.id)


def list_resources_qs(
    *,
    resource_type_id: UUID | None = None,
    location_id: UUID | None = None,
    status: str | None = None,
) -> Any:
    qs = Resource.objects.exclude(status=ResourceStatus.ARCHIVED).select_related("resource_type")
    if resource_type_id:
        qs = qs.filter(resource_type_id=resource_type_id)
    if location_id:
        qs = qs.filter(location_id=location_id)
    if status:
        qs = qs.filter(status=status.upper())
    return qs


# ---------- extras catalog ----------


def list_extras_qs() -> QuerySet[Extra]:
    return Extra.objects.all()


def get_extra(extra_id: UUID) -> Extra:
    row = Extra.objects.filter(id=extra_id).first()
    if row is None:
        raise NotFound("No extra with this id.")
    return row


def validate_extra_ids(
    ids: list[UUID], location_id: UUID, resource_id: UUID | None = None
) -> list[str]:
    normalized = [str(value) for value in ids]
    rows = list(Extra.objects.filter(id__in=ids, location_id=location_id))
    if len(set(normalized)) != len(ids) or len(rows) != len(ids):
        raise ValidationFailed.one("extraIds", "Choose distinct services at this site.")
    if resource_id and any(row.resource_id == resource_id for row in rows):
        raise ValidationFailed.one("extraIds", "A resource cannot offer itself as an extra.")
    return normalized


@transaction.atomic
def save_extra(
    *, tenant_id: UUID, data: dict[str, Any], membership_id: UUID, extra_id: UUID | None = None
) -> Extra:
    location = get_location(data["siteId"])
    resource_id = data.get("resourceId")
    if data["kind"] == "resource":
        if not resource_id or data["maxQuantity"] != 1:
            raise ValidationFailed.one(
                "resourceId", "Choose one resource with a maximum quantity of one."
            )
        target = _lock_resource(resource_id)
        if target.location_id != location.id or target.resource_type.booking_mode != "EXCLUSIVE":
            raise ValidationFailed.one(
                "resourceId", "Choose an exclusive resource at the same site."
            )
    elif resource_id:
        raise ValidationFailed.one("resourceId", "Only resource extras reserve equipment.")
    row = get_extra(extra_id) if extra_id else Extra(tenant_id=tenant_id)
    if extra_id and row.location_id != location.id:
        raise ValidationFailed.one("siteId", "An existing extra cannot move to another site.")
    row.location = location
    row.name = data["name"]
    row.kind = data["kind"]
    row.resource_id = resource_id
    row.unit_price_minor = data["unitPriceMinor"]
    row.max_quantity = data["maxQuantity"]
    row.active = data["active"]
    row.save()
    events.emit_event(
        tenant_id=tenant_id,
        name="extra.updated" if extra_id else "extra.created",
        subject_type="extra",
        subject_id=row.id,
        actor=_actor(membership_id),
    )
    return row


def selected_extras(
    *, resource: Resource, selections: list[dict[str, Any]], currency: str
) -> tuple[list[dict[str, Any]], list[Resource]]:
    """Validate offers and snapshot prices. Equipment is allocated by the booking module."""
    snapshots, targets = [], []
    offered = service_assignments([resource])[resource.id]["extraIds"]
    seen, target_ids = set(), {resource.id}
    for index, selection in enumerate(selections):
        extra_id = str(selection["extraId"])
        if extra_id in seen or extra_id not in offered:
            raise ValidationFailed.one(
                f"extras[{index}].extraId", "Choose a distinct extra offered by this resource."
            )
        seen.add(extra_id)
        row = get_extra(UUID(extra_id))
        quantity = selection["quantity"]
        if (
            not row.active
            or row.location_id != resource.location_id
            or not 1 <= quantity <= row.max_quantity
        ):
            raise ValidationFailed.one(
                f"extras[{index}].quantity", "Extra unavailable or quantity exceeds its limit."
            )
        if row.resource_id:
            target = get_resource(row.resource_id)
            if (
                target.id in target_ids
                or target.location_id != resource.location_id
                or target.resource_type.booking_mode != "EXCLUSIVE"
                or quantity != 1
            ):
                raise ValidationFailed.one(
                    f"extras[{index}].extraId",
                    "This equipment cannot be reserved twice or at another site.",
                )
            target_ids.add(target.id)
            targets.append(target)
        snapshots.append(
            {
                "extraId": extra_id,
                "name": row.name,
                "kind": row.kind,
                "resourceId": str(row.resource_id) if row.resource_id else None,
                "quantity": quantity,
                "unitPriceMinor": row.unit_price_minor,
                "amountMinor": quantity * row.unit_price_minor,
                "currency": currency,
            }
        )
    return snapshots, targets


def get_type_services(resource_type_id: UUID, location_id: UUID) -> dict[str, Any]:
    get_resource_type(resource_type_id)
    get_location(location_id)
    row = ResourceTypeServices.objects.filter(
        resource_type_id=resource_type_id, location_id=location_id
    ).first()
    return (
        {"extraIds": row.extra_ids, "version": row.version}
        if row
        else {"extraIds": [], "version": 0}
    )


@transaction.atomic
def set_type_services(
    *,
    resource_type_id: UUID,
    location_id: UUID,
    extra_ids: list[UUID],
    base_version: int,
    membership_id: UUID,
) -> dict[str, Any]:
    resource_type = ResourceType.objects.select_for_update().filter(id=resource_type_id).first()
    if resource_type is None:
        raise NotFound("No resource type with this id.")
    location = get_location(location_id)
    current = get_type_services(resource_type_id, location_id)
    if current["version"] != base_version:
        raise StaleVersion("Service defaults changed. Reload before saving.")
    ids = validate_extra_ids(extra_ids, location_id)
    row, _ = ResourceTypeServices.objects.update_or_create(
        resource_type=resource_type,
        location=location,
        defaults={
            "tenant_id": resource_type.tenant_id,
            "extra_ids": ids,
            "version": base_version + 1,
        },
    )
    events.emit_event(
        tenant_id=resource_type.tenant_id,
        name="resource_type.services_updated",
        subject_type="resource_type",
        subject_id=resource_type.id,
        actor=_actor(membership_id),
        changes={"siteId": str(location_id), "extraIds": ids, "version": row.version},
    )
    return {"extraIds": ids, "version": row.version}


def service_assignments(rows: list[Resource]) -> dict[UUID, dict[str, list[str]]]:
    """Resolve a page in two queries, independently of the number of resources."""
    if not rows:
        return {}
    defaults = {
        (row.resource_type_id, row.location_id): row.extra_ids
        for row in ResourceTypeServices.objects.filter(
            resource_type_id__in={r.resource_type_id for r in rows},
            location_id__in={r.location_id for r in rows},
        )
    }
    ids = {value for values in defaults.values() for value in values} | {
        value for row in rows for value in row.extra_ids
    }
    extras = {str(extra.id): extra for extra in Extra.objects.filter(id__in=ids)}
    result = {}
    for row in rows:

        def applicable(value: str, resource: Resource = row) -> bool:
            extra = extras.get(value)
            return (
                extra is not None
                and extra.location_id == resource.location_id
                and extra.resource_id != resource.id
            )

        inherited = [
            value
            for value in defaults.get((row.resource_type_id, row.location_id), [])
            if applicable(value)
        ]
        effective = [
            value
            for value in dict.fromkeys(inherited + row.extra_ids)
            if value not in row.excluded_extra_ids and applicable(value)
        ]
        result[row.id] = {
            "extraIds": effective,
            "inheritedExtraIds": inherited,
            "additionalExtraIds": row.extra_ids,
            "excludedExtraIds": row.excluded_extra_ids,
        }
    return result


def lock_booking_resources(resource_id: UUID, selections: list[dict[str, Any]]) -> None:
    """Serialize booking creation with relocation, locking equipment in stable order too."""
    targets = set(
        Extra.objects.filter(
            id__in=[item["extraId"] for item in selections], resource_id__isnull=False
        ).values_list("resource_id", flat=True)
    )
    targets.add(resource_id)
    list(Resource.objects.select_for_update().filter(id__in=targets).order_by("id"))


# ---------- reusable booking forms ----------


def _apply_booking_form(row, data, *, is_type=False):
    if is_type:
        form_id = data["bookingFormId"]
    else:
        mode = data.get("bookingFormMode", row.booking_form_mode)
        form_id = data.get("bookingFormId", row.booking_form_id) if mode == "form" else None
        if mode == "form" and not form_id:
            raise ValidationFailed.one("bookingFormId", "Choose a published form.")
        row.booking_form_mode = mode
    if form_id:
        config.published_booking_form(form_id)
    row.booking_form_id = form_id


def effective_booking_form_id(resource):
    if resource.booking_form_mode == "none":
        return None
    return (
        resource.booking_form_id
        if resource.booking_form_mode == "form"
        else resource.resource_type.booking_form_id
    )


def resolved_booking_form(resource):
    origin = (
        "resource"
        if resource.booking_form_mode == "form"
        else "type"
        if resource.booking_form_mode == "inherit"
        else "none"
    )
    form_id = effective_booking_form_id(resource)
    return config.resolve_booking_questions(
        form_id=form_id,
        origin=origin if form_id else "none",
        legacy_type_id=resource.resource_type_id
        if resource.booking_form_mode == "inherit" and not form_id
        else None,
    )


def booking_form_assignments(form_id):
    return (
        ResourceType.objects.filter(booking_form_id=form_id)
        .exclude(status=ActiveStatus.ARCHIVED)
        .count()
        + Resource.objects.filter(booking_form_id=form_id, booking_form_mode="form")
        .exclude(status=ResourceStatus.ARCHIVED)
        .count()
    )


def booking_forms_json(rows):
    rows = list(rows)
    ids = [row.id for row in rows]
    counts = {}
    for model in (ResourceType, Resource):
        groups = (
            model.objects.filter(booking_form_id__in=ids)
            .exclude(status=ResourceStatus.ARCHIVED)
            .values("booking_form_id")
            .annotate(total=Count("id"))
        )
        for group in groups:
            key = group["booking_form_id"]
            counts[key] = counts.get(key, 0) + group["total"]
    return [config.booking_form_json(row, counts.get(row.id, 0)) for row in rows]


def save_booking_form(*, tenant_id, data, membership_id, form_id=None):
    return config.save_booking_form(
        tenant_id=tenant_id,
        data=data,
        membership_id=membership_id,
        form_id=form_id,
        target_type_exists=_type_exists,
    )


def publish_booking_form(*, form_id, base_version, membership_id):
    return config.publish_booking_form(
        form_id=form_id,
        base_version=base_version,
        membership_id=membership_id,
        target_type_exists=_type_exists,
    )


def delete_booking_form(*, form_id, membership_id):
    return config.archive_booking_form(
        form_id=form_id, membership_id=membership_id, is_assigned=booking_form_assignments
    )
