"""Multiple descriptive resource references, with tenant/type/cardinality validation."""

from uuid import UUID, uuid4

import pytest

from kernel.tenant_context import tenant_scope
from modules.booking.models import BookingAllocation
from tests.conftest import FLOW_INSTANT, book, create_resource, create_type, local


@pytest.fixture
def amenities(world):
    projector_type = create_type(world, key="projector")
    tv_type = create_type(world, key="tv")
    projector = create_resource(world, projector_type["id"], label="Projector 01")
    tv = create_resource(world, tv_type["id"], label="TV 02")
    field = {
        "key": "amenities",
        "label": "Amenities",
        "type": "multi_reference",
        "required": True,
        "validation": {
            "targetResourceTypeIds": [projector_type["id"], tv_type["id"]],
            "minItems": 1,
            "maxItems": 2,
        },
    }
    kind = create_type(world, fields=[field])
    return kind, field, projector, tv


def create_room(world, kind, value):
    return world.client().post(
        "/api/v1/resources",
        {
            "resourceTypeId": kind["id"],
            "siteId": str(world.site_id),
            "label": "Room",
            "customFieldValues": {"amenities": value},
        },
        format="json",
    )


def test_create_read_and_edit_multiple_amenities(world, amenities):
    kind, field, projector, tv = amenities
    assert (
        kind["fields"][0]["validation"]["targetResourceTypeIds"]
        == field["validation"]["targetResourceTypeIds"]
    )
    response = create_room(world, kind, [projector["id"], tv["id"]])
    assert response.status_code == 201, response.json()
    room = response.json()
    assert room["customFieldValues"]["amenities"] == [projector["id"], tv["id"]]
    updated = world.client().patch(
        f"/api/v1/resources/{room['id']}",
        {"customFieldValues": {"amenities": [tv["id"]]}, "baseUpdatedAt": room["updatedAt"]},
        format="json",
    )
    assert updated.status_code == 200, updated.json()
    assert updated.json()["customFieldValues"]["amenities"] == [tv["id"]]
    assert world.client().get(f"/api/v1/resources/{room['id']}").json()["customFieldValues"][
        "amenities"
    ] == [tv["id"]]


@pytest.mark.parametrize(
    "invalid",
    [
        "scalar",
        "empty",
        "duplicate",
        "wrong_type",
        "missing",
        "malformed",
        "too_many",
        "case_duplicate",
    ],
)
def test_invalid_multi_references_are_rejected(world, amenities, invalid):
    kind, _, projector, tv = amenities
    value = [projector["id"], tv["id"]]
    if invalid == "scalar":
        value = projector["id"]
    elif invalid == "empty":
        value = []
    elif invalid == "duplicate":
        value = [projector["id"], projector["id"]]
    elif invalid == "wrong_type":
        value = [create_resource(world, create_type(world, key="desk")["id"])["id"]]
    elif invalid == "missing":
        value = [str(uuid4())]
    elif invalid == "malformed":
        value = ["not-an-id"]
    elif invalid == "too_many":
        value.append(
            create_resource(world, projector["resourceTypeId"], label="Projector 02")["id"]
        )
    elif invalid == "case_duplicate":
        value = [projector["id"], projector["id"].upper()]
    result = create_room(world, kind, value)
    assert result.status_code == 422, result.json()
    assert result.json()["errors"][0]["field"].startswith("customFieldValues.amenities")


def test_cross_tenant_resources_and_target_types_are_rejected(world, world_b, amenities):
    kind, field, _, _ = amenities
    foreign_type = create_type(world_b, key="foreign")
    foreign_resource = create_resource(world_b, foreign_type["id"])
    assert create_room(world, kind, [foreign_resource["id"]]).status_code == 422
    response = world.client().post(
        "/api/v1/resource-types",
        {
            "key": "foreign_target",
            "label": "Foreign",
            "flowConfig": FLOW_INSTANT,
            "fields": [{**field, "validation": {"targetResourceTypeIds": [foreign_type["id"]]}}],
        },
        format="json",
    )
    assert response.status_code == 422, response.json()


@pytest.mark.parametrize("targets", ["missing", "empty", "duplicate"])
def test_target_type_list_is_required_and_distinct(world, targets):
    target = create_type(world, key="projector")
    validation = (
        {}
        if targets == "missing"
        else {"targetResourceTypeIds": [] if targets == "empty" else [target["id"], target["id"]]}
    )
    response = world.client().post(
        "/api/v1/resource-types",
        {
            "key": "room",
            "label": "Room",
            "flowConfig": FLOW_INSTANT,
            "fields": [
                {
                    "key": "amenities",
                    "label": "Amenities",
                    "type": "multi_reference",
                    "validation": validation,
                }
            ],
        },
        format="json",
    )
    assert response.status_code == 422, response.json()


def test_optional_empty_and_required_nonempty_values(world):
    target = create_type(world, key="projector")
    field = {
        "key": "amenities",
        "label": "Amenities",
        "type": "multi_reference",
        "validation": {"targetResourceTypeIds": [target["id"]], "minItems": 0},
    }
    optional = create_type(world, key="optional", fields=[field])
    assert create_room(world, optional, []).status_code == 201
    create_resource(world, optional["id"])
    required = create_type(world, key="required", fields=[{**field, "required": True}])
    assert create_room(world, required, []).status_code == 422
    missing = world.client().post(
        "/api/v1/resources",
        {
            "resourceTypeId": required["id"],
            "siteId": str(world.site_id),
            "label": "Missing",
            "customFieldValues": {},
        },
        format="json",
    )
    assert missing.status_code == 422


@pytest.mark.parametrize(
    "limits", [{"minItems": 3, "maxItems": 2}, {"maxItems": 101}, {"maxItems": 0}]
)
def test_invalid_selection_limits_are_rejected(world, limits):
    target = create_type(world, key="projector")
    response = world.client().post(
        "/api/v1/resource-types",
        {
            "key": "room",
            "label": "Room",
            "flowConfig": FLOW_INSTANT,
            "fields": [
                {
                    "key": "amenities",
                    "label": "Amenities",
                    "type": "multi_reference",
                    "required": True,
                    "validation": {"targetResourceTypeIds": [target["id"]], **limits},
                }
            ],
        },
        format="json",
    )
    assert response.status_code == 422, response.json()


def test_labels_can_change_but_saved_reference_targets_cannot(world, amenities):
    kind, field, projector, tv = amenities
    room = create_room(world, kind, [projector["id"], tv["id"]]).json()
    body = {
        "baseVersion": kind["version"],
        "baseUpdatedAt": kind["updatedAt"],
        "fields": [
            {
                **field,
                "label": "Included equipment",
                "validation": {
                    **field["validation"],
                    "targetResourceTypeIds": list(
                        reversed(field["validation"]["targetResourceTypeIds"])
                    ),
                },
            }
        ],
    }
    response = world.client().patch(f"/api/v1/resource-types/{kind['id']}", body, format="json")
    assert response.status_code == 200, response.json()
    updated = response.json()
    body.update(baseVersion=updated["version"], baseUpdatedAt=updated["updatedAt"])
    body["fields"][0]["validation"]["targetResourceTypeIds"] = [projector["resourceTypeId"]]
    assert (
        world.client()
        .patch(f"/api/v1/resource-types/{kind['id']}", body, format="json")
        .status_code
        == 422
    )
    assert world.client().get(f"/api/v1/resources/{room['id']}").json()["customFieldValues"][
        "amenities"
    ] == [projector["id"], tv["id"]]


def test_resource_amenities_do_not_reserve_equipment(world, amenities, day):
    kind, _, projector, tv = amenities
    room = create_room(world, kind, [projector["id"], tv["id"]]).json()
    assert book(world, projector["id"], local(day, 9), local(day, 10)).status_code == 201
    booking = book(world, room["id"], local(day, 9), local(day, 10))
    assert booking.status_code == 201, booking.json()
    with tenant_scope(world.tenant_id):
        assert list(
            BookingAllocation.objects.filter(booking_id=booking.json()["id"]).values_list(
                "resource_id", flat=True
            )
        ) == [UUID(room["id"])]


def test_booking_scoped_references_validate_targets_without_reserving_them(world, amenities, day):
    _, field, projector, tv = amenities
    kind = create_type(world, key="booking_refs", fields=[{**field, "scope": "booking"}])
    room = create_resource(world, kind["id"])
    response = book(
        world,
        room["id"],
        local(day, 9),
        local(day, 10),
        customFieldValues={"amenities": [projector["id"], tv["id"]]},
    )
    assert response.status_code == 201, response.json()
    assert response.json()["customFieldValues"]["amenities"] == [projector["id"], tv["id"]]
    invalid = book(
        world,
        room["id"],
        local(day, 10),
        local(day, 11),
        customFieldValues={"amenities": [room["id"]]},
    )
    assert invalid.status_code == 422, invalid.json()
