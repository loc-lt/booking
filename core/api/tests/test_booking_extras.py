"""Extras reserve equipment atomically and keep the agreed booking snapshot."""

import pytest

from kernel.tenant_context import tenant_scope
from modules.booking.models import Booking, BookingAllocation
from tests.conftest import book, create_resource, create_type, local


def extra(world, **overrides):
    body = {
        "siteId": str(world.site_id),
        "name": "Snacks",
        "kind": "item",
        "unitPriceMinor": 2500,
        "maxQuantity": 10,
        "active": True,
        **overrides,
    }
    response = world.client().post("/api/v1/extras", body, format="json")
    assert response.status_code == 201, response.json()
    return response.json()


def offer(world, resource, *extras):
    response = world.client().patch(
        f"/api/v1/resources/{resource['id']}",
        {"extraIds": [item["id"] for item in extras]},
        format="json",
    )
    assert response.status_code == 200, response.json()


@pytest.fixture
def bundle(world):
    resource_type = create_type(world)
    room = create_resource(world, resource_type["id"], label="Room")
    projector = create_resource(world, resource_type["id"], label="Projector")
    snacks = extra(world)
    equipment = extra(
        world, name="Projector hire", kind="resource", resourceId=projector["id"], maxQuantity=1
    )
    offer(world, room, snacks, equipment)
    return room, projector, snacks, equipment


def test_extras_snapshot_price_preview_and_cancel_release(world, bundle, day):
    room, projector, snacks, equipment = bundle
    selections = [
        {"extraId": snacks["id"], "quantity": 3},
        {"extraId": equipment["id"], "quantity": 1},
    ]
    preview = world.client("member").post(
        "/api/v1/bookings/preview",
        {
            "resourceId": room["id"],
            "start": local(day, 9).isoformat(),
            "end": local(day, 10).isoformat(),
            "extras": selections,
        },
        format="json",
    )
    assert preview.status_code == 200, preview.json()
    assert preview.json()["price"]["amountMinor"] == 10000
    with tenant_scope(world.tenant_id):
        assert not BookingAllocation.objects.exists()
    response = book(world, room["id"], local(day, 9), local(day, 10), extras=selections)
    assert response.status_code == 201, response.json()
    booking = response.json()
    assert booking["totalAmountMinor"] == 10000
    assert booking["extras"][0]["name"] == "Snacks"
    with tenant_scope(world.tenant_id):
        assert (
            BookingAllocation.objects.filter(booking_id=booking["id"], effect="LOCK").count() == 2
        )
    assert book(world, projector["id"], local(day, 9), local(day, 10)).status_code == 409
    update = world.client().patch(
        f"/api/v1/extras/{snacks['id']}",
        {**snacks, "name": "New snacks", "unitPriceMinor": 9999, "active": False},
        format="json",
    )
    assert update.status_code == 200, update.json()
    saved = world.client().get(f"/api/v1/bookings/{booking['id']}").json()
    assert saved["extras"] == booking["extras"]
    assert (
        world.client()
        .post(f"/api/v1/bookings/{booking['id']}/cancel", {}, format="json")
        .status_code
        == 200
    )
    assert book(world, projector["id"], local(day, 9), local(day, 10)).status_code == 201


def test_unavailable_equipment_rolls_back_entire_booking(world, bundle, day):
    room, projector, _, equipment = bundle
    assert book(world, projector["id"], local(day, 9), local(day, 10)).status_code == 201
    result = book(
        world,
        room["id"],
        local(day, 9),
        local(day, 10),
        extras=[{"extraId": equipment["id"], "quantity": 1}],
    )
    assert result.status_code == 409, result.json()
    with tenant_scope(world.tenant_id):
        assert Booking.objects.count() == 1
        assert BookingAllocation.objects.count() == 1
    assert book(world, room["id"], local(day, 9), local(day, 10)).status_code == 201


@pytest.mark.parametrize("case", ["quantity", "duplicate", "unoffered", "inactive"])
def test_invalid_extras_are_rejected(world, bundle, day, case):
    room, _, snacks, _ = bundle
    selections = [{"extraId": snacks["id"], "quantity": 1}]
    if case == "quantity":
        selections[0]["quantity"] = 11
    if case == "duplicate":
        selections *= 2
    if case == "unoffered":
        selections[0]["extraId"] = extra(world, name="Other")["id"]
    if case == "inactive":
        world.client().patch(
            f"/api/v1/extras/{snacks['id']}", {**snacks, "active": False}, format="json"
        )
    result = book(world, room["id"], local(day, 9), local(day, 10), extras=selections)
    assert result.status_code == 422, result.json()
    with tenant_scope(world.tenant_id):
        assert not Booking.objects.exists()


def test_catalog_permissions_and_tenant_isolation(world, world_b):
    row = extra(world)
    assert world_b.client().get("/api/v1/extras").json()["data"] == []
    assert (
        world_b.client().patch(f"/api/v1/extras/{row['id']}", row, format="json").status_code == 404
    )
    assert world.client("member").post("/api/v1/extras", row, format="json").status_code == 403
    resource_type = create_type(world_b)
    room = create_resource(world_b, resource_type["id"])
    result = world_b.client().patch(
        f"/api/v1/resources/{room['id']}", {"extraIds": [row["id"]]}, format="json"
    )
    assert result.status_code == 422


def test_reviewed_total_must_still_match(world, bundle, day):
    room, _, snacks, _ = bundle
    response = book(
        world,
        room["id"],
        local(day, 9),
        local(day, 10),
        extras=[{"extraId": snacks["id"], "quantity": 1}],
        expectedTotalMinor=1,
    )
    assert response.status_code == 422
    assert response.json()["errors"][0]["field"] == "expectedTotalMinor"
    with tenant_scope(world.tenant_id):
        assert not Booking.objects.exists()


@pytest.mark.django_db(transaction=True)
def test_two_rooms_cannot_race_for_the_same_equipment():
    import threading
    from datetime import datetime, timedelta
    from zoneinfo import ZoneInfo

    from django.db import connection

    from tests.conftest import TZ, build_world

    world = build_world("extras-race")
    rt = create_type(world)
    rooms = [create_resource(world, rt["id"], label=f"Room {n}") for n in range(2)]
    equipment = create_resource(world, rt["id"], label="Projector")
    item = extra(world, kind="resource", resourceId=equipment["id"], maxQuantity=1)
    for room in rooms:
        offer(world, room, item)
    day = datetime.now(ZoneInfo(TZ)).date() + timedelta(days=7)
    barrier = threading.Barrier(2)
    results = []

    def attempt(index):
        try:
            barrier.wait(timeout=10)
            result = book(
                world,
                rooms[index]["id"],
                local(day, 9),
                local(day, 10),
                extras=[{"extraId": item["id"], "quantity": 1}],
            )
            results.append(result.status_code)
        finally:
            connection.close()

    threads = [threading.Thread(target=attempt, args=(index,)) for index in range(2)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(timeout=20)
    assert sorted(results) == [201, 409]
    with tenant_scope(world.tenant_id):
        assert Booking.objects.count() == 1
        assert BookingAllocation.objects.count() == 2


def test_paid_booking_charges_combined_total(world, day):
    from tests.conftest import FLOW_INSTANT

    rt = create_type(
        world, flowConfig={**FLOW_INSTANT, "payment": {"mode": "upfront", "amountMinor": 1000}}
    )
    room = create_resource(world, rt["id"])
    snacks = extra(world)
    offer(world, room, snacks)
    response = book(
        world,
        room["id"],
        local(day, 9),
        local(day, 10),
        extras=[{"extraId": snacks["id"], "quantity": 2}],
    )
    assert response.status_code == 201, response.json()
    assert response.json()["status"] == "awaiting_payment"
    assert response.json()["totalAmountMinor"] == 6000
    assert response.json()["payment"]["amountMinor"] == 6000


def test_equipment_calendar_includes_parent_booking(world, bundle, day):
    room, projector, _, equipment = bundle
    created = book(
        world,
        room["id"],
        local(day, 9),
        local(day, 10),
        extras=[{"extraId": equipment["id"], "quantity": 1}],
    )
    assert created.status_code == 201
    rows = world.client().get("/api/v1/bookings", {"resourceId": projector["id"]}).json()["data"]
    assert [row["id"] for row in rows] == [created.json()["id"]]
