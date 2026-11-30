"""Site-scoped inheritance, overrides and booking enforcement for service defaults."""

from django.db import connection
from django.test.utils import CaptureQueriesContext

from kernel.tenant_context import tenant_scope
from modules.resources import presenters, service
from tests.conftest import book, create_resource, create_type, local
from tests.test_booking_extras import extra


def endpoint(resource_type, site_id):
    return f"/api/v1/resource-types/{resource_type['id']}/sites/{site_id}/services"


def defaults(world, resource_type, ids, version=0, site_id=None):
    return world.client().put(
        endpoint(resource_type, site_id or world.site_id),
        {"extraIds": ids, "baseVersion": version},
        format="json",
    )


def get_resource(world, resource):
    response = world.client().get(f"/api/v1/resources/{resource['id']}")
    assert response.status_code == 200, response.json()
    return response.json()


def patch(world, resource, **body):
    response = world.client().patch(f"/api/v1/resources/{resource['id']}", body, format="json")
    assert response.status_code == 200, response.json()
    return response.json()


def test_defaults_apply_to_existing_and_future_resources_only_at_the_site(world):
    kind = create_type(world)
    existing = create_resource(world, kind["id"])
    other_site = create_resource(world, kind["id"], site_id=world.other_site_id)
    other_type = create_resource(world, create_type(world, key="other")["id"])
    snacks = extra(world)
    assert defaults(world, kind, [snacks["id"]]).json() == {
        "extraIds": [snacks["id"]],
        "version": 1,
    }
    future = create_resource(world, kind["id"], label="Future")
    for row in [existing, future]:
        resolved = get_resource(world, row)
        assert resolved["extraIds"] == resolved["inheritedExtraIds"] == [snacks["id"]]
        assert resolved["additionalExtraIds"] == []
    for row in [other_site, other_type]:
        assert get_resource(world, row)["extraIds"] == []
    assert defaults(world, kind, [], version=1).status_code == 200
    assert get_resource(world, existing)["extraIds"] == []


def test_additions_exclusions_and_reset_survive_default_changes(world):
    kind = create_type(world)
    room = create_resource(world, kind["id"])
    snacks, cleaning = extra(world), extra(world, name="Cleaning")
    # Existing per-resource assignments stay explicit additions when defaults arrive.
    patch(world, room, extraIds=[cleaning["id"]])
    assert defaults(world, kind, [snacks["id"]]).status_code == 200
    row = patch(world, room, excludedExtraIds=[snacks["id"]])
    assert row["extraIds"] == [cleaning["id"]]
    assert row["inheritedExtraIds"] == [snacks["id"]]
    assert defaults(world, kind, [], version=1).status_code == 200
    assert defaults(world, kind, [snacks["id"]], version=2).status_code == 200
    assert get_resource(world, room)["extraIds"] == [cleaning["id"]]
    row = patch(world, room, extraIds=[], excludedExtraIds=[])
    assert row["extraIds"] == [snacks["id"]]


def test_booking_uses_defaults_and_exclusions_without_changing_saved_bookings(world, day):
    kind = create_type(world)
    room = create_resource(world, kind["id"])
    snacks = extra(world)
    assert defaults(world, kind, [snacks["id"]]).status_code == 200
    selections = [{"extraId": snacks["id"], "quantity": 2}]
    response = book(world, room["id"], local(day, 9), local(day, 10), extras=selections)
    assert response.status_code == 201, response.json()
    booking = response.json()
    assert booking["totalAmountMinor"] == 5000
    patch(world, room, excludedExtraIds=[snacks["id"]])
    assert (
        book(world, room["id"], local(day, 10), local(day, 11), extras=selections).status_code
        == 422
    )
    assert defaults(world, kind, [], version=1).status_code == 200
    assert (
        world.client().get(f"/api/v1/bookings/{booking['id']}").json()["extras"]
        == booking["extras"]
    )


def test_inherited_equipment_cannot_offer_itself(world):
    kind = create_type(world)
    projector = create_resource(world, kind["id"], label="Projector")
    room = create_resource(world, kind["id"])
    equipment = extra(world, kind="resource", resourceId=projector["id"], maxQuantity=1)
    assert defaults(world, kind, [equipment["id"]]).status_code == 200
    assert get_resource(world, projector)["extraIds"] == []
    assert get_resource(world, room)["extraIds"] == [equipment["id"]]


def test_defaults_validate_scope_permissions_and_stale_versions(world, world_b):
    kind = create_type(world)
    snacks = extra(world)
    url = endpoint(kind, world.site_id)
    assert world.client().get(url).json() == {"extraIds": [], "version": 0}
    assert defaults(world, kind, [snacks["id"]]).status_code == 200
    assert defaults(world, kind, [], version=0).status_code == 409
    assert defaults(world, kind, [snacks["id"], snacks["id"]], version=1).status_code == 422
    assert defaults(world, kind, [extra(world_b)["id"]], version=1).status_code == 422
    assert defaults(world, kind, [snacks["id"]], site_id=world.other_site_id).status_code == 422
    assert world_b.client().get(url).status_code == 404
    assert (
        world_b.client().put(url, {"extraIds": [], "baseVersion": 1}, format="json").status_code
        == 404
    )
    assert (
        world.client("member")
        .put(url, {"extraIds": [], "baseVersion": 1}, format="json")
        .status_code
        == 403
    )
    assert (
        world.client("staff")
        .put(endpoint(kind, world.other_site_id), {"extraIds": [], "baseVersion": 0}, format="json")
        .status_code
        == 403
    )
    assert world.client().get(url).json() == {"extraIds": [snacks["id"]], "version": 1}


def test_inactive_assignments_are_preserved_but_not_bookable(world, day):
    kind = create_type(world)
    room = create_resource(world, kind["id"])
    snacks = extra(world, active=False)
    assert defaults(world, kind, [snacks["id"]]).status_code == 200
    patch(world, room, extraIds=[snacks["id"]])
    assert get_resource(world, room)["extraIds"] == [snacks["id"]]
    response = book(
        world,
        room["id"],
        local(day, 9),
        local(day, 10),
        extras=[{"extraId": snacks["id"], "quantity": 1}],
    )
    assert response.status_code == 422


def test_resolving_a_page_does_not_query_per_resource(world):
    kind = create_type(world)
    snacks = extra(world)
    defaults(world, kind, [snacks["id"]])
    for index in range(4):
        create_resource(world, kind["id"], label=f"Room {index}")
    with tenant_scope(world.tenant_id):
        rows = list(service.list_resources_qs())
        with CaptureQueriesContext(connection) as queries:
            result = presenters.resources_json(rows)
        assert len(queries) == 2
        assert all(row["extraIds"] == [snacks["id"]] for row in result)
