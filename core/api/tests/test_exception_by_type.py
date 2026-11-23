"""D-005: an availability exception may target every resource of one type at a site."""

from tests.conftest import book, create_resource, create_type, local


def _post(world, body):
    return world.client("admin").post("/api/v1/availability-exceptions", body, format="json")


def test_a_block_on_one_type_leaves_the_other_types_and_the_other_site_open(world, day):
    rooms = create_type(world, "meeting_room")
    desks = create_type(world, "desk")
    room = create_resource(world, rooms["id"])
    desk = create_resource(world, desks["id"], label="Desk 1")
    far_room = create_resource(world, rooms["id"], label="Far", site_id=world.other_site_id)
    booked = book(world, room["id"], local(day, 14), local(day, 15)).json()
    book(world, desk["id"], local(day, 14), local(day, 15), role="member2")

    response = _post(
        world,
        {
            "siteId": str(world.site_id),
            "resourceTypeId": rooms["id"],
            "kind": "block",
            "start": local(day, 13).isoformat(),
            "end": local(day, 17).isoformat(),
            "reasonCode": "deep_clean",
        },
    )
    assert response.status_code == 201, response.json()
    body = response.json()
    assert body["exception"]["resourceTypeId"] == rooms["id"]
    assert body["exception"]["siteId"] == str(world.site_id)
    assert body["exception"]["reasonCode"] == "deep_clean"  # free-form, no fixed catalogue
    # Only the room booking is reported, not the desk booking at the same hour.
    assert [b["id"] for b in body["affectedBookings"]] == [booked["id"]]

    denied = book(world, room["id"], local(day, 16), local(day, 17), role="member2")
    assert denied.json()["reasons"][0]["ruleId"] == "availability.hours"
    assert (
        book(world, desk["id"], local(day, 16), local(day, 17), role="member2").status_code == 201
    )
    assert (
        book(world, far_room["id"], local(day, 16), local(day, 17), role="member").status_code
        == 201
    )


def test_the_type_block_shows_in_the_free_slot_search_and_the_list_filter(world, day):
    rooms = create_type(world, "meeting_room")
    desks = create_type(world, "desk")
    create_resource(world, rooms["id"])
    create_resource(world, desks["id"], label="Desk 1")
    exception = _post(
        world,
        {
            "siteId": str(world.site_id),
            "resourceTypeId": rooms["id"],
            "kind": "block",
            "start": local(day, 0).isoformat(),
            "end": local(day, 23, 59).isoformat(),
            "note": "Painting",
        },
    ).json()["exception"]

    admin = world.client("admin")
    query = {"siteId": str(world.site_id), "date": day.isoformat()}
    rooms_day = admin.get("/api/v1/availability", {**query, "resourceTypeId": rooms["id"]}).json()
    assert not any(slot["resourceIds"] for slot in rooms_day["slots"])
    assert rooms_day["closedReason"] == "Painting"
    desks_day = admin.get("/api/v1/availability", {**query, "resourceTypeId": desks["id"]}).json()
    assert any(slot["resourceIds"] for slot in desks_day["slots"])
    assert "closedReason" not in desks_day

    listed = admin.get("/api/v1/availability-exceptions", {"resourceTypeId": rooms["id"]}).json()
    assert [e["id"] for e in listed["data"]] == [exception["id"]]
    other = admin.get("/api/v1/availability-exceptions", {"resourceTypeId": desks["id"]}).json()
    assert other["data"] == []


def test_a_type_scope_needs_a_site_and_cannot_mix_with_a_resource(world, day):
    rooms = create_type(world, "meeting_room")
    room = create_resource(world, rooms["id"])
    window = {"start": local(day, 1).isoformat(), "end": local(day, 2).isoformat(), "kind": "block"}
    alone = _post(world, {**window, "resourceTypeId": rooms["id"]})
    assert alone.status_code == 422
    mixed = _post(
        world,
        {**window, "resourceId": room["id"], "resourceTypeId": rooms["id"]},
    )
    assert mixed.status_code == 422
    unknown = _post(
        world,
        {
            **window,
            "siteId": str(world.site_id),
            "resourceTypeId": "0193f4c2-0000-7000-8000-000000000000",
        },
    )
    assert unknown.status_code == 404


def test_deleting_a_type_exception_opens_the_type_again(world, day):
    rooms = create_type(world, "meeting_room")
    room = create_resource(world, rooms["id"])
    created = _post(
        world,
        {
            "siteId": str(world.site_id),
            "resourceTypeId": rooms["id"],
            "kind": "block",
            "start": local(day, 13).isoformat(),
            "end": local(day, 17).isoformat(),
        },
    ).json()["exception"]
    assert book(world, room["id"], local(day, 14), local(day, 15)).status_code == 422
    gone = world.client("admin").delete(f"/api/v1/availability-exceptions/{created['id']}")
    assert gone.status_code == 204
    assert book(world, room["id"], local(day, 14), local(day, 15)).status_code == 201
