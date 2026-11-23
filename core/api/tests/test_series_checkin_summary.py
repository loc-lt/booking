"""D-009 recurring bookings, D-011 check-in tokens, and the console's upcoming summary."""

from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

import pytest
from rest_framework.test import APIClient

from kernel.models import TransitionLog
from kernel.tenant_context import tenant_scope
from modules.booking import checkin_token, recurrence
from tests.conftest import (
    FLOW_APPROVAL,
    book,
    create_resource,
    create_type,
    local,
    make_token,
)

pytestmark = pytest.mark.django_db


def _series(
    world, resource_id: str, start, end, recurrence_body: dict, *, key="s-1", role="member"
):
    return world.client(role).post(
        "/api/v1/bookings/series",
        {
            "resourceId": resource_id,
            "start": start.isoformat(),
            "end": end.isoformat(),
            "recurrence": recurrence_body,
        },
        format="json",
        HTTP_IDEMPOTENCY_KEY=key,
    )


# ---------- the recurrence engine ----------


def test_a_weekly_recurrence_keeps_the_local_hour_across_daylight_saving():
    tz = ZoneInfo("America/New_York")
    start = datetime(2026, 3, 1, 18, 0, tzinfo=tz)  # a Sunday, before the US change on 8 March
    slots = recurrence.occurrences(
        start=start, end=start + timedelta(hours=1), tz=tz, frequency="weekly", count=3
    )
    local_starts = [s.astimezone(tz) for s, _ in slots]
    assert [(d.month, d.day, d.hour) for d in local_starts] == [(3, 1, 18), (3, 8, 18), (3, 15, 18)]
    assert [s.hour for s, _ in slots] == [23, 22, 22]  # UTC moves, the wall clock does not


def test_a_recurrence_needs_an_end_and_stays_bounded():
    tz = ZoneInfo("UTC")
    start = datetime(2026, 1, 1, 9, tzinfo=UTC)
    end = start + timedelta(hours=1)
    for bad in (
        {"frequency": "weekly"},
        {"frequency": "weekly", "count": 1},
        {"frequency": "weekly", "count": 53},
        {"frequency": "daily", "until": start.date()},
        {"frequency": "daily", "until": datetime(2027, 1, 1).date()},
        {"frequency": "monthly", "count": 3},
    ):
        with pytest.raises(recurrence.RecurrenceError):
            recurrence.occurrences(start=start, end=end, tz=tz, **bad)
    until = recurrence.occurrences(
        start=start, end=end, tz=tz, frequency="daily", until=datetime(2026, 1, 4).date()
    )
    assert len(until) == 4


# ---------- recurring bookings over HTTP ----------


def test_a_weekly_series_books_every_occurrence_on_its_own_date(world, day):
    rt = create_type(world)
    room = create_resource(world, rt["id"])
    response = _series(
        world, room["id"], local(day, 18), local(day, 19), {"frequency": "weekly", "count": 3}
    )
    assert response.status_code == 201, response.json()
    body = response.json()
    assert (body["createdCount"], body["skippedCount"]) == (3, 0)
    series_id = body["seriesId"]
    starts = [b["start"][:16] for b in body["bookings"]]
    assert starts == [f"{(day + timedelta(days=7 * i)).isoformat()}T18:00" for i in range(3)]
    assert {b["seriesId"] for b in body["bookings"]} == {series_id}
    assert {b["status"] for b in body["bookings"]} == {"confirmed"}

    listed = world.client("member").get("/api/v1/bookings", {"seriesId": series_id}).json()
    assert len(listed["data"]) == 3
    single = book(world, room["id"], local(day, 9), local(day, 10), role="member2").json()
    assert single["seriesId"] is None
    # A retry with the same key replays the answer instead of booking again.
    again = _series(
        world, room["id"], local(day, 18), local(day, 19), {"frequency": "weekly", "count": 3}
    )
    assert again.headers["Idempotent-Replayed"] == "true"
    assert (
        len(world.client("member").get("/api/v1/bookings", {"seriesId": series_id}).json()["data"])
        == 3
    )


def test_a_refused_occurrence_is_reported_and_the_others_are_kept(world, day):
    rt = create_type(world)
    room = create_resource(world, rt["id"])
    taken = book(
        world,
        room["id"],
        local(day + timedelta(days=7), 18),
        local(day + timedelta(days=7), 19),
        role="member2",
    )
    assert taken.status_code == 201
    world.client("admin").post(
        "/api/v1/availability-exceptions",
        {
            "resourceId": room["id"],
            "kind": "block",
            "start": local(day + timedelta(days=14), 17).isoformat(),
            "end": local(day + timedelta(days=14), 20).isoformat(),
            "reasonCode": "holiday",
        },
        format="json",
    )
    body = _series(
        world, room["id"], local(day, 18), local(day, 19), {"frequency": "weekly", "count": 4}
    ).json()
    assert (body["createdCount"], body["skippedCount"]) == (2, 2)
    by_code = {s["code"]: s for s in body["skipped"]}
    assert set(by_code) == {"SLOT_TAKEN", "BOOKING_DENIED"}
    assert by_code["BOOKING_DENIED"]["reasons"][0]["ruleId"] == "availability.hours"


def test_a_series_nobody_can_book_is_refused_outright(world, day):
    rt = create_type(world)
    room = create_resource(world, rt["id"])
    for week in range(2):
        d = day + timedelta(days=7 * week)
        book(world, room["id"], local(d, 18), local(d, 19), role="member2")
    response = _series(
        world, room["id"], local(day, 18), local(day, 19), {"frequency": "weekly", "count": 2}
    )
    assert response.status_code == 409
    assert response.json()["code"] == "SLOT_TAKEN"


def test_a_series_is_checked_like_any_booking_shape(world, day):
    rt = create_type(world)
    room = create_resource(world, rt["id"])
    for bad in ({"frequency": "weekly"}, {"frequency": "weekly", "count": 1}, {"count": 3}):
        response = _series(world, room["id"], local(day, 18), local(day, 19), bad, key=f"k{bad}")
        assert response.status_code == 422, bad


def test_cancelling_one_occurrence_leaves_the_rest_and_cancelling_the_series_takes_them_all(
    world, day
):
    rt = create_type(world)
    room = create_resource(world, rt["id"])
    body = _series(
        world, room["id"], local(day, 18), local(day, 19), {"frequency": "weekly", "count": 3}
    ).json()
    first, rest = body["bookings"][0], body["bookings"][1:]
    member = world.client("member")
    assert member.post(f"/api/v1/bookings/{first['id']}/cancel").status_code == 200
    statuses = [member.get(f"/api/v1/bookings/{b['id']}").json()["status"] for b in rest]
    assert statuses == ["confirmed", "confirmed"]

    # Someone else cannot see, let alone cancel, the series.
    assert (
        world.client("member2")
        .post(f"/api/v1/bookings/series/{body['seriesId']}/cancel")
        .status_code
        == 404
    )
    done = member.post(f"/api/v1/bookings/series/{body['seriesId']}/cancel").json()
    assert sorted(b["id"] for b in done["cancelled"]) == sorted(b["id"] for b in rest)
    assert done["skipped"] == []
    again = member.post(f"/api/v1/bookings/series/{body['seriesId']}/cancel").json()
    assert again["cancelled"] == []
    unknown = member.post("/api/v1/bookings/series/0193f4c2-0000-7000-8000-000000000000/cancel")
    assert unknown.status_code == 404


def test_a_series_occurrence_past_its_cancel_deadline_is_skipped_for_members(world, day, freeze):
    rt = create_type(world)
    room = create_resource(world, rt["id"])
    body = _series(
        world, room["id"], local(day, 18), local(day, 19), {"frequency": "daily", "count": 2}
    ).json()
    # 30 minutes before the first start: inside the 60-minute deadline of FLOW_INSTANT.
    freeze(local(day, 18) - timedelta(minutes=30))
    done = world.client("member").post(f"/api/v1/bookings/series/{body['seriesId']}/cancel").json()
    assert len(done["cancelled"]) == 1
    assert done["cancelled"][0]["start"][:10] == (day + timedelta(days=1)).isoformat()
    # The first occurrence is upcoming but already inside the member's 60-minute deadline.
    assert [x["reason"].split(" until")[0] for x in done["skipped"]] == ["Cancellation was allowed"]


# ---------- check-in tokens ----------


def _token(world, booking_id: str, role="member"):
    return world.client(role).post(f"/api/v1/bookings/{booking_id}/check-in-token")


def _device_check_in(token: str):
    return APIClient().post("/api/v1/check-in", {"token": token}, format="json")


def test_a_device_checks_a_member_in_with_a_token(world, day, freeze):
    rt = create_type(world)
    room = create_resource(world, rt["id"])
    start = local(day, 9)
    b = book(world, room["id"], start, local(day, 10)).json()
    issued = _token(world, b["id"])
    assert issued.status_code == 200, issued.json()
    token = issued.json()["token"]
    assert issued.json()["bookingId"] == b["id"]

    # Window not open yet (opens 15 minutes before the start).
    assert _device_check_in(token).status_code == 409
    freeze(start - timedelta(minutes=5))
    done = _device_check_in(token)
    assert done.status_code == 200, done.json()
    assert done.json()["status"] == "checked_in"
    with tenant_scope(world.tenant_id):
        log = TransitionLog.objects.filter(record_id=b["id"], action="CHECK_IN").get()
    assert log.actor_kind == "CHECK_IN_TOKEN"
    assert log.actor_membership_id is None
    # The booking is no longer confirmed: the same code works once.
    assert _device_check_in(token).status_code == 409


def test_a_token_that_is_not_a_valid_check_in_code_is_refused(world, day):
    rt = create_type(world)
    room = create_resource(world, rt["id"])
    b = book(world, room["id"], local(day, 9), local(day, 10)).json()
    good = _token(world, b["id"]).json()["token"]
    expired = checkin_token.issue(
        secret=__import__("django.conf", fromlist=["settings"]).settings.JWT["SECRET"],
        tenant_id=world.tenant_id,
        booking_id=b["id"],
        now=datetime.now(UTC) - timedelta(hours=2),
        expires=datetime.now(UTC) - timedelta(hours=1),
    )
    for bad in (good + "x", expired, "not-a-token", make_token("someone")):
        response = _device_check_in(bad)
        assert response.status_code == 401, bad
        assert response.json()["code"] == "UNAUTHENTICATED"
    assert APIClient().post("/api/v1/check-in", {}, format="json").status_code == 422


def test_who_may_ask_for_a_token_and_for_which_bookings(world, day):
    rt = create_type(world)
    room = create_resource(world, rt["id"])
    b = book(world, room["id"], local(day, 9), local(day, 10)).json()
    assert _token(world, b["id"], "member2").status_code == 404  # not theirs, not visible
    assert _token(world, b["id"], "staff").status_code == 200  # front desk at that site
    approval = create_type(world, "clinic", flowConfig=FLOW_APPROVAL)
    other = create_resource(world, approval["id"])
    pending = book(world, other["id"], local(day, 9), local(day, 10)).json()
    refused = _token(world, pending["id"])
    assert refused.status_code == 409
    assert refused.json()["code"] == "INVALID_TRANSITION"


def test_a_token_from_one_tenant_cannot_check_in_another_tenants_booking(world, world_b, day):
    rt = create_type(world)
    room = create_resource(world, rt["id"])
    b = book(world, room["id"], local(day, 9), local(day, 10)).json()
    token = _token(world, b["id"]).json()["token"]
    # The token names its own tenant, so it never reaches into tenant B.
    assert _device_check_in(token).status_code == 409  # alpha's booking, window not open
    with tenant_scope(world_b.tenant_id):
        from modules.booking.models import Booking

        assert not Booking.objects.filter(id=b["id"]).exists()


# ---------- the console's upcoming summary ----------


def test_upcoming_summary_counts_open_future_bookings_per_resource(world, day):
    rt = create_type(world)
    one = create_resource(world, rt["id"], label="One")
    two = create_resource(world, rt["id"], label="Two")
    book(world, one["id"], local(day, 11), local(day, 12))
    book(world, one["id"], local(day, 9), local(day, 10))
    later = day + timedelta(days=2)
    book(world, two["id"], local(later, 9), local(later, 10), role="member2")
    cancelled = book(world, two["id"], local(later, 13), local(later, 14), role="member2").json()
    world.client("member2").post(f"/api/v1/bookings/{cancelled['id']}/cancel")

    staff = world.client("staff").get("/api/v1/bookings/upcoming-summary").json()["resources"]
    assert [(r["resourceId"], r["upcomingBookingCount"]) for r in staff] == [
        (one["id"], 2),
        (two["id"], 1),
    ]
    assert staff[0]["nextBookingStart"][:16] == f"{day.isoformat()}T09:00"
    # A member sees only their own bookings.
    mine = world.client("member").get("/api/v1/bookings/upcoming-summary").json()["resources"]
    assert [(r["resourceId"], r["upcomingBookingCount"]) for r in mine] == [(one["id"], 2)]
    assert world.client("guest").get("/api/v1/bookings/upcoming-summary").json() == {
        "resources": []
    }


def test_upcoming_summary_is_private_to_the_tenant(world, world_b, day):
    rt = create_type(world)
    room = create_resource(world, rt["id"])
    book(world, room["id"], local(day, 9), local(day, 10))
    assert world_b.client("owner").get("/api/v1/bookings/upcoming-summary").json() == {
        "resources": []
    }
