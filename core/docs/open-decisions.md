# Open decisions

Choices the code makes that the shared docs do not yet record, or contradict. Each needs the
owner named in the root `CLAUDE.md` ("Who approves doc changes"); until then the code is the
proposal and this page is its record. When one is approved: update the shared doc, add the
`docs/decisions.md` entry, and remove the row here.

| # | Decision in the code | Changes which shared doc | Approver |
| --- | --- | --- | --- |
| 1 | **D-002: Django + DRF instead of Flask + SQLAlchemy + Alembic.** Migrations are Django's, run by the `migrate` container and the deploy job (`python manage.py migrate`). | `docs/backend.md` (already rewritten for Django), `docs/architecture.md` ("Stack") | Lead + one backend engineer; CI already adapted |
| 2 | **The database stores the contract's nine booking statuses** (`confirmed`, `awaiting_payment`, …), not the seven of `booking_core_mvp.dbml`; `create_target` was dropped from the policy body. | Team database doc (notes folder); `docs/backend.md` table list | Backend engineers |
| 3 | **Policy body keys** `cancel_allowed_until_seconds` and the contract's `flowConfig.limits`, `buffers`, `payment` sections (`price` → `{amount_minor, per}`, `refund_rules` → `[{before_seconds, percent}]`). | `docs/domain/configuration.md`, `docs/examples/flow-config.json`, `payment-policy.json` | Lead + frontend + backend |
| 4 | **A confirmed booking whose policy needs no check-in completes at its end** (`AUTO_COMPLETE`, move `confirmed → completed`, timer only). | `docs/domain/booking.md` ("Allowed moves") | Lead |
| 5 | **No RLS on `scheduled_jobs`, `outbox`, `processed_events`**: the worker scans across tenants and runs each item inside its tenant; only code writes them; `GET /events` filters by tenant explicitly. | `docs/backend.md` ("Data and tenancy") | Backend engineers |
| 6 | **`users.email` is nullable** (guests may give none). Invitations create a placeholder user (`auth_subject = invite|<email>`) that the emailed link or a verified external token claims. | `docs/backend.md` ("Auth") | Backend engineers |
| 7 | **Members' cancellation deadline does not bind staff** (`booking.cancel_any`); staff cancellations refund 100%. | `docs/domain/booking.md` | Lead |
| 8 | **Rules are stored as immutable snapshots in `rule_set_versions`** (one table outside the 24), no drafts. | `docs/domain/rules.md`, `docs/domain/configuration.md` ("Draft") | Lead |
| 9 | **System roles take their permissions from code** (`users/constants.py`), not from `role_permissions`, and cannot be edited through the API. | `docs/backend.md` ("Auth", roles) | Backend engineers |
| 10 | **New events**: `member.invited|joined|disabled|enabled|roles_changed`, `payment.session_created|paid|failed|expired|reconciliation_needed`, `refund.requested|succeeded`; resource status changes use `resource.updated`. | `docs/domain/events.md` ("Event catalogue") | Lead |
| 11 | **Webhook path `/webhooks/payments/{gateway}/tenants/{tenantId}`**: the one place the tenant comes from the URL; mock gateway only, HMAC-SHA256 with `PAYMENT_WEBHOOK_SECRET`. | `docs/api.md` ("Tenant: never from URL" needs the exception), `docs/domain/booking.md` ("Payment") | Lead + frontend + backend |
| 12 | **The contract grew from 16 to 69 operations**, additively. Needs the frontend's `pnpm gen` and one frontend + one backend + lead approval per `docs/api.md`. | `contracts/openapi.yaml` (done), generated client (frontend) | Lead + both roles |
| 13 | **D-003: the core signs people in** (`modules/identity`, `/auth/*`, three tables without RLS). Proposed in `docs/decisions.md`; `docs/backend.md` "Auth" already rewritten. HS256 now; RS256 + JWKS before products verify tokens themselves. | `docs/architecture.md` ("Auth" row, "How products use the core"), `docs/operations.md` ("Outside services"), `docs/glossary.md` ("Guest") | Lead |
| 14 | **Two non-atomic views** (`/auth/login`, `/auth/refresh`) commit before answering 401, so the failed-login counter and the revocation of a reused token survive. | `docs/backend.md` ("Backend rules": one transaction per request) | Backend engineers |
| 15 | **Refunds are recorded by whoever has `payment.refund`**; the `staff` system role has `payment.mark_paid` but not `payment.refund`, so the desk cannot settle a cash refund. Either give `staff` the permission or keep it for owners/admins. | `docs/backend.md` (roles), `users/constants.py` | Backend engineers, product owner |
| 16 | **Second rule shape** (FE drift report pass 2, adopted 12 Nov): `consequence` (`deny`, `require_approval`, `require_payment`) + optional `limit` instead of `stage` + `effect`; `label`; `scope.resourceTypeId`; `user.roles`. Kept against the proposal: the more specific scope wins for `max_duration`/`max_advance`, and `flowConfig.limits.maxDurationMinutes` stays (type-wide default, like `payment.mode`). A scoped `require_payment` without a price is rejected at publish. | `docs/domain/rules.md`, `docs/examples/rule.json`, `contracts/openapi.yaml` (done on `main`); `docs/analytics.md` `rule_published` props (frontend) | Lead + one frontend + one backend |

## Backend answers to the FE drift report (pass 2, section 02)

| Question | What the code does today | Backend's answer |
| --- | --- | --- |
| Shared capacity | Schema only: `resource_types.booking_mode` (`EXCLUSIVE` set on every type, not writable through the API), `resources.capacity`, `bookings.party_size` (not in the API), `booking_allocations` with the no-overlap guard for `EXCLUSIVE` only. `CAPACITY` is marked "after December" in `resources/models.py` | Not December. The schema was designed ahead so the feature needs no table change; availability's response shape changes when it is built, through the contract |
| Custom-field type change | Fields can be added and archived; a key is permanent; a type never changes in place. No `attribute_history` table, no dry run | Archive and recreate is the December answer. Proposed on `main`: `configuration.md` "Changing a field's type" now describes archive and recreate; conversion moves after December. Needs the lead |
| Cross-field rules (`when`/`assert`) | Not built (`config/fields.py`, layer 3: "not in the contract yet") | Proposed on `main`: cut from `configuration.md` and `examples/field-definition.json` together, after December. Needs the lead |
| Localized labels | Gone. Field `label`/`help_text` are plain text columns (migration `config/0004`); `tenants.default_locale` and `users.locale` were dropped (`tenancy/0002`, `users/0004`) | The core does not translate; languages are the frontend's job |
| `file` / `multi_file` | Kept in the `FieldType` enum, refused when a field is defined (`config/fields.py` `NOT_YET_SUPPORTED`, `VALIDATION_FAILED` on `fields[i].type`) | Console hides them; the backend refuses them too, so no client can create a field nobody can fill in. Lifted when uploads exist |

## Backend answers after merging `main` into `master` (tech-lead calls)

How each remaining disagreement with the frontend's contract was settled in code. Every one is
additive to `contracts/openapi.yaml` and keeps the frontend's names; each needs the usual
approval (lead, one frontend, one backend engineer) when the merge request is reviewed.

| Topic | Decision | Why |
| --- | --- | --- |
| Rules: one set or many rules | **Both, one truth.** The rule *set* stays the unit of versioning: every publish is an immutable snapshot, and a booking names the set it was checked against (`appliedConfig.ruleSetVersion`). `POST/PATCH/DELETE /rules` change one rule by publishing the next set. Every rule also has its own `version`, `createdAt`, `updatedAt`, stamped by comparing with the previous set. `GET /rules` returns the frontend's `RuleList` plus `ruleSetVersion` (the `baseVersion` for `PUT /rules`). | A booking must be explainable later ("which rules said no on 3 May?"). That needs whole-set snapshots. The frontend's per-rule editing needs per-rule versions. Deriving one from the other keeps a single source of truth and no second table to keep in step. |
| `maxDurationMinutes` | Stays in `flowConfig.limits` | Removing it would silently drop a limit tenants already rely on. A rule with `limit: max_duration` is the way to vary it by scope. |
| `require_payment` without a price | Rejected at publish for a resource type or resource scope; allowed for a site or the whole tenant | A tenant-wide rule is valid even if some types are free: it only switches payment on where a price exists. Rejecting it would make tenant-wide rules unusable. |
| Condition variables | Added `booking.startHour` and `booking.startsInMinutes` to the rule context. **Not built:** `usage.activeBookingStarts` (a windowed count over the next M days needs a defined shape first) | The first two are plain values of the request. The third needs a design decision, so it stays on the frontend's list. |
| `availabilityConfig` | Returned on every resource type and accepted on create and update. `slotMinutes` is the slot length; `bufferMinutes` is the gap between two bookings = the policy's `buffers.before + buffers.after` (writing it sets `after`, `before` = 0) | The frontend has one number, the backend two. The sum is what "gap between two bookings" means. |
| `selfCheckInAllowed` | `flowConfig.checkIn.selfCheckInAllowed`, default `true`. When `false` only staff with `booking.check_in_any` may check in | As the contract describes it. |
| Site `close` / `reopen` | `Site.status` gains `closed`. Closing is refused (409) while the site has upcoming or running bookings; a closed site takes no new bookings; nothing is deleted | As the contract describes it. |
| `complete` and `no-show` | Staff with `booking.check_in_any`. `complete` only from `checked_in`; `no-show` only from `confirmed`, and only once the booking has started | The timers do both in normal operation; these are the manual overrides. |
| `closedReason`, history `reason` | `GET /availability` adds `closedReason` when a `block` exception empties the day (its note, else its reason code); a history entry adds `reason` when the move carried a note (a rejection) | As the contract describes them. |
| `mark-paid` `method` | Optional, defaults to `other` | The frontend's contract does not require it. |
| CORS | `PUT` and `DELETE` allowed in the local-development middleware | Real endpoints use them (`PUT /rules`, `DELETE /rules/{id}`). |
| Payment `confirm` / `complete` modes, scoped availability exceptions by resource type (D-005), credits, `set_price`, recurring series, check-in token, SMS/Zalo (D-007..D-012) | **Not decided and not built.** | Each is a design of its own; the lead decides whether it belongs to the December scope. |

## Not decisions, but known gaps

- **Two contracts.** `main` (backend, 69 operations) and `master` (frontend, 35 operations,
  GitLab default branch) split at `6b098f7` and each changed `contracts/openapi.yaml`. The
  drift report compares the frontend's contract with the backend's design docs, not with
  `main`. One merge request has to bring them back to one contract.

- `docs/backend.md` "Contract checks: Schemathesis" and the CI job `api_contract_and_seeds`
  are stubs; the Postman scenario in the notes folder does the contract-schema checking today.
- `seeds/` (demo tenants as configuration applied through the API) is still empty; `seed_demo`
  creates demo data through service functions instead.
- Outbound webhooks, service tokens, a notifications engine and real pricing are listed in
  `docs/architecture.md` as "before the first product" and are not built
  ([The engines](../../docs/backend.md#the-engines), "What is deliberately not an engine").
- Three lifecycle moves the code allows have no scenario step yet: `awaiting_payment →
  pending_approval`, and `cancel` from `awaiting_payment` and from `pending_approval`
  (`test_lifecycle.py` covers them; the Postman scenario does not).
