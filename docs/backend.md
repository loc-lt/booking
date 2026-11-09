# Backend guide

For anyone working in `core/`. Shared rules live in the root [CLAUDE.md](../CLAUDE.md); API rules in [api.md](api.md); domain behaviour in [domain/](domain/).

## Structure

One Flask app in `core/api/`. Each core module is a package under `core/api/modules/` (tenancy, users, resources, availability, booking, rules, pricing, config, notifications, events). The worker lives in `core/api/worker/` and runs from the same image.

Each module has:

| File | Holds |
| --- | --- |
| `api.py` | Flask blueprint: routes only, no business logic |
| `service.py` | The public interface other modules may call |
| `models.py` | SQLAlchemy models, private to the module |
| `schemas.py` | Pydantic request and response models, mirroring the contract |
| `events.py` | Events the module emits |

## Rules

- A module may import another module's `service.py` only. import-linter enforces it.
- A route parses input, calls **one** service function, and returns a response model.
- A service function runs in one transaction; any change writes its events to the outbox in that same transaction.
- Booking status changes only through `transition()`.
- Keep functions small and single-purpose; tests ship in the same merge request.
- Migrations: Alembic, run as a separate deploy step, never at app start. Backward compatible for one release: add, deploy, remove later.
- Logs: JSON to standard output, with request id and tenant id on every line.

## Libraries

| Concern | Choice |
| --- | --- |
| Database | SQLAlchemy 2, Alembic |
| Validation | Pydantic v2; `jsonschema` for custom fields |
| Rules | A JSONLogic evaluator |
| Auth | PyJWT |
| Contract checks | Schemathesis |
| Boundaries | import-linter |
| Lint and format | ruff |
| Tests | pytest |
| Serving | Gunicorn behind Caddy |

## Data and tenancy

- Every table has `tenant_id`, filtered by row-level security policies. Example: [examples/sql/tenant-isolation.sql](examples/sql/tenant-isolation.sql).
- After verifying the JWT and the user's membership in the requested tenant, the API sets the tenant for the transaction (`SET LOCAL app.tenant_id`).
- The app connects as a role that does **not** own the tables; owners bypass row-level security unless it's forced.
- Double bookings are impossible: an exclusion constraint on resource and time range rejects the second of two racing requests, and the API returns `SLOT_TAKEN`. Example: [examples/sql/no-double-booking.sql](examples/sql/no-double-booking.sql). Shared-capacity spaces use a row-locked counter instead.
- IDs are UUIDv7. Timestamps are `timestamptz`.

28 tables, grouped by what they're for (see docs/drift-report.html D16 — this replaces an earlier, smaller placeholder list that didn't match what got designed):

| Table | Holds |
| --- | --- |
| `tenants` | Slug, status, default timezone/locale/currency, settings |
| `users` | Auth subject, email, name, phone, locale, status |
| `memberships` | User ↔ tenant, status, display name, default location, custom attributes |
| `roles` | Per-tenant role codes, `is_system` |
| `role_permissions` | Role → permission code |
| `membership_roles` | A member's roles, optionally scoped to one location |
| `user_credentials` | Password hashes |
| `refresh_tokens` | Rotation chain, reuse detection |
| `auth_tokens` | Reset and invitation links, single use |
| `locations` | Code, name, IANA timezone, structured address, lat/lng, status, attributes |
| `resource_types` | Code, name, `booking_mode`, `slot_minutes`, `full_day`, localized status labels, current policy version |
| `resources` | Location, type, code, name, description, `capacity`, `status`, `attributes` |
| `availability_rules` | Weekday opening hours per location or resource, with `valid_from`/`valid_to` |
| `availability_exceptions` | A block or an extra opening over a time range, with a reason code and note |
| `policy_versions` | Versioned flow config per resource type: `DRAFT` → `PUBLISHED` → `SUPERSEDED` |
| `field_definitions` | Per-object (`object_code`) field definitions — key, type, visibility, `editable_by`, section, position, localized label/help text |
| `object_schema_versions` | The compiled JSON Schema and UI schema for one field-definition version |
| `rule_set_versions` | Versioned rule sets (not MVP scope — see D1/D1b before building against this) |
| `bookings` | ~30 columns: `status`, `during`, `party_size`, `channel`, `amount_minor`, `price_breakdown`, milestone timestamps (`confirmed_at`, `checked_in_at`, …), `cancel_reason_code`, `rescheduled_from_id` |
| `booking_allocations` | The actual slot claim: `effect` (`HOLD`/`LOCK`), `seats`, hold expiry, close reason — what makes double-booking and shared capacity both possible |
| `payments` | Status, method, amount, refunded amount, gateway refs, expiry |
| `payment_events` | Verbatim gateway callbacks, signature verified, outcome |
| `refunds` | Amount, status, reason, the refund rule that was applied |
| `outbox` | Events written in the booking's own transaction, waiting for delivery |
| `processed_events` | Per-consumer exactly-once marker |
| `scheduled_jobs` | Timers: hold expiry, no-shows, auto-complete, approval timeouts |
| `idempotency_keys` | Request hash + stored response, 48-hour TTL |
| `transition_log` | Every status change on every object (not just bookings): who, when, which policy and rule versions applied |

No hard deletes of business rows — status changes instead (e.g. `ARCHIVED`, `DISABLED`). `policy_versions`, `object_schema_versions`, `payment_events`, `processed_events` and `transition_log` are append-only.

## Auth

**The core issues and verifies its own JWTs (D-003).** There is no separate auth service: `user_credentials`, `refresh_tokens` and `auth_tokens` (see the table list above) live in the core's own database, and ten endpoints cover the whole lifecycle — register, login, refresh, logout, forgot/reset/change password, invitation accept, guest token, and the tenant list (`GET /me/tenants`).

- **Passwords:** hashed in `user_credentials`, never logged or returned. Password-strength rules apply on register, reset and change.
- **Tokens:** access + refresh pair on login. Refresh tokens rotate on every use, with reuse detection — replaying an already-used refresh token revokes the whole chain it belongs to, not just that token.
- **Reset and invitation links:** `auth_tokens`, single-use, invalidated after one use regardless of outcome.
- **Map the user:** `sub` maps to a core user, created on first sight from the token's claims (relevant for guest tokens, below).
- **Tenant and role come from the core:** the user's membership in the tenant named by `X-Tenant-Id`. One person can belong to several tenants.
- **Roles per tenant:** `owner`, `admin`, `staff`, `member`, `guest`; optionally scoped to a site.
- **Guest (no-account) booking:** `POST /auth/guest` issues a short-lived JWT (minimal claims, no password) for a person who books without registering, the same way login does for a registered sign-in. The core maps it to a core user on first sight exactly as any other token, tagged with the `guest` role. The core never has an unauthenticated path; "no account" gets its own token-issuing endpoint, not a relaxed auth requirement. `/auth/*` endpoints themselves don't need `X-Tenant-Id` — there's no tenant to check membership against yet.
- **Behind an adapter:** token issuance and verification sit behind one `AuthAdapter` class, so this stays swappable rather than becoming the architecture — see docs/decisions.md if that's ever revisited.
- **Service tokens** for product backends (after December) are JWTs with a `scope` claim.

## Engine

### `transition()`

Looks up the move in the lifecycle table ([domain/booking.md](domain/booking.md)) and raises `INVALID_TRANSITION` if it's not allowed. Then it runs the hooks for the target status (rules, payment, check-in window), which may deny with reasons. Finally it updates the status, writes a `booking_events` row and adds the event to the outbox, all in the request's transaction. The payment hook has one implementation for December: `NoPayment`.

### Rules

Evaluation follows [domain/rules.md](domain/rules.md). Published rule sets are cached per tenant and refreshed on `config.published`.

### Worker

- **Outbox delivery:** picks up undelivered events with `FOR UPDATE SKIP LOCKED`, hands each to its subscribers, and marks it delivered. Failures retry with growing delays and are parked with an alert after a set number of attempts.
- **Timers:** runs due `scheduled_jobs`, each through `transition()`.
- **Duplicates:** each subscriber records processed event ids and skips repeats.

## Testing

Tests are written together with the code, in the same merge request. Backend functions are small and fully specified, so tests are cheap and catch the costliest bugs early. Agents write them as part of the task.

| Area | Must have |
| --- | --- |
| Lifecycle | Every allowed move works; every other move raises `INVALID_TRANSITION`; each move writes history and one event |
| Rules | The shared example file passes; deny beats allow; traces are correct |
| Double booking | Two parallel requests for one slot: exactly one succeeds (real PostgreSQL) |
| Tenancy | Tenant A can't read or change tenant B's data through any endpoint |
| Auth | Expired, wrongly signed and wrong-audience tokens are rejected; non-members get `FORBIDDEN` |
| Time | Daylight-saving changes and midnight in the site's timezone |
| Contract | Responses match `openapi.yaml` (Schemathesis) |
| Worker | A duplicate event is processed once; failures retry |
| Seeds | Every seed tenant applies through the public API |
