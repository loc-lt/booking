"""Reusable forms, assignments, optimistic publishing and immutable booking answers."""

from uuid import uuid4

from kernel.tenant_context import tenant_scope
from tests.conftest import book, create_resource, create_type, local

QUESTION = {"key": "purpose", "label": "Purpose", "type": "text", "required": True}


def form(world, fields=None, publish=True):
    client = world.client()
    response = client.post(
        "/api/v1/booking-forms",
        {"name": "Visitor information", "fields": [QUESTION] if fields is None else fields},
        format="json",
    )
    assert response.status_code == 201, response.json()
    result = response.json()
    if publish:
        response = client.post(
            f"/api/v1/booking-forms/{result['id']}/publish",
            {"baseVersion": result["version"]},
            format="json",
        )
        assert response.status_code == 200, response.json()
        result = response.json()
    return result


def assign_type(world, kind, form_id):
    response = world.client().patch(
        f"/api/v1/resource-types/{kind['id']}",
        {
            "bookingFormId": form_id,
            "baseVersion": kind["version"],
            "baseUpdatedAt": kind["updatedAt"],
        },
        format="json",
    )
    assert response.status_code == 200, response.json()
    return response.json()


def resolved(world, room):
    response = world.client().get(f"/api/v1/resources/{room['id']}/booking-form")
    assert response.status_code == 200, response.json()
    return response.json()


def test_draft_publish_revision_and_assignment(world):
    draft = form(world, publish=False)
    kind = create_type(world)
    room = create_resource(world, kind["id"])
    assert draft["publishedVersion"] is None
    assert (
        world.client()
        .patch(
            f"/api/v1/resources/{room['id']}",
            {"bookingFormMode": "form", "bookingFormId": draft["id"]},
            format="json",
        )
        .status_code
        == 422
    )
    pub = world.client().post(
        f"/api/v1/booking-forms/{draft['id']}/publish",
        {"baseVersion": draft["version"]},
        format="json",
    )
    assert pub.status_code == 200, pub.json()
    assert (
        world.client()
        .post(
            f"/api/v1/booking-forms/{draft['id']}/publish",
            {"baseVersion": draft["version"]},
            format="json",
        )
        .status_code
        == 409
    )
    assign_type(world, kind, draft["id"])
    assert resolved(world, room)["origin"] == "type"
    assert resolved(world, room)["formId"] == draft["id"]
    assert world.client().delete(f"/api/v1/booking-forms/{draft['id']}").status_code == 422


def test_override_none_and_bulk_assignment(world):
    first, second = form(world), form(world, fields=[])
    kind = assign_type(world, create_type(world), first["id"])
    rooms = [create_resource(world, kind["id"], label=str(i)) for i in range(3)]
    client = world.client()
    for mode, form_id, origin in [
        ("form", second["id"], "resource"),
        ("none", None, "none"),
        ("inherit", None, "type"),
    ]:
        response = client.post(
            "/api/v1/resources/bulk-action",
            {
                "action": "assign_form",
                "resourceIds": [r["id"] for r in rooms],
                "bookingFormMode": mode,
                "bookingFormId": form_id,
            },
            format="json",
        )
        assert response.status_code == 200, response.json()
        assert all(r["outcome"] == "updated" for r in response.json()["results"]), response.json()
        assert all(resolved(world, r)["origin"] == origin for r in rooms)
    response = client.post(
        "/api/v1/resources/bulk-action",
        {"action": "assign_form", "resourceIds": [rooms[0]["id"]], "bookingFormMode": "form"},
        format="json",
    )
    assert response.json()["results"][0]["outcome"] == "failed"


def test_booking_validation_stale_form_and_history(world, day):
    original = form(world)
    kind = assign_type(world, create_type(world), original["id"])
    room = create_resource(world, kind["id"])
    before = resolved(world, room)
    assert book(world, room["id"], local(day, 9), local(day, 10)).status_code == 422
    response = book(
        world,
        room["id"],
        local(day, 9),
        local(day, 10),
        customFieldValues={"purpose": "Team meeting"},
        expectedFormVersionId=before["versionId"],
    )
    assert response.status_code == 201, response.json()
    booking = response.json()
    assert booking["formSnapshot"]["fields"][0]["label"] == "Purpose"
    client = world.client()
    changed = client.patch(
        f"/api/v1/booking-forms/{original['id']}",
        {
            "name": "Changed",
            "fields": [{**QUESTION, "label": "New purpose", "required": False}],
            "baseVersion": original["version"],
        },
        format="json",
    )
    assert changed.status_code == 200, changed.json()
    assert resolved(world, room)["fields"][0]["label"] == "Purpose"
    pub = client.post(
        f"/api/v1/booking-forms/{original['id']}/publish",
        {"baseVersion": changed.json()["version"]},
        format="json",
    )
    assert pub.status_code == 200, pub.json()
    assert resolved(world, room)["fields"][0]["label"] == "New purpose"
    assert (
        book(
            world,
            room["id"],
            local(day, 11),
            local(day, 12),
            customFieldValues={"purpose": "Test"},
            expectedFormVersionId=before["versionId"],
        ).status_code
        == 409
    )
    assert (
        client.get(f"/api/v1/bookings/{booking['id']}").json()["formSnapshot"]
        == booking["formSnapshot"]
    )
    assert (
        client.patch(
            f"/api/v1/booking-forms/{original['id']}",
            {
                "name": "Bad",
                "fields": [{**QUESTION, "type": "number"}],
                "baseVersion": pub.json()["version"],
            },
            format="json",
        ).status_code
        == 422
    )


def test_form_tenant_isolation_and_permissions(world, world_b):
    foreign = form(world_b)
    client = world.client()
    assert client.get(f"/api/v1/booking-forms/{foreign['id']}").status_code == 404
    room = create_resource(world, create_type(world)["id"])
    assert (
        client.patch(
            f"/api/v1/resources/{room['id']}",
            {"bookingFormMode": "form", "bookingFormId": foreign["id"]},
            format="json",
        ).status_code
        == 404
    )
    assert (
        world.client("member")
        .post("/api/v1/booking-forms", {"name": "No", "fields": []}, format="json")
        .status_code
        == 403
    )
    own = form(world)
    assert client.delete(f"/api/v1/booking-forms/{own['id']}").status_code == 204
    assert client.get(f"/api/v1/booking-forms/{own['id']}").status_code == 404


def test_questions_validate_definitions_and_reference_targets(world):
    client = world.client()
    for fields in [
        [QUESTION, QUESTION],
        [{**QUESTION, "scope": "resource"}],
        [{**QUESTION, "type": "reference", "validation": {"targetResourceTypeId": str(uuid4())}}],
    ]:
        response = client.post(
            "/api/v1/booking-forms", {"name": "Bad", "fields": fields}, format="json"
        )
        assert response.status_code == 422, response.json()


def test_migration_preserves_fields_answers_and_is_idempotent(world, day):
    from importlib import import_module

    from django.apps import apps
    from django.db import connection

    from modules.config.models import BookingForm, FieldDefinition
    from modules.resources.models import ResourceType

    kind = create_type(world, fields=[{**QUESTION, "scope": "booking"}])
    room = create_resource(world, kind["id"])
    booked = book(
        world, room["id"], local(day, 9), local(day, 10), customFieldValues={"purpose": "Legacy"}
    )
    assert booked.status_code == 201, booked.json()
    migrate = import_module(
        "modules.config.migrations.0006_booking_forms_rules_and_migration"
    ).migrate_booking_questions
    with connection.schema_editor() as editor:
        migrate(apps, editor)
        migrate(apps, editor)
    with tenant_scope(world.tenant_id):
        assert BookingForm.objects.count() == 1
        assert ResourceType.objects.get(id=kind["id"]).booking_form_id
        assert (
            FieldDefinition.objects.filter(resource_type_id=kind["id"], status="PUBLISHED").count()
            == 0
        )
    snapshot = world.client().get(f"/api/v1/bookings/{booked.json()['id']}").json()
    assert snapshot["customFieldValues"] == {"purpose": "Legacy"}
    assert snapshot["formSnapshot"]["fields"][0]["key"] == "purpose"
    assert resolved(world, room)["origin"] == "type"


def test_unassign_migrated_form_does_not_restore_old_questions(world):
    from importlib import import_module

    from django.apps import apps
    from django.db import connection

    kind = create_type(world, fields=[{**QUESTION, "scope": "booking"}])
    room = create_resource(world, kind["id"])
    migration = import_module("modules.config.migrations.0006_booking_forms_rules_and_migration")
    with connection.schema_editor() as editor:
        migration.migrate_booking_questions(apps, editor)
    updated = world.client().get(f"/api/v1/resource-types/{kind['id']}").json()
    assign_type(world, updated, None)
    assert resolved(world, room)["fields"] == []
    assert resolved(world, room)["versionId"] is None


def test_published_question_removal_does_not_allow_key_reuse(world):
    original = form(world)
    client = world.client()
    edited = client.patch(
        f"/api/v1/booking-forms/{original['id']}",
        {"name": "Empty", "fields": [], "baseVersion": original["version"]},
        format="json",
    ).json()
    published = client.post(
        f"/api/v1/booking-forms/{original['id']}/publish",
        {"baseVersion": edited["version"]},
        format="json",
    ).json()
    response = client.patch(
        f"/api/v1/booking-forms/{original['id']}",
        {"name": "Reuse", "fields": [QUESTION], "baseVersion": published["version"]},
        format="json",
    )
    assert response.status_code == 422, response.json()


def test_preview_checks_the_same_form_version_and_required_answers(world, day):
    assigned = form(world)
    kind = assign_type(world, create_type(world), assigned["id"])
    room = create_resource(world, kind["id"])
    data = {
        "resourceId": room["id"],
        "start": local(day, 9).isoformat(),
        "end": local(day, 10).isoformat(),
        "expectedFormVersionId": str(uuid4()),
    }
    client = world.client()
    assert client.post("/api/v1/bookings/preview", data, format="json").status_code == 409
    data["expectedFormVersionId"] = resolved(world, room)["versionId"]
    assert client.post("/api/v1/bookings/preview", data, format="json").status_code == 422
    data["customFieldValues"] = {"purpose": "Preview"}
    response = client.post("/api/v1/bookings/preview", data, format="json")
    assert response.status_code == 200, response.json()


def test_sample_forms_apply_through_the_public_api(world):
    import json
    from pathlib import Path

    samples = json.loads(
        (Path(__file__).resolve().parents[3] / "seeds" / "booking-forms.json").read_text()
    )
    client = world.client()
    for sample in samples:
        response = client.post(
            "/api/v1/booking-forms",
            {key: value for key, value in sample.items() if key != "publish"},
            format="json",
        )
        assert response.status_code == 201, response.json()
        form = response.json()
        assert len(form["fields"]) == len(sample["fields"])
        if sample["publish"]:
            response = client.post(
                f"/api/v1/booking-forms/{form['id']}/publish",
                {"baseVersion": form["version"]},
                format="json",
            )
            assert response.status_code == 200, response.json()
            assert response.json()["publishedVersion"] == 1
        else:
            assert form["publishedVersion"] is None
