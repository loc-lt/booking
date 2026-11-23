"""D-012: e-mail, SMS and Zalo ZNS templates per event, sent by the worker."""

import pytest
from django.core import mail

from kernel.tenant_context import tenant_scope
from modules.events import service as events
from modules.notifications import channels
from modules.notifications.models import NotificationDelivery
from modules.users.models import Membership
from tests.conftest import FLOW_APPROVAL, book, create_resource, create_type, local

pytestmark = pytest.mark.django_db

SENT: list[dict] = []
SMS_DOWN = {"on": False}


def fake_sender(*, recipient: str, body: str, template_id: str | None) -> None:
    if SMS_DOWN["on"]:
        raise channels.DeliveryError("provider unreachable")
    SENT.append({"to": recipient, "body": body, "template": template_id})


@pytest.fixture(autouse=True)
def fake_providers(settings):
    SENT.clear()
    SMS_DOWN["on"] = False
    path = f"{__name__}.fake_sender"
    settings.NOTIFICATIONS = {"SMS_SENDER": path, "ZALO_SENDER": path}


def _contact(world, role: str, *, email: str | None = None, phone: str | None = None) -> None:
    from modules.users.models import User

    with tenant_scope(world.tenant_id):
        user_id = Membership.objects.get(id=world.membership_id(role)).user_id
    User.objects.filter(id=user_id).update(email=email, phone=phone)


def _put(world, event: str, channel: str, body: dict, role="owner"):
    return world.client(role).put(
        f"/api/v1/notification-templates/{event}/{channel}", body, format="json"
    )


EMAIL = {
    "subject": "Booking {{bookingCode}} confirmed",
    "body": "Hi {{memberName}}, {{resourceName}} at {{siteName}} is yours {{start}} - {{end}}.",
}
SMS = {"body": "{{bookingCode}} confirmed: {{resourceName}} {{start}}"}
ZALO = {"body": "{{bookingCode}}", "providerTemplateId": "zns-123"}


@pytest.fixture
def room(world):
    return create_resource(world, create_type(world)["id"], label="Room A")


def test_a_confirmed_booking_sends_on_every_enabled_channel(world, room, day):
    _contact(world, "member", email="lan@example.test", phone="+84901234567")
    for channel, body in (("email", EMAIL), ("sms", SMS), ("zalo_zns", ZALO)):
        assert _put(world, "booking.confirmed", channel, body).status_code == 200
    b = book(world, room["id"], local(day, 9), local(day, 10)).json()
    events.relay_batch()

    assert len(mail.outbox) == 1
    assert mail.outbox[0].to == ["lan@example.test"]
    assert mail.outbox[0].subject == f"Booking {b['publicCode']} confirmed"
    assert "Room A at Main is yours" in mail.outbox[0].body
    assert f"{day.isoformat()} 09:00 - {day.isoformat()} 10:00" in mail.outbox[0].body
    assert [(s["to"], s["template"]) for s in SENT] == [
        ("+84901234567", None),
        ("+84901234567", "zns-123"),
    ]

    rows = world.client("owner").get("/api/v1/notification-deliveries").json()["data"]
    assert sorted((r["channel"], r["status"]) for r in rows) == [
        ("email", "sent"),
        ("sms", "sent"),
        ("zalo_zns", "sent"),
    ]
    assert {r["bookingId"] for r in rows} == {b["id"]}
    # Replaying the event sends nothing again.
    events.relay_batch()
    assert len(mail.outbox) == 1 and len(SENT) == 2


def test_only_the_channels_a_tenant_switched_on_are_used(world, room, day):
    _contact(world, "member", email="lan@example.test", phone="+84901234567")
    _put(world, "booking.confirmed", "sms", SMS)
    off = _put(world, "booking.confirmed", "email", {**EMAIL, "enabled": False})
    assert off.json()["enabled"] is False
    book(world, room["id"], local(day, 9), local(day, 10))
    events.relay_batch()
    assert mail.outbox == []
    assert len(SENT) == 1
    # Nothing is sent for an event with no template: the approval request here.
    approval = create_resource(world, create_type(world, "clinic", flowConfig=FLOW_APPROVAL)["id"])
    book(world, approval["id"], local(day, 11), local(day, 12))
    events.relay_batch()
    assert len(SENT) == 1


def test_a_member_without_a_phone_is_skipped_not_failed(world, room, day):
    _put(world, "booking.confirmed", "sms", SMS)
    book(world, room["id"], local(day, 9), local(day, 10))
    events.relay_batch()
    assert SENT == []
    row = world.client("owner").get("/api/v1/notification-deliveries").json()["data"][0]
    assert (row["status"], row["detail"], row["recipient"]) == ("skipped", "No phone number.", None)


def test_a_member_sets_their_own_phone_number(world):
    me = world.client("member")
    done = me.patch("/api/v1/me", {"phone": "+84901234567"}, format="json")
    assert done.status_code == 200, done.json()
    assert done.json()["member"]["phone"] == "+84901234567"
    assert me.patch("/api/v1/me", {"phone": "0901234567"}, format="json").status_code == 422
    assert me.patch("/api/v1/me", {"phone": None}, format="json").json()["member"]["phone"] is None
    # Nobody else's.
    assert world.client("member2").get("/api/v1/me").json()["member"]["phone"] is None


def test_a_failing_provider_is_recorded_and_the_other_channels_still_go_out(world, room, day):
    _contact(world, "member", email="lan@example.test", phone="+84901234567")
    _put(world, "booking.confirmed", "email", EMAIL)
    _put(world, "booking.confirmed", "sms", SMS)
    SMS_DOWN["on"] = True
    book(world, room["id"], local(day, 9), local(day, 10))
    events.relay_batch()
    assert len(mail.outbox) == 1
    rows = world.client("owner").get("/api/v1/notification-deliveries", {"status": "failed"})
    [failed] = rows.json()["data"]
    assert (failed["channel"], failed["detail"]) == ("sms", "provider unreachable")


def test_when_every_send_fails_the_event_is_retried(world, room, day):
    _contact(world, "member", phone="+84901234567")
    _put(world, "booking.confirmed", "sms", SMS)
    SMS_DOWN["on"] = True
    book(world, room["id"], local(day, 9), local(day, 10))
    events.relay_batch()
    assert NotificationDelivery.objects.count() == 0  # rolled back with the failed subscriber
    SMS_DOWN["on"] = False
    from kernel.models import ScheduledJob  # noqa: F401
    from modules.events.models import Outbox

    Outbox.objects.filter(published_at=None).update(available_at="2000-01-01T00:00:00Z")
    events.relay_batch()
    assert len(SENT) == 1


def test_credit_events_notify_the_member(world):
    _contact(world, "member", phone="+84901234567")
    _put(world, "credits.purchased", "sms", {"body": "+{{credits}} credits, balance {{balance}}"})
    world.client("admin").post(
        "/api/v1/credits/grants",
        {"memberId": str(world.membership_id("member")), "credits": 10, "kind": "purchase"},
        format="json",
        HTTP_IDEMPOTENCY_KEY="n-1",
    )
    events.relay_batch()
    assert [s["body"] for s in SENT] == ["+10 credits, balance 10"]


def test_template_rules(world):
    assert _put(world, "booking.exploded", "email", EMAIL).status_code == 422
    assert _put(world, "booking.confirmed", "pigeon", SMS).status_code == 422
    assert _put(world, "booking.confirmed", "email", {"body": "x"}).status_code == 422  # no subject
    assert _put(world, "booking.confirmed", "sms", {**SMS, "subject": "x"}).status_code == 422
    assert _put(world, "booking.confirmed", "zalo_zns", {"body": "x"}).status_code == 422
    assert _put(world, "booking.confirmed", "sms", {"body": "x" * 481}).status_code == 422
    unknown = _put(world, "booking.confirmed", "sms", {"body": "{{password}}"})
    assert unknown.status_code == 422
    assert "password" in unknown.json()["errors"][0]["message"]
    # Saving again replaces the template.
    first = _put(world, "booking.confirmed", "sms", SMS).json()
    second = _put(world, "booking.confirmed", "sms", {"body": "{{bookingCode}}"}).json()
    assert second["id"] == first["id"] and second["body"] == "{{bookingCode}}"
    listed = world.client("owner").get("/api/v1/notification-templates").json()["data"]
    assert len(listed) == 1


def test_deleting_a_template_switches_the_channel_off(world, room, day):
    _contact(world, "member", phone="+84901234567")
    _put(world, "booking.confirmed", "sms", SMS)
    gone = world.client("owner").delete("/api/v1/notification-templates/booking.confirmed/sms")
    assert gone.status_code == 204
    assert (
        world.client("owner").delete("/api/v1/notification-templates/booking.confirmed/sms")
    ).status_code == 404
    book(world, room["id"], local(day, 9), local(day, 10))
    events.relay_batch()
    assert SENT == []


def test_only_managers_touch_templates_and_tenants_are_separate(world, world_b):
    assert _put(world, "booking.confirmed", "sms", SMS, role="member").status_code == 403
    assert _put(world, "booking.confirmed", "sms", SMS, role="staff").status_code == 403
    assert world.client("staff").get("/api/v1/notification-templates").status_code == 403
    assert world.client("member").get("/api/v1/notification-deliveries").status_code == 403
    _put(world, "booking.confirmed", "sms", SMS)
    assert world_b.client("owner").get("/api/v1/notification-templates").json()["data"] == []
    assert (
        world_b.client("owner").delete("/api/v1/notification-templates/booking.confirmed/sms")
    ).status_code == 404
