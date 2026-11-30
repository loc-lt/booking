"""The declarative dataset is exercised through real API views, never direct row inserts."""

import importlib.util
import json
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[3]
MODULE = importlib.util.spec_from_file_location("seed_dataset", ROOT / "scripts/seed-dataset.py")
assert MODULE and MODULE.loader
seed = importlib.util.module_from_spec(MODULE)
MODULE.loader.exec_module(seed)
SOURCE = ROOT / "seeds/lotus-commons/dataset.json"


def test_template_references_and_dates():
    spec = {"id": "test", "timezone": "Asia/Ho_Chi_Minh"}
    seeder = seed.Seeder(spec, lambda *args: None, start_date=seed.date(2026, 11, 30))
    seeder.rows["first"] = {"id": "resource", "version": 3}
    assert seeder.resolve({"$ref": "first"}) == "resource"
    assert seeder.resolve({"$ref": "first.version"}) == 3
    assert seeder.resolve({"$time": [1, "09:00"]}) == "2026-12-01T09:00:00+07:00"
    assert list(seed.records([{"repeat": 2, "ref": "item_{n:03}"}])) == [
        {"repeat": 2, "ref": "item_001"},
        {"repeat": 2, "ref": "item_002"},
    ]
    with pytest.raises(seed.SeedError, match="Unresolved reference"):
        seeder.resolve({"$ref": "missing"})


def test_resume_configuration_and_preserve_preexisting_records():
    rows = [{"id": "existing", "name": "Keep"}]
    calls = []
    fail_once = True

    def api(method, path, body=None, headers=None):
        nonlocal fail_once
        calls.append((method, path))
        if method == "GET":
            return {"data": rows.copy(), "nextCursor": None}
        if method == "POST":
            row = {"id": "new", **body}
            rows.append(row)
            return row
        if fail_once:
            fail_once = False
            raise seed.SeedError("Interrupted")
        return {"id": "new", "name": "Configured"}

    spec = {
        "id": "test",
        "timezone": "Asia/Ho_Chi_Minh",
        "records": [
            {
                "ref": name,
                "collection": "/things",
                "body": {"name": name},
                "identity": {"name": name},
                "after": [
                    {
                        "name": "configure",
                        "method": "PATCH",
                        "path": "/things/{" + name + "}",
                        "body": {"configured": True},
                    },
                ],
            }
            for name in ("Keep", "New")
        ],
    }
    state = {}
    with pytest.raises(seed.SeedError, match="Interrupted"):
        seed.Seeder(spec, api, state).run()
    seed.Seeder(spec, api, state).run()
    before = len(calls)
    result = seed.Seeder(spec, api, state).run()
    assert len(rows) == 2
    assert result["created"] == {}
    assert all(method == "GET" for method, _ in calls[before:])
    assert ("PATCH", "/things/existing") not in calls
    assert calls.count(("PATCH", "/things/new")) == 2


@pytest.mark.django_db
def test_full_dataset_applies_to_real_api_and_exposes_pricing_gap(world):
    client = world.client()

    def api(method, path, body=None, headers=None):
        response = getattr(client, method.lower())(
            "/api/v1" + path,
            data=body,
            format="json",
            **{
                "HTTP_" + key.upper().replace("-", "_"): value
                for key, value in (headers or {}).items()
            },
        )
        assert response.status_code < 400, (method, path, response.json())
        return response.json() if response.content else None

    spec, state = json.loads(SOURCE.read_text()), {}
    seeder = seed.Seeder(spec, api, state, profile="backend")
    first = seeder.run()
    ids = first["ids"]
    assert first["created"]["/resources"] == 291
    assert first["created"]["/extras"] == 29
    assert first["created"]["/booking-forms"] == 10
    assert "exception_network" in first["skipped"]
    assert "booking_room_bundle" in first["skipped"]
    second = seed.Seeder(spec, api, state, profile="backend").run()
    assert second["created"] == {}
    assert second["ids"] == ids

    request = {
        "resourceId": ids["meeting_small_001"],
        "start": seeder.resolve({"$time": [7, "10:00"]}),
        "end": seeder.resolve({"$time": [7, "11:00"]}),
        "customFieldValues": {"purpose": "client_meeting", "attendees": 4},
    }
    grant = client.put(
        f"/api/v1/members/{world.membership_id('staff')}/roles",
        {"roles": [{"role": "staff", "siteId": ids["site"]}]},
        format="json",
    )
    assert grant.status_code == 200, grant.json()
    staff = world.client("staff")
    free = staff.post("/api/v1/bookings/preview", request, format="json")
    assert free.status_code == 200, free.json()
    assert free.json()["price"]["amountMinor"] == 0
    paid = world.client("guest").post("/api/v1/bookings/preview", request, format="json")
    assert paid.status_code == 200, paid.json()
    assert paid.json()["price"]["amountMinor"] == 200000

    request["extras"] = [{"extraId": ids["extra_projector_a"], "quantity": 1}]
    internal = staff.post("/api/v1/bookings/preview", request, format="json")
    assert internal.status_code == 200, internal.json()
    # Explicitly document the missing per-role extra pricing: free room, nonzero extra quote.
    assert internal.json()["price"]["amountMinor"] == 180000

    invalid = {**request, "customFieldValues": {"purpose": "client_meeting", "attendees": 20}}
    denied = world.client("guest").post("/api/v1/bookings/preview", invalid, format="json")
    assert denied.status_code == 200, denied.json()
    assert denied.json()["allowed"] is False
