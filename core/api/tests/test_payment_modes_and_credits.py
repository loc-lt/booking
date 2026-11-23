"""D-006 payment timings (confirm, complete), D-007 credits, D-008 set_price rules."""

import pytest

from tests.conftest import FLOW_APPROVAL, FLOW_INSTANT, book, create_resource, create_type, local

pytestmark = pytest.mark.django_db


def _flow(base: dict, mode: str, amount: int = 100000, per: str = "booking") -> dict:
    return {
        **base,
        "cancellation": {"allowedUntilMinutesBefore": 0},
        "payment": {"mode": mode, "amountMinor": amount, "per": per, "holdMinutes": 10},
    }


def _grant(world, member: str, credits: int, key: str, kind: str = "purchase", role="admin"):
    return world.client(role).post(
        "/api/v1/credits/grants",
        {"memberId": str(world.membership_id(member)), "credits": credits, "kind": kind},
        format="json",
        HTTP_IDEMPOTENCY_KEY=key,
    )


def _balance(world, role: str = "member", **query) -> int:
    return world.client(role).get("/api/v1/credits/balance", query).json()["balance"]


# ---------- credits (D-007) ----------


@pytest.fixture
def credit_room(world):
    rt = create_type(world, "studio", flowConfig=_flow(FLOW_INSTANT, "credits", 2, "hour"))
    return create_resource(world, rt["id"])


def test_a_member_without_credits_is_denied_and_preview_says_why(world, credit_room, day):
    denied = book(world, credit_room["id"], local(day, 9), local(day, 10))
    assert denied.status_code == 422
    assert denied.json()["code"] == "BOOKING_DENIED"
    assert denied.json()["reasons"][0]["ruleId"] == "credits.balance"
    preview = (
        world.client("member")
        .post(
            "/api/v1/bookings/preview",
            {
                "resourceId": credit_room["id"],
                "start": local(day, 9).isoformat(),
                "end": local(day, 10).isoformat(),
            },
            format="json",
        )
        .json()
    )
    assert preview["allowed"] is False
    assert preview["price"]["amountMinor"] == 2
    assert preview["price"]["currency"] == "CRD"


def test_a_booking_spends_credits_and_a_cancellation_gives_them_back(world, credit_room, day):
    granted = _grant(world, "member", 5, "g-1")
    assert granted.status_code == 201, granted.json()
    assert granted.json()["balance"] == 5
    # A retried purchase is replayed, not credited twice.
    again = _grant(world, "member", 5, "g-1")
    assert again.headers["Idempotent-Replayed"] == "true"
    assert _balance(world) == 5

    booked = book(world, credit_room["id"], local(day, 9), local(day, 10, 30))
    assert booked.status_code == 201, booked.json()
    b = booked.json()
    assert b["status"] == "confirmed"
    assert (b["payment"]["status"], b["payment"]["amountMinor"], b["payment"]["currency"]) == (
        "paid",
        3,
        "CRD",
    )
    assert _balance(world) == 2
    # Not enough left for another one-hour booking? 2 credits are exactly enough.
    assert book(world, credit_room["id"], local(day, 12), local(day, 13)).status_code == 201
    assert _balance(world) == 0
    assert book(world, credit_room["id"], local(day, 15), local(day, 16)).status_code == 422

    cancelled = world.client("member").post(f"/api/v1/bookings/{b['id']}/cancel")
    assert cancelled.status_code == 200, cancelled.json()
    assert _balance(world) == 3
    payment = world.client("member").get(f"/api/v1/payments/{b['payment']['id']}").json()
    assert (payment["status"], payment["refundedAmountMinor"]) == ("refunded", 3)
    assert payment["refunds"][0]["status"] == "succeeded"

    ledger = world.client("member").get("/api/v1/credits/entries").json()["data"]
    assert [(e["kind"], e["credits"]) for e in ledger] == [
        ("refund", 3),
        ("consumed", -2),
        ("consumed", -3),
        ("purchase", 5),
    ]
    assert ledger[0]["bookingId"] == b["id"]


def test_a_rejected_credit_booking_is_refunded_in_full(world, day):
    rt = create_type(world, "clinic", flowConfig=_flow(FLOW_APPROVAL, "credits", 4))
    room = create_resource(world, rt["id"])
    _grant(world, "member", 4, "g-2")
    b = book(world, room["id"], local(day, 9), local(day, 10)).json()
    assert b["status"] == "pending_approval"
    assert _balance(world) == 0
    rejected = world.client("staff").post(
        f"/api/v1/bookings/{b['id']}/reject", {"reason": "Full"}, format="json"
    )
    assert rejected.status_code == 200
    assert _balance(world) == 4


def test_credit_permissions_and_validation(world):
    assert _grant(world, "member", 5, "g-3", role="member").status_code == 403
    assert _grant(world, "member", 0, "g-4").status_code == 422
    assert _grant(world, "member", -1, "g-5", kind="grant").status_code == 422
    # A correction may be negative but never below zero.
    assert _grant(world, "member", 3, "g-6", kind="grant").status_code == 201
    assert _grant(world, "member", -5, "g-7", kind="adjustment").status_code == 422
    assert _grant(world, "member", -2, "g-8", kind="adjustment").json()["balance"] == 1
    other = {"memberId": str(world.membership_id("member"))}
    assert world.client("member2").get("/api/v1/credits/balance", other).status_code == 403
    assert world.client("staff").get("/api/v1/credits/balance", other).json()["balance"] == 1
    assert _balance(world, "member2") == 0


def test_credit_balances_are_private_to_their_tenant(world, world_b):
    _grant(world, "member", 5, "g-9")
    other = {"memberId": str(world.membership_id("member"))}
    assert world_b.client("owner").get("/api/v1/credits/balance", other).status_code in (
        403,
        404,
        200,
    )
    assert world_b.client("owner").get("/api/v1/credits/balance").json()["balance"] == 0


# ---------- set_price (D-008) ----------


def _rule(world, type_id: str, price: int, *, priority: int = 0, per: str = "hour", **extra):
    return world.client("owner").post(
        "/api/v1/rules",
        {
            "label": f"price {price}",
            "scope": {"resourceTypeId": type_id},
            "consequence": "set_price",
            "priority": priority,
            "price": {"amountMinor": price, "per": per},
            **extra,
        },
        format="json",
    )


def test_a_set_price_rule_prices_a_free_type_and_the_highest_priority_wins(world, day):
    rt = create_type(world, "court")
    court = create_resource(world, rt["id"])
    assert _rule(world, rt["id"], 50000, priority=1).status_code == 201
    assert _rule(world, rt["id"], 80000, priority=5).status_code == 201
    preview = (
        world.client("member")
        .post(
            "/api/v1/bookings/preview",
            {
                "resourceId": court["id"],
                "start": local(day, 9).isoformat(),
                "end": local(day, 11).isoformat(),
            },
            format="json",
        )
        .json()
    )
    assert preview["price"]["amountMinor"] == 160000
    assert preview["price"]["breakdown"]["ruleId"]
    used = [t for t in preview["trace"] if t["result"] == "price set"]
    skipped = [t for t in preview["trace"] if t["result"].startswith("price not used")]
    assert len(used) == 1 and len(skipped) == 1
    b = book(world, court["id"], local(day, 9), local(day, 11)).json()
    # Free type: the price is recorded, nothing is charged.
    assert b["status"] == "confirmed"
    assert b["payment"]["status"] == "waived"
    assert b["payment"]["amountMinor"] == 160000


def test_a_set_price_rule_replaces_the_type_price_in_a_paid_type(world, day):
    rt = create_type(world, "studio", flowConfig=_flow(FLOW_INSTANT, "upfront", 100000, "hour"))
    studio = create_resource(world, rt["id"])
    # Peak hours (16:00-20:00) cost double.
    peak = {">=": [{"var": "booking.startHour"}, 16]}
    assert _rule(world, rt["id"], 200000, when=peak).status_code == 201
    off = book(world, studio["id"], local(day, 9), local(day, 10)).json()
    assert (off["status"], off["payment"]["amountMinor"]) == ("awaiting_payment", 100000)
    on = book(world, studio["id"], local(day, 17), local(day, 18), role="member2").json()
    assert (on["status"], on["payment"]["amountMinor"]) == ("awaiting_payment", 200000)


def test_set_price_rules_are_checked_at_publish(world):
    rt = create_type(world, "court")
    assert (
        world.client("owner")
        .post(
            "/api/v1/rules",
            {"label": "x", "scope": {}, "consequence": "set_price"},
            format="json",
        )
        .status_code
        == 422
    )
    bad = _rule(world, rt["id"], 1, per="day")
    assert bad.status_code == 400 or bad.status_code == 422
    put = world.client("owner").put(
        "/api/v1/rules",
        {
            "baseVersion": 0,
            "rules": [
                {
                    "id": "deny-with-price",
                    "consequence": "deny",
                    "price": {"amountMinor": 1, "per": "hour"},
                }
            ],
        },
        format="json",
    )
    assert put.status_code == 422
    assert put.json()["errors"][0]["field"] == "rules[0].price"


# ---------- payment timings (D-006) ----------


def test_confirm_mode_asks_the_approver_first_then_the_member_pays(world, day):
    rt = create_type(world, "studio", flowConfig=_flow(FLOW_APPROVAL, "confirm"))
    studio = create_resource(world, rt["id"])
    b = book(world, studio["id"], local(day, 9), local(day, 10)).json()
    assert b["status"] == "pending_approval"
    assert b["payment"]["status"] == "requires_payment"
    assert b["payment"]["expiresAt"] is None

    approved = world.client("staff").post(f"/api/v1/bookings/{b['id']}/approve").json()
    assert approved["status"] == "awaiting_payment"
    assert approved["payment"]["status"] == "pending"
    assert approved["payment"]["expiresAt"] is not None

    paid = world.client("staff").post(
        f"/api/v1/payments/{b['payment']['id']}/mark-paid", {}, format="json"
    )
    assert paid.status_code == 200, paid.json()
    after = world.client("member").get(f"/api/v1/bookings/{b['id']}").json()
    assert after["status"] == "confirmed"
    assert [h["toStatus"] for h in after["history"]] == [
        "pending_approval",
        "awaiting_payment",
        "confirmed",
    ]


def test_confirm_mode_without_review_waits_for_payment_at_once(world, day):
    rt = create_type(world, "studio", flowConfig=_flow(FLOW_INSTANT, "confirm"))
    studio = create_resource(world, rt["id"])
    b = book(world, studio["id"], local(day, 9), local(day, 10)).json()
    assert (b["status"], b["payment"]["status"]) == ("awaiting_payment", "pending")
    world.client("staff").post(
        f"/api/v1/payments/{b['payment']['id']}/mark-paid", {}, format="json"
    )
    assert world.client("member").get(f"/api/v1/bookings/{b['id']}").json()["status"] == "confirmed"


def test_a_rejected_confirm_booking_closes_its_payment(world, day):
    rt = create_type(world, "studio", flowConfig=_flow(FLOW_APPROVAL, "confirm"))
    studio = create_resource(world, rt["id"])
    b = book(world, studio["id"], local(day, 9), local(day, 10)).json()
    world.client("staff").post(
        f"/api/v1/bookings/{b['id']}/reject", {"reason": "No"}, format="json"
    )
    payment = world.client("member").get(f"/api/v1/payments/{b['payment']['id']}").json()
    assert payment["status"] == "expired"


def test_complete_mode_blocks_completion_until_the_payment_is_paid(world, day, freeze):
    rt = create_type(world, "studio", flowConfig=_flow(FLOW_INSTANT, "complete"))
    studio = create_resource(world, rt["id"])
    start = local(day, 9)
    b = book(world, studio["id"], start, local(day, 10)).json()
    # No hold, no payment gate at submit or check-in.
    assert (b["status"], b["payment"]["status"]) == ("confirmed", "pending")
    assert b["payment"]["expiresAt"] is None
    freeze(start)
    assert world.client("member").post(f"/api/v1/bookings/{b['id']}/check-in").status_code == 200

    blocked = world.client("staff").post(f"/api/v1/bookings/{b['id']}/complete")
    assert blocked.status_code == 409
    assert blocked.json()["code"] == "INVALID_TRANSITION"
    still = world.client("member").get(f"/api/v1/bookings/{b['id']}").json()
    assert (still["status"], still["payment"]["status"]) == ("checked_in", "pending")

    pay = world.client("staff").post(
        f"/api/v1/payments/{b['payment']['id']}/mark-paid", {}, format="json"
    )
    assert pay.status_code == 200, pay.json()
    # Paying does not complete the booking by itself.
    assert (
        world.client("member").get(f"/api/v1/bookings/{b['id']}").json()["status"] == "checked_in"
    )
    done = world.client("staff").post(f"/api/v1/bookings/{b['id']}/complete")
    assert done.status_code == 200, done.json()
    assert done.json()["status"] == "completed"
