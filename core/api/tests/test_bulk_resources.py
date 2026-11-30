"""Bulk actions isolate failures, enforce per-site access and keep single-item rules."""

from uuid import uuid4

import pytest

from kernel.tenant_context import tenant_scope
from modules.resources.models import Resource
from tests.conftest import book, create_resource, create_type, local
from tests.test_booking_extras import extra


def bulk(world, action, ids, role="owner"):
    return world.client(role).post(
        "/api/v1/resources/bulk-action", {"action": action, "resourceIds": ids}, format="json"
    )


def test_status_bulk_actions_are_idempotent_and_keep_bookings(world, day):
    kind = create_type(world)
    first = create_resource(world, kind["id"], label="First")
    second = create_resource(world, kind["id"], label="Second")
    booked = book(world, first["id"], local(day, 9), local(day, 10)).json()
    ids = [second["id"], first["id"]]
    response = bulk(world, "deactivate", ids)
    assert response.status_code == 200, response.json()
    assert response.json()["results"] == [
        {"resourceId": item, "outcome": "updated"} for item in ids
    ]
    assert [item["outcome"] for item in bulk(world, "deactivate", ids).json()["results"]] == [
        "unchanged",
        "unchanged",
    ]
    assert (
        world.client().get(f"/api/v1/bookings/{booked['id']}").json()["status"] == booked["status"]
    )
    assert book(world, first["id"], local(day, 11), local(day, 12)).status_code == 422
    assert all(
        row["outcome"] == "updated" for row in bulk(world, "activate", ids).json()["results"]
    )
    assert book(world, first["id"], local(day, 11), local(day, 12)).status_code == 201


def test_delete_reports_each_dependency_and_keeps_successful_deletions(world, day):
    kind = create_type(world)
    free = create_resource(world, kind["id"], label="Free")
    booked = create_resource(world, kind["id"], label="Booked")
    equipment = create_resource(world, kind["id"], label="Equipment")
    book(world, booked["id"], local(day, 9), local(day, 10))
    extra(world, kind="resource", resourceId=equipment["id"], maxQuantity=1)
    missing = str(uuid4())
    ids = [booked["id"], free["id"], missing, equipment["id"]]
    response = bulk(world, "delete", ids)
    assert response.status_code == 200
    results = response.json()["results"]
    assert [row["resourceId"] for row in results] == ids
    assert [row["outcome"] for row in results] == ["failed", "updated", "failed", "failed"]
    assert [row.get("code") for row in results] == [
        "INVALID_TRANSITION",
        None,
        "NOT_FOUND",
        "INVALID_TRANSITION",
    ]
    assert "bookings" in results[0]["message"]
    assert "equipment" in results[3]["message"]
    assert world.client().get(f"/api/v1/resources/{free['id']}").status_code == 404
    assert world.client().delete(f"/api/v1/resource-types/{kind['id']}").status_code == 409


def test_bulk_permissions_are_checked_per_site_and_tenant(world, world_b):
    from django.conf import settings

    from modules.users import service as users

    kind = create_type(world)
    local_room = create_resource(world, kind["id"])
    other_site = create_resource(world, kind["id"], site_id=world.other_site_id)
    foreign = create_resource(world_b, create_type(world_b)["id"])
    with tenant_scope(world.tenant_id):
        users.create_role(
            tenant_id=world.tenant_id,
            code="bulk_editor",
            name="Editor",
            permissions=["resource.manage"],
        )
        user = users.get_or_create_user(
            issuer=settings.JWT["ISSUER"], subject=world.sub("editor"), email=None
        )
        users.add_member(
            tenant_id=world.tenant_id,
            user_id=user.id,
            role_code="bulk_editor",
            location_id=world.site_id,
        )
    response = bulk(
        world, "deactivate", [local_room["id"], other_site["id"], foreign["id"]], role="editor"
    )
    assert response.status_code == 200
    assert [row.get("code") for row in response.json()["results"]] == [
        None,
        "FORBIDDEN",
        "NOT_FOUND",
    ]
    assert bulk(world, "delete", [local_room["id"]], role="member").status_code == 403
    assert world.client().get(f"/api/v1/resources/{other_site['id']}").json()["status"] == "active"


@pytest.mark.parametrize(
    "action,ids",
    [
        ("delete", []),
        ("unknown", [str(uuid4())]),
        ("delete", ["bad"]),
        ("delete", [str(uuid4())] * 2),
        ("delete", [str(uuid4()) for _ in range(101)]),
    ],
)
def test_invalid_bulk_requests_are_rejected(world, action, ids):
    assert bulk(world, action, ids).status_code == 422


def test_full_batch_deletes_one_hundred_resources_and_unlocks_type_deletion(world):
    kind = create_type(world)
    with tenant_scope(world.tenant_id):
        rows = Resource.objects.bulk_create(
            [
                Resource(
                    tenant_id=world.tenant_id,
                    location_id=world.site_id,
                    resource_type_id=kind["id"],
                    code=f"bulk-{index}",
                    name=f"Bulk {index}",
                )
                for index in range(100)
            ]
        )
    response = bulk(world, "delete", [str(row.id) for row in rows])
    assert response.status_code == 200, response.json()
    assert len(response.json()["results"]) == 100
    assert all(row["outcome"] == "updated" for row in response.json()["results"])
    assert world.client().delete(f"/api/v1/resource-types/{kind['id']}").status_code == 204
