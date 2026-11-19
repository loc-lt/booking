"""Adding, editing and deleting ONE rule: each is the next version of the whole rule set."""

import pytest

from tests.conftest import FLOW_INSTANT, book, create_resource, create_type, local

pytestmark = pytest.mark.django_db

PRICED_FREE_FLOW = {
    **FLOW_INSTANT,
    "payment": {"mode": "none", "amountMinor": 50000, "per": "booking", "holdMinutes": 15},
}


@pytest.fixture
def room_type(world):
    return create_type(world, key="meeting_room", flowConfig=PRICED_FREE_FLOW)


def _create(world, room_type, **extra):
    body = {
        "label": "Guests: two hours at most",
        "scope": {"resourceTypeId": room_type["id"]},
        "consequence": "deny",
        "priority": 5,
        "when": {"in": ["guest", {"var": "user.roles"}]},
        **extra,
    }
    return world.client("owner").post("/api/v1/rules", body, format="json")


def test_create_list_update_delete_one_rule(world, room_type):
    owner = world.client("owner")
    created = _create(world, room_type)
    assert created.status_code == 201, created.json()
    rule = created.json()
    assert (rule["version"], rule["enabled"], rule["priority"]) == (1, True, 5)
    assert rule["createdAt"] == rule["updatedAt"]

    listed = owner.get("/api/v1/rules").json()
    assert listed["ruleSetVersion"] == 1
    assert [r["id"] for r in listed["data"]] == [rule["id"]]

    patch = f"/api/v1/rules/{rule['id']}"
    edit = {"baseVersion": 1, "label": "Guests: one hour", "priority": 9, "enabled": False}
    updated = owner.patch(patch, edit, format="json")
    assert updated.status_code == 200, updated.json()
    assert (updated.json()["version"], updated.json()["enabled"]) == (2, False)
    assert updated.json()["createdAt"] == rule["createdAt"]
    assert updated.json()["when"] == rule["when"]  # left out of the edit: kept

    stale = owner.patch(patch, edit, format="json")  # still based on version 1
    assert stale.status_code == 409
    assert stale.json()["code"] == "STALE_VERSION"

    assert owner.delete(patch).status_code == 204
    assert owner.get("/api/v1/rules").json()["data"] == []
    assert owner.delete(patch).status_code == 404
    versions = owner.get("/api/v1/rules/versions").json()["data"]
    assert [v["version"] for v in versions] == [3, 2, 1]  # every change is a rule set version


def test_publishing_the_whole_set_stamps_each_rule_by_what_changed(world, room_type):
    owner = world.client("owner")
    first = _create(world, room_type).json()
    second = _create(world, room_type, label="Second", priority=1, when=None).json()
    current = owner.get("/api/v1/rules").json()
    rules = [
        {k: v for k, v in r.items() if k not in ("version", "createdAt", "updatedAt")}
        for r in current["data"]
    ]
    for r in rules:
        if r["id"] == second["id"]:
            r["priority"] = 2
    put = owner.put(
        "/api/v1/rules", {"baseVersion": current["ruleSetVersion"], "rules": rules}, format="json"
    )
    assert put.status_code == 200, put.json()
    by_id = {r["id"]: r for r in put.json()["rules"]}
    assert by_id[first["id"]]["version"] == 1  # untouched
    assert by_id[second["id"]]["version"] == 2  # priority changed


def test_one_rule_changes_are_checked_like_a_publish(world, room_type):
    bad_scope = _create(
        world, room_type, scope={"resourceTypeId": "00000000-0000-0000-0000-000000000000"}
    )
    assert bad_scope.status_code == 422
    members = world.client("member")
    assert members.post("/api/v1/rules", {}, format="json").status_code == 403
    no_price = _create(world, create_type(world, key="free_room"), consequence="require_payment")
    assert no_price.status_code == 422


def test_a_rule_made_one_by_one_is_applied_at_booking_time(world, room_type, day):
    room = create_resource(world, room_type["id"])
    _create(world, room_type)
    denied = book(world, room["id"], local(day, 9), local(day, 10), role="guest")
    assert denied.status_code == 422


def test_impact_counts_the_real_bookings_a_draft_would_hit(world, room_type, day):
    room = create_resource(world, room_type["id"])
    book(world, room["id"], local(day, 9), local(day, 10), role="member")
    book(world, room["id"], local(day, 11), local(day, 12), role="member2")
    owner = world.client("owner")
    body = {
        "scope": {"resourceTypeId": room_type["id"]},
        "consequence": "require_approval",
        "when": {">=": [{"var": "booking.startHour"}, 10]},
        "from": local(day, 0).isoformat(),
        "to": local(day, 23).isoformat(),
    }
    result = owner.post("/api/v1/rules/impact", body, format="json")
    assert result.status_code == 200, result.json()
    assert result.json() == {
        "bookingsInRange": 2,
        "affectedCount": 1,
        "decision": "require_approval",
    }
    everything = owner.post("/api/v1/rules/impact", {**body, "when": None}, format="json")
    assert everything.json()["affectedCount"] == 2
    other_type = create_type(world, key="desk")
    elsewhere = {**body, "scope": {"resourceTypeId": other_type["id"]}}
    assert (
        owner.post("/api/v1/rules/impact", elsewhere, format="json").json()["bookingsInRange"] == 0
    )
    assert (
        world.client("member").post("/api/v1/rules/impact", body, format="json").status_code == 403
    )
