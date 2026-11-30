"""Reusable booking-question drafts and immutable published versions."""

from copy import deepcopy

from django.db import transaction
from django.db.models import Max

from kernel.errors import NotFound, StaleVersion, ValidationFailed
from modules.config import fields as engine
from modules.config.models import (
    BookingForm,
    BookingFormVersion,
    FieldDefinition,
    ObjectSchemaVersion,
)
from modules.events import service as events


def booking_forms_qs():
    return BookingForm.objects.filter(archived=False).select_related("published_version")


def get_booking_form(form_id, *, lock=False):
    qs = booking_forms_qs()
    if lock:
        qs = BookingForm.objects.select_for_update().filter(archived=False)
    try:
        return qs.get(id=form_id)
    except BookingForm.DoesNotExist:
        raise NotFound("No booking form with this id.") from None


def published_booking_form(form_id):
    form = get_booking_form(form_id, lock=True)
    if not form.published_version_id:
        raise ValidationFailed.one("bookingFormId", "Publish this form before assigning it.")
    return form


def booking_form_json(form, assignment_count=0):
    published = form.published_version
    return {
        "id": str(form.id),
        "name": form.name,
        "description": form.description,
        "fields": form.fields,
        "version": form.revision,
        "publishedVersion": published.version if published else None,
        "publishedFields": published.fields if published else [],
        "hasUnpublishedChanges": not published
        or (published.name, published.description, published.fields)
        != (form.name, form.description, form.fields),
        "assignmentCount": assignment_count,
        "createdAt": form.created_at.isoformat(),
        "updatedAt": form.updated_at.isoformat(),
    }


def _fields(fields, target_type_exists):
    normalized = deepcopy(fields)
    for index, field in enumerate(normalized):
        if field.get("scope", "booking") != "booking":
            raise ValidationFailed.one(
                f"fields[{index}].scope", "Booking forms only contain booking questions."
            )
        field["scope"] = "booking"
        validation = field.get("validation", {})
        for key in ("targetResourceTypeId", "targetResourceTypeIds"):
            if key in validation:
                ids = validation[key] if isinstance(validation[key], list) else [validation[key]]
                if any(not target_type_exists(value) for value in ids):
                    raise ValidationFailed.one(
                        f"fields[{index}].validation.{key}",
                        "Choose existing resource types in this tenant.",
                    )
                validation[key] = (
                    [str(value) for value in ids]
                    if isinstance(validation[key], list)
                    else str(ids[0])
                )
    engine.check_definitions(normalized)
    return normalized


def _check_identity(form, fields):
    versions = BookingFormVersion.objects.filter(form=form).order_by("version")
    old = {field["key"]: field for version in versions for field in version.fields}
    current = (
        {field["key"] for field in form.published_version.fields}
        if form.published_version_id
        else set()
    )
    for index, field in enumerate(fields):
        previous = old.get(field["key"])
        if not previous:
            continue
        if field["key"] not in current:
            raise ValidationFailed.one(
                f"fields[{index}].key", "This archived question key cannot be reused."
            )

        def shape(value):
            validation = value.get("validation") or {}
            return (
                value["type"],
                validation.get("targetResourceTypeId"),
                sorted(validation.get("targetResourceTypeIds", [])),
            )

        if shape(field) != shape(previous):
            raise ValidationFailed.one(
                f"fields[{index}].type",
                "A published question's type and reference targets cannot change. "
                "Add a new question instead.",
            )


def _event(form, name, membership_id):
    events.emit_event(
        tenant_id=form.tenant_id,
        name=name,
        subject_type="booking_form",
        subject_id=form.id,
        actor=events.user_actor(membership_id) if membership_id else events.SYSTEM,
    )


@transaction.atomic
def save_booking_form(*, tenant_id, data, membership_id, target_type_exists, form_id=None):
    form = get_booking_form(form_id, lock=True) if form_id else BookingForm(tenant_id=tenant_id)
    if form_id and data["baseVersion"] != form.revision:
        raise StaleVersion("This form changed. Reopen it before saving.")
    fields = _fields(data["fields"], target_type_exists)
    if form_id:
        _check_identity(form, fields)
        form.revision += 1
    form.name, form.description, form.fields = data["name"], data.get("description", ""), fields
    form.save()
    _event(form, "booking_form.saved", membership_id)
    return form


@transaction.atomic
def publish_booking_form(*, form_id, base_version, membership_id, target_type_exists):
    form = get_booking_form(form_id, lock=True)
    if base_version != form.revision:
        raise StaleVersion("This form changed. Reopen it before publishing.")
    fields = _fields(form.fields, target_type_exists)
    _check_identity(form, fields)
    schema, _ = engine.compile_schema(fields)
    last = (
        BookingFormVersion.objects.filter(form=form).aggregate(value=Max("version"))["value"] or 0
    )
    version = BookingFormVersion.objects.create(
        tenant_id=form.tenant_id,
        form=form,
        version=last + 1,
        name=form.name,
        description=form.description,
        fields=fields,
        json_schema=schema,
    )
    form.published_version = version
    form.revision += 1
    form.save(update_fields=["published_version", "revision", "updated_at"])
    _event(form, "booking_form.published", membership_id)
    return form


@transaction.atomic
def archive_booking_form(*, form_id, membership_id, is_assigned):
    form = get_booking_form(form_id, lock=True)
    if is_assigned(form.id):
        raise ValidationFailed.one(
            "formId",
            "This form is assigned. Change resource and resource-type assignments "
            "before deleting it.",
        )
    form.archived = True
    form.save(update_fields=["archived", "updated_at"])
    _event(form, "booking_form.deleted", membership_id)


def resolve_booking_questions(*, form_id=None, origin="none", legacy_type_id=None):
    result = {
        "formId": None,
        "versionId": None,
        "version": 0,
        "name": "",
        "description": "",
        "fields": [],
        "origin": origin,
    }
    if form_id:
        form = get_booking_form(form_id)
        version = form.published_version
        if version is None:
            raise ValidationFailed.one("bookingFormId", "The assigned form is not published.")
        return {
            **result,
            "formId": str(form.id),
            "versionId": str(version.id),
            "version": version.version,
            "name": version.name,
            "description": version.description,
            "fields": version.fields,
        }
    if (
        legacy_type_id
        and FieldDefinition.objects.filter(
            resource_type_id=legacy_type_id, object_code="booking", status="PUBLISHED"
        ).exists()
    ):
        version = (
            ObjectSchemaVersion.objects.filter(
                resource_type_id=legacy_type_id, object_code="booking"
            )
            .order_by("-version")
            .first()
        )
        if version and version.ui_schema:
            return {
                **result,
                "versionId": str(version.id),
                "version": version.version,
                "fields": version.ui_schema,
                "origin": "legacy",
            }
    return result


def validate_booking_questions(resolved, values):
    schema, _ = engine.compile_schema(resolved["fields"])
    errors = engine.check_values(schema, values, "customFieldValues")
    if errors:
        raise ValidationFailed(errors)
    references = engine.reference_fields(schema, resolved["fields"])
    return {key: target for key, target in references.items() if key in values}


def booking_form_snapshot(form_version_id=None, schema_id=None):
    result = {
        "formId": None,
        "versionId": None,
        "version": 0,
        "name": "",
        "description": "",
        "fields": [],
        "origin": "snapshot",
    }
    if form_version_id:
        version = BookingFormVersion.objects.get(id=form_version_id)
        return {
            **result,
            "formId": str(version.form_id),
            "versionId": str(version.id),
            "version": version.version,
            "name": version.name,
            "description": version.description,
            "fields": version.fields,
        }
    if schema_id:
        version = ObjectSchemaVersion.objects.get(id=schema_id)
        return {
            **result,
            "versionId": str(version.id),
            "version": version.version,
            "fields": version.ui_schema,
        }
    return result
