"""The demo seed builds a working tenant through the same services as the API."""

import json
from io import StringIO

import pytest
from django.core.management import CommandError, call_command

from tests.conftest import client_for

pytestmark = pytest.mark.django_db

EVERY_ROLE = {
    "owner": "owner",
    "admin": "admin",
    "staff": "staff",
    "staffall": "staff",
    "lan": "member",
    "tuan": "member",
    "guest": "guest",
}


def seed(*args: str) -> dict:
    out = StringIO()
    call_command("seed_demo", "--json", *args, stdout=out)
    return json.loads(out.getvalue())


def test_seed_demo_builds_a_bookable_tenant():
    data = seed("--slug", "seedtest")
    assert set(data["resourceTypes"]) == {"meeting_room", "hot_desk", "event_hall"}
    assert data["ruleSetVersion"] == 1
    owner = client_for(data["people"]["owner"]["sub"], data["tenantId"])
    types = owner.get("/api/v1/resource-types").json()["data"]
    hall = next(t for t in types if t["key"] == "event_hall")
    assert (hall["flowConfig"]["confirmation"], hall["flowConfig"]["payment"]["mode"]) == (
        "approval",
        "upfront",
    )
    staff = client_for(data["people"]["staff"]["sub"], data["tenantId"]).get("/api/v1/me").json()
    assert staff["permissions"]["booking.approve"] == [data["sites"]["q1"]]
    assert len(owner.get("/api/v1/rules").json()["data"]) == 3


def test_every_system_role_has_a_person_and_staff_comes_in_both_scopes():
    data = seed("--bare", "--slug", "roles")
    assert {k: v["role"] for k, v in data["people"].items()} == EVERY_ROLE
    me = lambda who: (  # noqa: E731
        client_for(data["people"][who]["sub"], data["tenantId"]).get("/api/v1/me").json()
    )
    assert me("staff")["permissions"]["booking.approve"] == [data["sites"]["q1"]]
    assert me("staffall")["permissions"]["booking.approve"] == ["*"]
    assert me("admin")["permissions"]["booking.approve"] == ["*"]
    assert "booking.approve" not in me("lan")["permissions"]


def test_a_fixed_password_lets_everyone_sign_in_with_the_same_email_pattern(settings):
    settings.DEBUG = True
    data = seed("--bare", "--slug", "demofix", "--password", "Demo@2026!")
    assert data["password"] == "Demo@2026!"
    for who, person in data["people"].items():
        assert person["email"] == f"demofix-{who}@demo.test"
    login = client_for(data["people"]["lan"]["sub"], data["tenantId"])
    assert login.get("/api/v1/me").status_code == 200


def test_a_fixed_password_is_refused_when_debug_is_off(settings):
    settings.DEBUG = False
    with pytest.raises(CommandError, match="DEBUG"):
        seed("--bare", "--slug", "nodebug", "--password", "Demo@2026!")


def test_tenant_b_shares_one_person_and_isolates_the_rest():
    data = seed("--bare", "--slug", "pair", "--with-tenant-b")
    b = data["tenantB"]
    assert b["slug"] == "pair-b" and set(b["people"]) == {"owner"}
    multi = data["people"]["multi"]
    # multi is a member in A, an admin in B; nobody else of A can enter B.
    assert client_for(multi["sub"], data["tenantId"]).get("/api/v1/me").status_code == 200
    assert client_for(multi["sub"], b["tenantId"]).get("/api/v1/me").status_code == 200
    lan = client_for(data["people"]["lan"]["sub"], b["tenantId"])
    assert lan.get("/api/v1/me").status_code == 403


def test_a_taken_slug_is_a_clear_error_not_a_crash():
    seed("--bare", "--slug", "twice")
    with pytest.raises(CommandError, match="already exists"):
        seed("--bare", "--slug", "twice")


def test_the_email_domain_changes_every_address_including_tenant_b():
    data = seed("--bare", "--slug", "dom", "--email-domain", "TheRise.test", "--with-tenant-b")
    assert data["people"]["owner"]["email"] == "dom-owner@therise.test"
    assert data["people"]["multi"]["email"] == "dom-multi@therise.test"
    assert data["tenantB"]["people"]["owner"]["email"] == "dom-b-owner@therise.test"


def test_a_bad_email_domain_is_refused():
    with pytest.raises(CommandError, match="valid domain"):
        seed("--bare", "--slug", "baddom", "--email-domain", "not a domain")
