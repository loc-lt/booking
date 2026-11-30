"""A ready-to-use tenant for demos, manual testing and the Postman scenario.

    python manage.py seed_demo                  # full demo: sites, types, resources, rules
    python manage.py seed_demo --bare --json    # tenant, roles, one site, people; JSON out
    python manage.py seed_demo --tenant-id 0193f4c1-0000-7000-8000-000000000002

People, one per way of holding a role: owner (Minh Anh), admin (Bảo), staff (Hà, front desk
at the first site only), staffall (Nam, staff on every site), lan and tuan (members), guest
(Khách). Each signs in with email <slug>-<who>@<email-domain> (default demo.test; the slug keeps
emails unique across tenants because users are shared) and one password for the whole tenant
(POST /auth/login): random by default, or fixed with --password (DEBUG only, for demos and
manual tests). With DEBUG on, a 12-hour dev token per person is printed too (sub =
<slug>-<who>; never in production).

--with-tenant-b adds a second tenant "<slug>-b" (one site, its owner) and one person, multi
(Đa công ty), who is a member of both, so tenant isolation and the FE tenant picker can be
tested. This is the one seeding command: dev.py seed and docs/postman/setup_env.py both call it.

Everything goes through the same service functions as the API, so the demo data obeys the
same checks, versions and events as data made by hand.
"""

import json
import re
import secrets
from datetime import time
from typing import Any
from uuid import UUID

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from kernel.devtokens import NotInDebug, mint
from kernel.tenant_context import activate_tenant
from modules.availability import service as availability
from modules.identity import service as identity
from modules.resources import service as resources
from modules.rules import service as rules
from modules.tenancy import service as tenancy
from modules.tenancy.models import Tenant
from modules.users import service as users

TZ = "Asia/Ho_Chi_Minh"

PEOPLE = [
    # who, display name, role, site index (None = whole tenant)
    ("owner", "Minh Anh", "owner", None),
    ("admin", "Bảo (quản trị)", "admin", None),
    ("staff", "Hà (lễ tân)", "staff", 0),
    ("staffall", "Nam (nhân viên)", "staff", None),
    ("lan", "Lan", "member", None),
    ("tuan", "Tuấn", "member", None),
    ("guest", "Khách", "guest", None),
]
# Only with --with-tenant-b: the same user is a member in tenant A and an admin in tenant B.
MULTI = ("multi", "Đa công ty")
DOMAIN = re.compile(r"[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*\.[a-z]{2,}")

# Check-in opens 30 minutes ahead: a demo can always book "the next slot" and check in.
CHECK_IN = {"required": True, "opensMinutesBefore": 30, "noShowAfterMinutes": 15}

TYPES: list[dict[str, Any]] = [
    {
        "key": "meeting_room",
        "label": "Phòng họp",
        "slot": 30,
        "fields": [
            {
                "key": "seats",
                "label": "Số ghế",
                "type": "integer",
                "validation": {"min": 1, "max": 50},
            },
            {"key": "has_tv", "label": "Có TV", "type": "boolean"},
            {
                "key": "attendee_count",
                "label": "Số người tham dự",
                "type": "integer",
                "scope": "booking",
                "required": True,
                "validation": {"min": 1, "max": 50},
            },
            {
                "key": "purpose",
                "label": "Mục đích",
                "type": "select",
                "scope": "booking",
                "options": [
                    {"value": "meeting", "label": "Họp nội bộ"},
                    {"value": "client", "label": "Gặp khách hàng"},
                    {"value": "interview", "label": "Phỏng vấn"},
                ],
            },
        ],
        "flow": {
            "confirmation": "instant",
            "checkIn": CHECK_IN,
            "cancellation": {"allowedUntilMinutesBefore": 60},
            "limits": {"maxDurationMinutes": 240},
        },
        "resources": [
            ("Phòng Sài Gòn", 0, {"seats": 8, "has_tv": True}),
            ("Phòng Hà Nội", 0, {"seats": 4, "has_tv": False}),
            ("Phòng Hoàn Kiếm", 1, {"seats": 6, "has_tv": True}),
        ],
    },
    {
        "key": "hot_desk",
        "label": "Bàn linh hoạt",
        "slot": 60,
        "fields": [],
        "flow": {
            "confirmation": "instant",
            # Opens 60 min ahead: the demo books the next whole hour and checks in.
            "checkIn": {"required": False, "opensMinutesBefore": 60, "noShowAfterMinutes": 15},
            "cancellation": {"allowedUntilMinutesBefore": 0},
        },
        "resources": [("Bàn 01", 0, {}), ("Bàn 02", 0, {}), ("Bàn 01 HN", 1, {})],
    },
    {
        "key": "event_hall",
        "label": "Hội trường",
        "slot": 60,
        "fields": [],
        "flow": {
            "confirmation": "approval",
            "checkIn": CHECK_IN,
            "cancellation": {"allowedUntilMinutesBefore": 0},
            "payment": {
                "mode": "upfront",
                "amountMinor": 500000,
                "per": "hour",
                "holdMinutes": 15,
                "refundRules": [
                    {"minutesBefore": 2880, "percent": 100},
                    {"minutesBefore": 0, "percent": 50},
                ],
            },
        },
        "resources": [("Hội trường lớn", 0, {})],
    },
]


def _rules(site_id: UUID, type_ids: dict[str, str]) -> list[dict[str, Any]]:
    return [
        {
            "id": "guests-max-2h",
            "label": "Khách vãng lai đặt tối đa 2 giờ",
            "scope": {"resourceTypeId": type_ids["meeting_room"]},
            "priority": 10,
            "when": {"in": ["guest", {"var": "user.roles"}]},
            "consequence": "deny",
            "limit": {"type": "max_duration", "minutes": 120},
            "enabled": True,
        },
        {
            "id": "members-3-per-day",
            "label": "Mỗi thành viên tối đa 3 lượt mỗi ngày",
            "when": {"in": ["member", {"var": "user.roles"}]},
            "consequence": "deny",
            "limit": {"type": "quota", "per": "day", "maxBookings": 3},
            "enabled": True,
        },
        {
            "id": "q1-long-needs-approval",
            "label": "Ở Quận 1, đặt trên 3 giờ cần duyệt",
            "scope": {"siteId": str(site_id)},
            "when": {">": [{"var": "booking.durationMinutes"}, 180]},
            "consequence": "require_approval",
            "enabled": True,
        },
    ]


class Command(BaseCommand):
    help = "Create a demo tenant with sites, resource types, resources, rules and people."

    def add_arguments(self, parser: Any) -> None:
        parser.add_argument("--tenant-id", type=UUID, default=None)
        parser.add_argument("--slug", default=None)
        parser.add_argument("--bare", action="store_true", help="No types, resources or rules")
        parser.add_argument("--json", action="store_true", help="Print one JSON object")
        parser.add_argument(
            "--password", default=None, help="Fixed password for everyone (DEBUG only)"
        )
        parser.add_argument(
            "--email-domain",
            default="demo.test",
            help="Domain of every e-mail: <slug>-<who>@<domain> (default demo.test)",
        )
        parser.add_argument(
            "--with-tenant-b",
            action="store_true",
            help="Also create tenant '<slug>-b' and a person who belongs to both",
        )

    @transaction.atomic
    def handle(self, *args: Any, **o: Any) -> None:
        if o["password"] and not settings.DEBUG:
            raise CommandError("--password only runs with DJANGO_DEBUG=true.")
        domain = o["email_domain"].lower()
        if not DOMAIN.fullmatch(domain):
            raise CommandError(f"--email-domain {o['email_domain']!r} is not a valid domain.")
        slug = o["slug"] or f"demo-{secrets.token_hex(3)}"
        taken = [s for s in (slug, f"{slug}-b" if o["with_tenant_b"] else "") if s]
        if Tenant.objects.filter(slug__in=taken).exists():
            raise CommandError(
                f"A tenant with slug {slug!r} (or {slug + '-b'!r}) already exists. "
                "Pick another --slug, or run `python scripts/dev.py reset` to start clean."
            )
        tenant = tenancy.create_tenant(
            slug=slug, name=f"The Rise demo ({slug})", timezone_name=TZ, tenant_id=o["tenant_id"]
        )
        activate_tenant(tenant.id)
        users.bootstrap_roles(tenant_id=tenant.id)
        sites = [
            resources.create_location(
                tenant_id=tenant.id,
                code="q1",
                name="The Rise Quận 1",
                timezone_name=TZ,
                address={"city": "Hồ Chí Minh"},
            ),
        ]
        if not o["bare"]:
            sites.append(
                resources.create_location(
                    tenant_id=tenant.id,
                    code="hn",
                    name="The Rise Hà Nội",
                    timezone_name=TZ,
                    address={"city": "Hà Nội"},
                )
            )
        for site in sites:
            availability.set_weekly_hours(
                tenant_id=tenant.id,
                location_id=site.id,
                hours={d: [(time(6), time(23))] for d in range(7)},
            )
        # One random password for every person of this demo tenant, printed below: they can
        # sign in with POST /auth/login (email <slug>-<who>@<domain>).
        password = o["password"] or f"Demo-{secrets.token_urlsafe(9)}"
        people: dict[str, dict[str, str]] = {}
        for who, name, role, site_index in PEOPLE:
            sub = f"{slug}-{who}"
            user = users.get_or_create_user(
                issuer=settings.JWT["ISSUER"], subject=sub, email=f"{sub}@{domain}", name=name
            )
            membership = users.add_member(
                tenant_id=tenant.id,
                user_id=user.id,
                role_code=role,
                location_id=sites[site_index].id if site_index is not None else None,
                display_name=name,
            )
            identity.set_password(user, password)
            people[who] = {
                "sub": sub,
                "email": f"{sub}@{domain}",
                "memberId": str(membership.id),
                "role": role,
            }

        out: dict[str, Any] = {
            "tenantId": str(tenant.id),
            "slug": slug,
            "sites": {s.code: str(s.id) for s in sites},
            "people": people,
            "password": password,
            "resourceTypes": {},
            "resources": {},
        }
        if not o["bare"]:
            owner = UUID(people["owner"]["memberId"])
            for spec in TYPES:
                rt = resources.create_resource_type(
                    tenant_id=tenant.id,
                    key=spec["key"],
                    label=spec["label"],
                    fields=spec["fields"],
                    flow_config=spec["flow"],
                    membership_id=owner,
                    slot_minutes=spec["slot"],
                )
                out["resourceTypes"][spec["key"]] = str(rt.id)
                for label, site_index, values in spec["resources"]:
                    r = resources.create_resource(
                        tenant_id=tenant.id,
                        resource_type_id=rt.id,
                        location_id=sites[site_index].id,
                        label=label,
                        custom_field_values=values,
                        membership_id=owner,
                    )
                    out["resources"][label] = str(r.id)
            published = rules.publish(
                tenant_id=tenant.id,
                base_version=0,
                rules=_rules(sites[0].id, out["resourceTypes"]),
                note="Demo rules",
                membership_id=owner,
                site_exists=lambda v: True,
                type_exists=lambda v: True,
                resource_exists=lambda v: True,
                priced=lambda k, v: True,
            )
            out["ruleSetVersion"] = published.version

        if o["with_tenant_b"]:
            out["tenantB"] = self._tenant_b(tenant.id, slug, password, domain, people)

        try:
            everyone = [*people.values(), *out.get("tenantB", {}).get("people", {}).values()]
            for person in everyone:
                person["token"] = mint(person["sub"], email=person["email"])
            out["tokensValidHours"] = 12
        except NotInDebug:
            out["tokens"] = "Run with DJANGO_DEBUG=true (app.settings.local) to print tokens."

        if o["json"]:
            self.stdout.write(json.dumps(out, indent=2))
            return
        self._print(out, slug, password)

    def _tenant_b(
        self, tenant_a: UUID, slug: str, password: str, domain: str, people: dict[str, Any]
    ) -> dict[str, Any]:
        """Tenant B: one site, its owner, and `multi` (member of A, admin of B)."""
        slug_b = f"{slug}-b"
        tenant_b = tenancy.create_tenant(
            slug=slug_b, name=f"The Rise demo ({slug_b})", timezone_name=TZ
        )
        activate_tenant(tenant_b.id)
        users.bootstrap_roles(tenant_id=tenant_b.id)
        site_b = resources.create_location(
            tenant_id=tenant_b.id,
            code="q1",
            name="The Rise Quận 1 (B)",
            timezone_name=TZ,
            address={"city": "Hồ Chí Minh"},
        )
        availability.set_weekly_hours(
            tenant_id=tenant_b.id,
            location_id=site_b.id,
            hours={d: [(time(6), time(23))] for d in range(7)},
        )
        issuer = settings.JWT["ISSUER"]
        owner_sub = f"{slug_b}-owner"
        owner = users.get_or_create_user(
            issuer=issuer, subject=owner_sub, email=f"{owner_sub}@{domain}", name="Chủ B"
        )
        owner_member = users.add_member(
            tenant_id=tenant_b.id, user_id=owner.id, role_code="owner", display_name="Chủ B"
        )
        identity.set_password(owner, password)
        multi_sub = f"{slug}-{MULTI[0]}"
        multi = users.get_or_create_user(
            issuer=issuer, subject=multi_sub, email=f"{multi_sub}@{domain}", name=MULTI[1]
        )
        multi_b = users.add_member(
            tenant_id=tenant_b.id,
            user_id=multi.id,
            role_code="admin",
            display_name=MULTI[1],
        )
        activate_tenant(tenant_a)
        multi_a = users.add_member(
            tenant_id=tenant_a, user_id=multi.id, role_code="member", display_name=MULTI[1]
        )
        identity.set_password(multi, password)
        people[MULTI[0]] = {
            "sub": multi_sub,
            "email": f"{multi_sub}@{domain}",
            "memberId": str(multi_a.id),
            "role": "member",
        }
        return {
            "tenantId": str(tenant_b.id),
            "slug": slug_b,
            "sites": {"q1": str(site_b.id)},
            "multiMemberId": str(multi_b.id),
            "people": {
                "owner": {
                    "sub": owner_sub,
                    "email": f"{owner_sub}@{domain}",
                    "memberId": str(owner_member.id),
                    "role": "owner",
                }
            },
        }

    def _print(self, out: dict[str, Any], slug: str, password: str) -> None:
        people = out["people"]
        self.stdout.write(f"tenantId   {out['tenantId']}  ({slug})")
        for code, sid in out["sites"].items():
            self.stdout.write(f"site {code:<5} {sid}")
        for key, tid in out["resourceTypes"].items():
            self.stdout.write(f"type {key:<13} {tid}")
        for label, rid in out["resources"].items():
            self.stdout.write(f"resource {label:<16} {rid}")
        self.stdout.write(f"password   {password}   (same for everyone below; POST /auth/login)")
        for who, person in people.items():
            self.stdout.write(
                f"{who:<9} {person['role']:<7} {person['email']:<36} memberId {person['memberId']}"
            )
            if "token" in person:
                self.stdout.write(f"          token {person['token']}")
        b = out.get("tenantB")
        if b:
            self.stdout.write(f"tenantId   {b['tenantId']}  ({b['slug']})")
            self.stdout.write(f"site q1    {b['sites']['q1']}")
            for who, person in b["people"].items():
                self.stdout.write(f"{who:<9} {person['role']:<7} {person['email']:<36} (tenant B)")
            self.stdout.write(f"multi is also admin of tenant B (memberId {b['multiMemberId']})")
