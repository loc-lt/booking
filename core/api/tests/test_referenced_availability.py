"""D-010: a reference field flagged `mustBeAvailable` (a provider, a trainer) is checked in
step 2 and held with the booking."""

import pytest

from tests.conftest import book, create_resource, create_type, local

pytestmark = pytest.mark.django_db


def _hours(world, resource_id: str, opens: str, closes: str):
    weekly = [{"weekday": d, "opens": opens, "closes": closes} for d in range(7)]
    response = world.client("owner").put(
        f"/api/v1/resources/{resource_id}/hours", {"weekly": weekly}, format="json"
    )
    assert response.status_code == 200, response.json()


@pytest.fixture
def clinic(world):
    trainers = create_type(world, "trainer")
    anna = create_resource(world, trainers["id"], label="Anna")
    _hours(world, anna["id"], "10:00", "12:00")
    field = {
        "key": "trainer",
        "label": "Trainer",
        "type": "reference",
        "scope": "booking",
        "required": True,
        "validation": {"targetResourceTypeId": trainers["id"]},
        "mustBeAvailable": True,
    }
    sessions = create_type(world, "session", fields=[field])
    room1 = create_resource(world, sessions["id"], label="Room 1")
    room2 = create_resource(world, sessions["id"], label="Room 2")
    return {"types": trainers, "anna": anna, "sessions": sessions, "r1": room1, "r2": room2}


def _book(world, clinic, room: str, day, hour: int, *, role="member", trainer=None):
    return book(
        world,
        clinic[room]["id"],
        local(day, hour),
        local(day, hour + 1),
        role=role,
        customFieldValues={"trainer": trainer or clinic["anna"]["id"]},
    )


def test_the_provider_must_be_open_for_the_booking_to_be_allowed(world, clinic, day):
    early = _book(world, clinic, "r1", day, 9)
    assert early.status_code == 422
    reasons = early.json()["reasons"]
    assert reasons[0]["ruleId"] == "availability.reference"
    assert "Anna" in reasons[0]["message"]
    assert _book(world, clinic, "r1", day, 10).status_code == 201


def test_the_provider_is_held_so_two_rooms_cannot_share_her_hour(world, clinic, day):
    first = _book(world, clinic, "r1", day, 10)
    assert first.status_code == 201
    second = _book(world, clinic, "r2", day, 10, role="member2")
    assert second.status_code == 409
    assert second.json()["code"] == "SLOT_TAKEN"
    # A different hour is fine, and cancelling frees the first hour again.
    assert _book(world, clinic, "r2", day, 11, role="member2").status_code == 201
    world.client("member").post(f"/api/v1/bookings/{first.json()['id']}/cancel")
    assert (
        _book(
            world,
            clinic,
            "r2",
            day,
            10,
            role="member2",
        ).status_code
        == 201
    )


def test_preview_reports_a_busy_provider(world, clinic, day):
    _book(world, clinic, "r1", day, 10)
    preview = (
        world.client("member2")
        .post(
            "/api/v1/bookings/preview",
            {
                "resourceId": clinic["r2"]["id"],
                "start": local(day, 10).isoformat(),
                "end": local(day, 11).isoformat(),
                "customFieldValues": {"trainer": clinic["anna"]["id"]},
            },
            format="json",
        )
        .json()
    )
    assert preview["allowed"] is False
    assert preview["slotFree"] is False


def test_a_block_on_the_provider_denies_bookings_that_need_her(world, clinic, day):
    world.client("admin").post(
        "/api/v1/availability-exceptions",
        {
            "resourceId": clinic["anna"]["id"],
            "kind": "block",
            "start": local(day, 10).isoformat(),
            "end": local(day, 12).isoformat(),
            "reasonCode": "sick_leave",
        },
        format="json",
    )
    denied = _book(world, clinic, "r1", day, 10)
    assert denied.json()["reasons"][0]["ruleId"] == "availability.reference"


def test_a_reference_must_point_at_a_resource_of_the_target_type(world, clinic, day):
    wrong = _book(world, clinic, "r1", day, 10, trainer=clinic["r2"]["id"])
    assert wrong.status_code == 422
    assert wrong.json()["errors"][0]["field"] == "customFieldValues.trainer"


def test_the_flag_is_shown_and_only_allowed_on_booking_reference_fields(world, clinic):
    shown = world.client("owner").get(f"/api/v1/resource-types/{clinic['sessions']['id']}").json()
    assert shown["fields"][0]["mustBeAvailable"] is True
    bad = world.client("owner").post(
        "/api/v1/resource-types",
        {
            "key": "bad",
            "label": "Bad",
            "fields": [
                {"key": "note", "label": "Note", "type": "text", "mustBeAvailable": True},
            ],
            "flowConfig": {
                "confirmation": "instant",
                "checkIn": {"required": False, "opensMinutesBefore": 0, "noShowAfterMinutes": 0},
                "cancellation": {"allowedUntilMinutesBefore": 0},
            },
        },
        format="json",
    )
    assert bad.status_code == 422
    assert bad.json()["errors"][0]["field"] == "fields[0].mustBeAvailable"
