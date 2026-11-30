"""Deletion hides archived records while preserving history and enforcing dependencies."""

from uuid import uuid4

import pytest
from django.utils import timezone

from kernel.models import TransitionLog
from kernel.tenant_context import tenant_scope
from modules.booking.models import Booking
from modules.resources.models import Resource, ResourceType
from tests.conftest import book, create_resource, create_type, local
from tests.test_booking_extras import extra, offer


def test_delete_resource_and_empty_type_preserves_history(world, day):
    kind = create_type(world)
    room = create_resource(world, kind["id"])
    booking = book(world, room["id"], local(day, 9), local(day, 10)).json()
    owner = world.client()
    assert owner.post(f"/api/v1/bookings/{booking['id']}/cancel").status_code == 200
    url = f"/api/v1/resources/{room['id']}"
    assert owner.delete(url).status_code == 204
    assert owner.get(url).status_code == 404
    assert owner.delete(url).status_code == 404
    assert owner.patch(url, {"label": "Again"}, format="json").status_code == 404
    assert owner.post(f"{url}/activate").status_code == 404
    assert book(world, room["id"], local(day, 11), local(day, 12)).status_code == 404
    assert room["id"] not in [r["id"] for r in owner.get("/api/v1/resources").json()["data"]]
    assert owner.delete(f"/api/v1/resource-types/{kind['id']}").status_code == 204
    assert owner.get(f"/api/v1/resource-types/{kind['id']}").status_code == 404
    assert kind["id"] not in [r["id"] for r in owner.get("/api/v1/resource-types").json()["data"]]
    history = owner.get(f"/api/v1/bookings/{booking['id']}")
    assert history.status_code == 200
    assert history.json()["status"] == "cancelled"
    assert history.json()["resourceId"] == room["id"]
    with tenant_scope(world.tenant_id):
        assert Resource.objects.get(id=room["id"]).status == "ARCHIVED"
        assert ResourceType.objects.get(id=kind["id"]).status == "ARCHIVED"
        assert (
            TransitionLog.objects.filter(
                action="DELETE", record_id__in=[room["id"], kind["id"]]
            ).count()
            == 2
        )


@pytest.mark.parametrize("running", [False, True])
def test_bookings_block_deletion_including_overdue_checkins(world, day, running):
    room = create_resource(world, create_type(world)["id"])
    booking = book(world, room["id"], local(day, 9), local(day, 10)).json()
    if running:
        with tenant_scope(world.tenant_id):
            Booking.objects.filter(id=booking["id"]).update(
                status="checked_in",
                start_at=timezone.now() - timezone.timedelta(hours=2),
                end_at=timezone.now() - timezone.timedelta(hours=1),
            )
    response = world.client().delete(f"/api/v1/resources/{room['id']}")
    assert response.status_code == 409, response.json()
    assert response.json()["code"] == "INVALID_TRANSITION"
    assert "bookings" in response.json()["detail"]


def test_type_deletion_checks_all_sites_and_inactive_resources(world):
    kind = create_type(world)
    room = create_resource(world, kind["id"], site_id=world.other_site_id)
    world.client().post(f"/api/v1/resources/{room['id']}/deactivate")
    response = world.client().delete(f"/api/v1/resource-types/{kind['id']}")
    assert response.status_code == 409, response.json()
    assert world.client().delete(f"/api/v1/resources/{room['id']}").status_code == 204
    assert world.client().delete(f"/api/v1/resource-types/{kind['id']}").status_code == 204
    assert (
        world.client()
        .post(
            "/api/v1/resources",
            {"resourceTypeId": kind["id"], "siteId": str(world.site_id), "label": "New"},
            format="json",
        )
        .status_code
        == 404
    )
    assert (
        world.client()
        .patch(
            f"/api/v1/resource-types/{kind['id']}",
            {"baseVersion": kind["version"], "label": "Again"},
            format="json",
        )
        .status_code
        == 404
    )


def test_deletion_enforces_permissions_and_tenant_isolation(world, world_b):
    kind = create_type(world)
    room = create_resource(world, kind["id"])
    for url in [f"/api/v1/resources/{room['id']}", f"/api/v1/resource-types/{kind['id']}"]:
        assert world.client("member").delete(url).status_code == 403
        assert world_b.client().delete(url).status_code == 404
    assert world.client().delete(f"/api/v1/resources/{uuid4()}").status_code == 404


@pytest.mark.parametrize("active", [True, False])
def test_equipment_service_links_block_deletion(world, active):
    room = create_resource(world, create_type(world)["id"])
    extra(world, kind="resource", resourceId=room["id"], maxQuantity=1, active=active)
    response = world.client().delete(f"/api/v1/resources/{room['id']}")
    assert response.status_code == 409, response.json()
    assert "equipment services" in response.json()["detail"]


def test_equipment_allocation_still_blocks_after_service_is_reassigned(world, day):
    kind = create_type(world)
    room = create_resource(world, kind["id"], label="Room")
    projector = create_resource(world, kind["id"], label="Projector")
    equipment = extra(world, kind="resource", resourceId=projector["id"], maxQuantity=1)
    offer(world, room, equipment)
    assert (
        book(
            world,
            room["id"],
            local(day, 9),
            local(day, 10),
            extras=[{"extraId": equipment["id"], "quantity": 1}],
        ).status_code
        == 201
    )
    replacement = create_resource(world, kind["id"], label="Replacement")
    assert (
        world.client()
        .patch(
            f"/api/v1/extras/{equipment['id']}",
            {
                "siteId": str(world.site_id),
                "name": "Equipment",
                "kind": "resource",
                "resourceId": replacement["id"],
                "unitPriceMinor": 0,
                "maxQuantity": 1,
                "active": True,
            },
            format="json",
        )
        .status_code
        == 200
    )
    assert world.client().delete(f"/api/v1/resources/{projector['id']}").status_code == 409


def test_descriptive_references_are_retained_but_deleted_resources_cannot_be_selected(world):
    target_type = create_type(world, key="equipment")
    equipment = create_resource(world, target_type["id"])
    kind = create_type(
        world,
        fields=[
            {
                "key": "amenities",
                "label": "Amenities",
                "type": "multi_reference",
                "validation": {"targetResourceTypeIds": [target_type["id"]]},
            }
        ],
    )
    room = create_resource(world, kind["id"], amenities=[equipment["id"]])
    assert world.client().delete(f"/api/v1/resources/{equipment['id']}").status_code == 204
    assert world.client().get(f"/api/v1/resources/{room['id']}").json()["customFieldValues"][
        "amenities"
    ] == [equipment["id"]]
    assert (
        world.client()
        .patch(
            f"/api/v1/resources/{room['id']}",
            {"customFieldValues": {"amenities": [equipment["id"]]}},
            format="json",
        )
        .status_code
        == 422
    )


@pytest.mark.django_db(transaction=True)
def test_deletion_serializes_with_booking_creation(world, day):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Barrier

    from django.db import close_old_connections

    room = create_resource(world, create_type(world)["id"])
    barrier = Barrier(2)

    def request(delete):
        close_old_connections()
        try:
            barrier.wait(timeout=10)
            if delete:
                return world.client().delete(f"/api/v1/resources/{room['id']}").status_code
            return book(world, room["id"], local(day, 9), local(day, 10)).status_code
        finally:
            close_old_connections()

    with ThreadPoolExecutor(max_workers=2) as pool:
        deleting = pool.submit(request, True)
        booking = pool.submit(request, False)
        assert (deleting.result(timeout=20), booking.result(timeout=20)) in [(204, 404), (409, 201)]
