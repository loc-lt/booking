"""Resource/type editing, field schema preservation and site relocation."""

from copy import deepcopy

import pytest

from kernel.tenant_context import tenant_scope
from modules.config.models import ObjectSchemaVersion
from tests.conftest import book, create_resource, create_type, local
from tests.test_booking_extras import extra, offer
from tests.test_service_defaults import defaults


def patch_resource(world, row, **changes):
    return world.client().patch(f"/api/v1/resources/{row['id']}", changes, format="json")


def patch_type(world, row, **changes):
    return world.client().patch(
        f"/api/v1/resource-types/{row['id']}",
        {"baseVersion": row["version"], "baseUpdatedAt": row["updatedAt"], **changes},
        format="json",
    )


def test_edit_resource_details_and_typed_values(world):
    fields = [
        {
            "key": "floor",
            "label": "Floor",
            "type": "integer",
            "required": True,
            "validation": {"min": 1},
        },
        {"key": "wifi", "label": "WiFi", "type": "boolean"},
        {
            "key": "features",
            "label": "Features",
            "type": "multi_select",
            "options": [{"value": "a", "label": "A"}, {"value": "b", "label": "B"}],
        },
    ]
    kind = create_type(world, fields=fields)
    room = create_resource(world, kind["id"], floor=1, wifi=False, features=["a"])
    response = patch_resource(
        world,
        room,
        label="Renamed",
        capacity=8,
        customFieldValues={"floor": 2, "wifi": True, "features": ["a", "b"]},
        baseUpdatedAt=room["updatedAt"],
    )
    assert response.status_code == 200, response.json()
    saved = response.json()
    assert saved["label"] == "Renamed"
    assert saved["capacity"] == 8
    assert saved["customFieldValues"] == {"floor": 2, "wifi": True, "features": ["a", "b"]}
    assert (
        patch_resource(world, room, label="Stale", baseUpdatedAt=room["updatedAt"]).status_code
        == 409
    )
    assert patch_resource(world, room, customFieldValues={"floor": 0}).status_code == 422
    assert patch_resource(world, room, capacity=0).status_code == 422


def test_type_rename_and_definition_edit_preserve_keys_and_old_schemas(world):
    kind = create_type(
        world, fields=[{"key": "floor", "label": "Floor", "type": "integer", "required": True}]
    )
    room = create_resource(world, kind["id"], floor=1)
    with tenant_scope(world.tenant_id):
        schema = ObjectSchemaVersion.objects.get(
            resource_type_id=kind["id"], object_code="resource", version=1
        )
        old_schema = deepcopy(schema.json_schema)
    response = patch_type(
        world,
        kind,
        label="Offices",
        fields=[
            {
                "key": "floor",
                "label": "Level",
                "help": "Building level",
                "type": "integer",
                "required": False,
                "validation": {"min": 2},
            }
        ],
    )
    assert response.status_code == 200, response.json()
    updated = response.json()
    assert updated["label"] == "Offices"
    assert updated["key"] == kind["key"]
    assert updated["flowConfig"] == kind["flowConfig"]
    assert updated["fields"][0]["key"] == "floor"
    assert updated["fields"][0]["label"] == "Level"
    assert patch_type(world, kind, label="Stale").status_code == 409
    with tenant_scope(world.tenant_id):
        schema.refresh_from_db()
        assert schema.json_schema == old_schema
        assert (
            ObjectSchemaVersion.objects.filter(
                resource_type_id=kind["id"], object_code="resource"
            ).count()
            == 2
        )
    assert world.client().get(f"/api/v1/resources/{room['id']}").json()["customFieldValues"] == {
        "floor": 1
    }
    assert patch_resource(world, room, customFieldValues={"floor": 1}).status_code == 422
    assert patch_resource(world, room, customFieldValues={"floor": 3}).status_code == 200


@pytest.mark.parametrize("change", [{"type": "text"}, {"scope": "booking"}])
def test_saved_field_storage_shape_cannot_change(world, change):
    field = {"key": "floor", "label": "Floor", "type": "integer"}
    kind = create_type(world, fields=[field])
    response = patch_type(world, kind, label="Should roll back", fields=[{**field, **change}])
    assert response.status_code == 422
    assert (
        world.client().get(f"/api/v1/resource-types/{kind['id']}").json()["label"] == kind["label"]
    )


def test_archiving_preserves_values_and_prevents_key_reuse(world):
    field = {"key": "floor", "label": "Floor", "type": "integer"}
    kind = create_type(world, fields=[field])
    room = create_resource(world, kind["id"], floor=3)
    response = patch_type(world, kind, fields=[{"key": "notes", "label": "Notes", "type": "text"}])
    assert response.status_code == 200, response.json()
    assert patch_type(world, response.json(), fields=[field]).status_code == 422
    response = patch_resource(world, room, customFieldValues={"notes": "Quiet"})
    assert response.status_code == 200, response.json()
    assert response.json()["customFieldValues"] == {"floor": 3, "notes": "Quiet"}


def test_move_resource_resets_service_overrides_and_inherits_destination(world):
    kind = create_type(world)
    room = create_resource(world, kind["id"])
    source = extra(world)
    destination = extra(world, siteId=str(world.other_site_id))
    offer(world, room, source)
    assert (
        defaults(world, kind, [destination["id"]], site_id=world.other_site_id).status_code == 200
    )
    response = patch_resource(world, room, siteId=str(world.other_site_id))
    assert response.status_code == 200, response.json()
    moved = response.json()
    assert moved["siteId"] == str(world.other_site_id)
    assert moved["additionalExtraIds"] == moved["excludedExtraIds"] == []
    assert moved["extraIds"] == [destination["id"]]
    assert room["id"] not in [
        item["id"]
        for item in world.client()
        .get("/api/v1/resources", {"siteId": str(world.site_id)})
        .json()["data"]
    ]


def test_move_blocks_bookings_then_allows_after_cancellation(world, day):
    kind = create_type(world)
    room = create_resource(world, kind["id"])
    booking = book(world, room["id"], local(day, 9), local(day, 10)).json()
    assert patch_resource(world, room, siteId=str(world.other_site_id)).status_code == 422
    world.client().post(f"/api/v1/bookings/{booking['id']}/cancel", {}, format="json")
    assert patch_resource(world, room, siteId=str(world.other_site_id)).status_code == 200
    assert world.client().get(f"/api/v1/bookings/{booking['id']}").json()["siteId"] == str(
        world.site_id
    )


def test_move_rejects_equipment_links_and_foreign_or_closed_sites(world, world_b):
    kind = create_type(world)
    room = create_resource(world, kind["id"])
    assert patch_resource(world, room, siteId=str(world_b.site_id)).status_code == 404
    assert (
        world.client()
        .post(f"/api/v1/sites/{world.other_site_id}/close", {}, format="json")
        .status_code
        == 200
    )
    assert patch_resource(world, room, siteId=str(world.other_site_id)).status_code == 422
    world.client().post(f"/api/v1/sites/{world.other_site_id}/reopen", {}, format="json")
    extra(world, kind="resource", resourceId=room["id"], maxQuantity=1, active=False)
    assert patch_resource(world, room, siteId=str(world.other_site_id)).status_code == 422
    assert (
        world.client("member")
        .patch(f"/api/v1/resources/{room['id']}", {"label": "No"}, format="json")
        .status_code
        == 403
    )
    assert (
        world.client("staff")
        .patch(
            f"/api/v1/resources/{room['id']}", {"siteId": str(world.other_site_id)}, format="json"
        )
        .status_code
        == 403
    )


def test_reference_target_edit_rejected_and_values_validated(world):
    target = create_type(world, key="table")
    other = create_type(world, key="desk")
    table = create_resource(world, target["id"])
    desk = create_resource(world, other["id"])
    field = {
        "key": "table",
        "label": "Table",
        "type": "reference",
        "validation": {"targetResourceTypeId": target["id"]},
    }
    kind = create_type(world, fields=[field])
    room = create_resource(world, kind["id"], table=table["id"])
    assert patch_resource(world, room, customFieldValues={"table": desk["id"]}).status_code == 422
    assert (
        patch_type(
            world, kind, fields=[{**field, "validation": {"targetResourceTypeId": other["id"]}}]
        ).status_code
        == 422
    )


def test_select_options_and_booking_field_definitions_are_editable(world, day):
    field = {
        "key": "purpose",
        "label": "Purpose",
        "scope": "booking",
        "type": "select",
        "options": [{"label": "A", "value": "a"}],
    }
    kind = create_type(world, fields=[field])
    room = create_resource(world, kind["id"])
    booking = book(
        world, room["id"], local(day, 9), local(day, 10), customFieldValues={"purpose": "a"}
    )
    assert booking.status_code == 201, booking.json()
    response = patch_type(
        world,
        kind,
        fields=[
            {
                **field,
                "label": "Reason",
                "required": True,
                "options": [{"label": "B", "value": "b"}],
            }
        ],
    )
    assert response.status_code == 200, response.json()
    assert (
        book(
            world, room["id"], local(day, 10), local(day, 11), customFieldValues={"purpose": "a"}
        ).status_code
        == 422
    )
    assert (
        book(
            world, room["id"], local(day, 10), local(day, 11), customFieldValues={"purpose": "b"}
        ).status_code
        == 201
    )
    assert world.client().get(f"/api/v1/bookings/{booking.json()['id']}").json()[
        "customFieldValues"
    ] == {"purpose": "a"}


@pytest.mark.django_db(transaction=True)
def test_booking_and_relocation_serialize():
    import threading
    from datetime import datetime, timedelta
    from zoneinfo import ZoneInfo

    from django.db import connection

    from tests.conftest import TZ, build_world

    world = build_world("relocation-race")
    kind = create_type(world)
    room = create_resource(world, kind["id"])
    day = datetime.now(ZoneInfo(TZ)).date() + timedelta(days=7)
    barrier = threading.Barrier(2)
    results = {}

    def reserve():
        try:
            barrier.wait(timeout=10)
            results["booking"] = book(world, room["id"], local(day, 9), local(day, 10))
        finally:
            connection.close()

    def relocate():
        try:
            barrier.wait(timeout=10)
            results["move"] = patch_resource(world, room, siteId=str(world.other_site_id))
        finally:
            connection.close()

    threads = [threading.Thread(target=reserve), threading.Thread(target=relocate)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(timeout=20)
    assert results["booking"].status_code == 201, results["booking"].json()
    assert results["move"].status_code in (200, 422)
    expected = world.other_site_id if results["move"].status_code == 200 else world.site_id
    assert results["booking"].json()["siteId"] == str(expected)


def test_relocation_requires_management_permission_at_both_sites(world):
    from django.conf import settings

    from modules.users import service as users

    kind = create_type(world)
    room = create_resource(world, kind["id"])
    with tenant_scope(world.tenant_id):
        users.create_role(
            tenant_id=world.tenant_id,
            code="resource_editor",
            name="Resource editor",
            permissions=["resource.manage"],
        )
        user = users.get_or_create_user(
            issuer=settings.JWT["ISSUER"], subject=world.sub("mover"), email=None
        )
        users.add_member(
            tenant_id=world.tenant_id,
            user_id=user.id,
            role_code="resource_editor",
            location_id=world.site_id,
        )
    url = f"/api/v1/resources/{room['id']}"
    assert (
        world.client("mover").patch(url, {"label": "Edited locally"}, format="json").status_code
        == 200
    )
    assert (
        world.client("mover")
        .patch(url, {"siteId": str(world.other_site_id)}, format="json")
        .status_code
        == 403
    )
    with tenant_scope(world.tenant_id):
        users.add_member(
            tenant_id=world.tenant_id,
            user_id=user.id,
            role_code="resource_editor",
            location_id=world.other_site_id,
        )
    assert (
        world.client("mover")
        .patch(url, {"siteId": str(world.other_site_id)}, format="json")
        .status_code
        == 200
    )


def test_destination_code_collision_gets_a_new_unique_code(world):
    kind = create_type(world)
    room = create_resource(world, kind["id"], label="Room A")
    existing = create_resource(world, kind["id"], label="Room A", site_id=world.other_site_id)
    assert room["code"] == existing["code"]
    moved = patch_resource(world, room, siteId=str(world.other_site_id))
    assert moved.status_code == 200, moved.json()
    assert moved.json()["code"] != existing["code"]
