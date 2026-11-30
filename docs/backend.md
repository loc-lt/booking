# Backend guide

For anyone working in `core/`: the Django implementation of `contracts/openapi.yaml`, its
worker, its tests and its tooling. This is the one backend document. Shared rules live in the
root [CLAUDE.md](../CLAUDE.md); API rules in [api.md](api.md); domain behaviour in
[domain/](domain/). Material that is history or reference rather than rules (build history,
folder-by-folder walkthrough, endpoint-to-table map, open decisions) stays in
[core/docs/](../core/docs/) (see "Documentation map" at the end).

Read it in this order the first time: Backend rules, Getting started, Structure, One request, Backend
data and tenancy, The engines. Come back to Backend conventions and How to build a feature or an
API when you write code.

## Contents

| # | Section | What it answers | Reference page in `core/docs/` |
| --- | --- | --- | --- |
| 1 | [Backend rules](#backend-rules) and [Backend libraries](#backend-libraries) | What every backend change must respect; which tools | [build-history.md](../core/docs/build-history.md) |
| 2 | [Getting started](#getting-started) | Run it, sign in, run the checks, configure `.env` | |
| 3 | [Structure of `core/api/`](#structure-of-coreapi) | What each folder and file is for, and why it is named so | [build-walkthrough.md](../core/docs/build-walkthrough.md) |
| 4 | [One request, end to end](#one-request-end-to-end) | What happens to a request and to the worker afterwards | [api-table-map.md](../core/docs/api-table-map.md) |
| 5 | [Backend data and tenancy](#backend-data-and-tenancy) | The 32 tables, row-level security, migrations | [api-table-map.md](../core/docs/api-table-map.md) |
| 6 | [Auth](#auth) | Sign-in, tokens, roles, invitations | [open-decisions.md](../core/docs/open-decisions.md) |
| 7 | [The engines](#the-engines) | The guarantees the core gives and the test that proves each | [open-decisions.md](../core/docs/open-decisions.md) |
| 8 | [Backend conventions](#backend-conventions) | Errors, transactions, time, lint | [open-decisions.md](../core/docs/open-decisions.md) |
| 9 | [How to build a feature or an API](#how-to-build-a-feature-or-an-api) | The order of work, what each file holds, where a filter or a pagination goes, the review checklist | |
| 10 | [What the tests must cover](#what-the-tests-must-cover) | The minimum test set per area | |
| 11 | [Reading the code like a senior engineer](#reading-the-code-like-a-senior-engineer) | A guided path through the code, stop by stop | [build-walkthrough.md](../core/docs/build-walkthrough.md) |
| 12 | [Documentation map](#documentation-map) | Every page, who owns it, how to keep it true | all of the above |

## Backend rules

> Why these rules exist and how the backend was built, in order: [build-history.md](../core/docs/build-history.md).

- A module may import another module's `service.py` only. import-linter enforces it.
- A view checks the permission, parses the input, calls **one** service function, and returns a
  presenter's response. No business logic in views, serializers or presenters.
- A service function runs in one transaction; any change writes its history row and its events
  to the outbox in that same transaction.
- Booking status changes only through `transition()`.
- Keep functions small and single-purpose; tests ship in the same merge request.
- Migrations: Django, run as a separate deploy step, never at app start. Backward compatible
  for one release: add, deploy, remove later.
- Logs: JSON to standard output, with request id and tenant id on every line.
- A module's files each do one job (`views.py`, `serializers.py`, `presenters.py`,
  `service.py`); `tests/test_module_layout.py` fails the pipeline when one holds the wrong kind
  of code.

## Backend libraries

| Concern | Choice |
| --- | --- |
| Framework | Django 5.2 and Django REST framework 3.16 (serializers only for request shape) |
| Database | PostgreSQL 17 through psycopg 3, Django ORM and migrations |
| Validation | DRF serializers for requests; `jsonschema` for custom fields |
| Rules | A JSONLogic-subset evaluator written in the repository (`modules/rules/jsonlogic.py`) |
| Auth | PyJWT, Django's PBKDF2 hasher and password validators |
| Contract checks | Schemathesis (planned in CI), the Postman scenario in the notes folder |
| Boundaries | import-linter |
| Lint and format | ruff |
| Tests | pytest and pytest-django, on real PostgreSQL |
| Dependencies | uv (`pyproject.toml` and `uv.lock`) |
| Serving | Gunicorn behind Caddy; the worker is `manage.py run_worker` from the same image |

## Getting started

Run the backend, sign in, run the tests. Ten minutes on a machine with Docker Desktop,
Python 3.10 or newer (for `scripts/dev.py`) and [uv](https://docs.astral.sh/uv/) (for the
checks; `pip install uv` is enough). Commands run from the repository root (the folder with
`infra/`, `core/` and `scripts/`) unless said otherwise.

### Three commands

```bash
python scripts/dev.py up      # 1. database :55433, migrations, API :8000, worker (first run: a few minutes)
python scripts/dev.py seed    # 2. tenants demo and demo-b: 2 sites, 3 types, 7 resources, 3 rules, 8 people, one password
python scripts/dev.py docs    # 3. opens http://localhost:8000/api/docs
```

`seed` prints the e-mail of each person, `demo-owner@therise.test` and so on, all with the password
`Demo@2026!` (full list and options: [Seeding data](#seeding-data)). On the docs page, sign in
with one of them, pick the tenant, and every Swagger call carries the token and `X-Tenant-Id`
for you.

What `up` started:

| Container | Role | Reach it |
| --- | --- | --- |
| `postgres` | PostgreSQL 17, role `booking_app` without `BYPASSRLS` | `localhost:55433`, or `python scripts/dev.py psql` |
| `migrate` | Runs `manage.py migrate` once, then exits | `python scripts/dev.py logs migrate` |
| `api` | Gunicorn, production settings, 2 workers, `--reload` | `http://localhost:8000/api/healthz` |
| `worker` | `manage.py run_worker --reload`: outbox delivery and due timers | `python scripts/dev.py logs worker` |

### Edit code, see it at once (hot reload)

`dev.py` starts the stack from two files: `infra/compose.yaml` (the stack CI also starts) and
`infra/compose.dev.yaml` (local only). The second mounts `core/api` over the image's copy of
the code and turns on reloading, so saving a `.py` file restarts the API's Gunicorn workers
and the worker process within about a second; `dev.py logs api` shows `Worker reloading:
… modified`. Rebuild with `dev.py up` only when `pyproject.toml` or `uv.lock` changes (new
package). A new migration: `python scripts/dev.py manage makemigrations <module>` writes it
into the checkout through the same mount, and `python scripts/dev.py manage migrate` applies
it.

The installed packages live in `/opt/venv` inside the image, outside the mount, so mounting
the source hides nothing. Started without the override (`docker compose -f
infra/compose.yaml up`), the containers run the code baked into the image, as a server does.

### Configuration: one `.env` file

`core/api/.env` holds every local setting. The first `dev.py up` copies it from
[`core/api/.env.example`](../core/api/.env.example), which documents each variable. Three readers
use the same file:

| Reader | How |
| --- | --- |
| Django on your machine (`manage.py`, `pytest`, `runserver`) | `app/settings/__init__.py` loads it before any settings module runs; variables already in your shell win |
| Docker Compose | `scripts/dev.py` passes `--env-file core/api/.env`; `infra/compose.yaml` reads it through `${VAR:-default}` |
| You | Edit it; `dev.py up` again |

Two values are fixed in `infra/compose.yaml` and not taken from the file: containers always run
`app.settings.production`, and their database host is `postgres:5432`. Without a `.env` the
Compose defaults apply, so `docker compose -f infra/compose.yaml up` alone (CI) still works.
The file is git-ignored; servers get their own (`docs/operations.md`, "Secrets").

### Sign in from a terminal

```bash
curl -s -X POST http://localhost:8000/api/v1/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"demo-owner@therise.test","password":"Demo@2026!"}'
# -> accessToken (15 min), refreshToken (30 days, single use)

curl -s http://localhost:8000/api/v1/me/tenants -H "Authorization: Bearer <accessToken>"
# -> the tenants this person belongs to; take tenantId

curl -s http://localhost:8000/api/v1/resource-types \
  -H "Authorization: Bearer <accessToken>" -H "X-Tenant-Id: <tenantId>"
```

Every endpoint under `/api/v1` except `/auth/*`, `/me/tenants`, `/auth/password/change` and
the payment webhook needs both headers. The complete header rules are in
[One request, end to end](#one-request-end-to-end).

Other ways to get a token locally: `seed` also prints a 12-hour development token per person,
and `python scripts/dev.py token <sub> --email <email>` mints one (DEBUG only). Invitation and
password-reset e-mails are not sent; they appear in the worker and API logs, and
`python scripts/dev.py manage auth_link reset --email <email>` prints a fresh link.

### Run the checks that CI runs

Dependencies are declared in `core/api/pyproject.toml` and pinned in `core/api/uv.lock`
(committed). There is no separate virtualenv step: `check` runs every tool through
`uv run --locked`, which creates or updates `core/api/.venv` from the lock file first.
With the database container up:

```bash
python scripts/dev.py check     # ruff check, ruff format --check, lint-imports, pytest (384 tests, ~2 min)
python scripts/dev.py check -k lifecycle    # extra arguments go to pytest
```

Working inside `core/api` directly: `uv sync` (create or update `.venv`), `uv run pytest`,
`uv run python manage.py <command>`. Adding a package is `uv add <package>` (runtime) or
`uv add --dev <package>`, after asking (root `CLAUDE.md`: no new dependencies without asking),
then a row in `core/api/README.md` saying why.

Tests use `app.settings.test` and real PostgreSQL (`DATABASE_URL` from `.env`, default
`localhost:55433`); pytest-django creates and drops `test_booking_core`. They switch to a
non-superuser role when they find themselves superuser, so row-level security is really tested.

### Everything `dev.py` does

| Command | Does |
| --- | --- |
| `up` | Create `.env` if missing; `docker compose up -d --build` with the hot-reload override; wait for `/api/healthz` |
| `seed [--bare] [--slug x] [--tenant-id uuid] [--json] [--email-domain d] [--random-password] [--no-tenant-b]` | `manage.py seed_demo` inside the api container with local settings; defaults to slug `demo`, a fixed password and tenant B (see [Seeding data](#seeding-data)) |
| `token <sub> [--email e]` | A development JWT (DEBUG only) |
| `manage <command> …` | Any management command inside the container: `create_tenant`, `add_member`, `auth_link`, `migrate`, `shell` |
| `timers <tenantId>` | Make the tenant's pending timers due now, so the worker runs them |
| `logs [api\|worker\|postgres\|migrate]` | Follow container logs |
| `psql` | SQL shell as `booking_app` (row-level security applies) |
| `check` | What CI runs, through `uv run --locked` |
| `docs` | Open the docs hub |
| `down` / `reset` | Stop; or stop, delete the database volume, and start again |

### Seeding data

`seed_demo` (`modules/tenancy/management/commands/seed_demo.py`) is the **only** place that
creates demo and test tenants (D-022). It goes through the same service functions as the API.
`dev.py seed` and `docs/postman/setup_env.py` only call it, so the people below are the same
everywhere. Do not add a second seeding path; add an option to this one.

People (e-mail `<slug>-<who>@<domain>`, one password for all of them):

| `<who>` | Name | Role | Reach |
| --- | --- | --- | --- |
| `owner` | Minh Anh | `owner` | whole tenant |
| `admin` | Bảo | `admin` | whole tenant |
| `staff` | Hà (lễ tân) | `staff` | first site (`q1`) only |
| `staffall` | Nam | `staff` | every site |
| `lan`, `tuan` | Lan, Tuấn | `member` | whole tenant |
| `guest` | Khách | `guest` | whole tenant |
| `multi` | Đa công ty | `member` in A, `admin` in B | only with `--with-tenant-b` |

| Option | Does |
| --- | --- |
| *(none)* | Full demo: 2 sites, 3 resource types, 7 resources, 3 rules; slug `demo-xxxxxx`; random password |
| `--bare` | Only the tenant, system roles, site `q1` and the people (no types, resources or rules) |
| `--slug x` | Tenant slug, so the e-mails are `x-owner@<domain>`. A slug that already exists is an error |
| `--password p` | One fixed password for everyone. Only with `DJANGO_DEBUG=true`, never in production |
| `--email-domain d` | Domain of every e-mail: `<slug>-<who>@d`. Default `demo.test`; `dev.py seed` uses `therise.test`. The slug stays in the address because `users` is shared across tenants and e-mail is unique there |
| `--with-tenant-b` | Also tenant `<slug>-b` (one site, its owner `<slug>-b-owner`) and `multi`, to test tenant isolation and the tenant picker |
| `--json` | One JSON object with ids, e-mails and, in DEBUG, a 12-hour token per person |

`dev.py seed` adds `--slug demo --password Demo@2026! --email-domain therise.test --with-tenant-b` unless you pass your
own (`--random-password` and `--no-tenant-b` switch the defaults off). The first run gives
`demo-owner@therise.test` … `demo-multi@therise.test`. A second run says the slug exists; start clean
with `dev.py reset` (deletes the local database) or pass another `--slug`.

Rules: `seed_demo` writes a known password, so it **never runs in production**; a production
tenant is made by a separate `bootstrap_tenant` command that is not built yet and needs its own
decision. The system roles' permissions are in code (`modules/users/constants.py`), so
`role_permissions` is empty for them. There is no API to create a tenant, only the platform
commands `create_tenant` and `seed_demo`.

### Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| `error during connect … dockerDesktopLinuxEngine` | Docker Desktop is not running. Start it and run `dev.py up` again |
| `pytest` fails with `connection timeout expired` | The database container is down: `docker compose -f infra/compose.yaml up -d postgres` |
| `401 UNAUTHENTICATED` on every call | Token expired (15 min) or signed with another `JWT_SECRET` than the API's. Sign in again; after editing `JWT_SECRET` in `.env`, `dev.py up` |
| `403 FORBIDDEN` | The person is not an active member of the tenant in `X-Tenant-Id`, or lacks the permission; `GET /me/tenants` lists their tenants |
| `422 VALIDATION_FAILED` with field `X-Tenant-Id` | The header is missing or not a UUID |
| Code change not visible | Started without `dev.py`? Only `infra/compose.dev.yaml` mounts the source; use `dev.py up`. A new package needs a rebuild: `dev.py up` again |
| Reload loops or a container exits after an edit | The edited file has a syntax or import error: `dev.py logs api` shows it; fix and save again |
| `uv is not on PATH` | `pip install uv`, then `dev.py check` again |
| Port 55433 or 8000 busy | Change `POSTGRES_HOST_PORT` in `.env` (and `DATABASE_URL` with it), or stop the other process |

### The scenario that proves the API

The team's notes folder next to this repository holds a Postman collection that calls all 69
operations in 198 requests and checks every response against the contract's schema:

```bash
python ../docs/postman/setup_env.py        # fresh tenants, tokens and links for one run
postman collection run ../docs/postman/booking-core-mvp.postman_collection.json \
  -e ../docs/postman/local.postman_environment.json
# expected: requests 198, failed 0; assertions 649, failed 0
```

[api-table-map.md](../core/docs/api-table-map.md) is generated from a traced run of that scenario.

## Structure of `core/api/`

> The same tree told phase by phase, with the reason each file was created at that point: [build-walkthrough.md](../core/docs/build-walkthrough.md).

`core/api/` is one Django project that builds into one image, started two ways: Gunicorn
(the API) and `manage.py run_worker` (the worker). It has four Python packages and a test
folder. The rule that shapes everything: **a module may import another module only through
its `service.py`, and the kernel imports no module.** `import-linter` (`pyproject.toml`)
fails the pipeline otherwise.

```text
core/api/
├── manage.py                 Django entry point (DJANGO_SETTINGS_MODULE from .env, default app.settings.local)
├── .env.example              every variable, documented; copy to .env (git-ignored)
├── pyproject.toml            dependencies (runtime + dev group), ruff rules, pytest settings, the two import contracts
├── uv.lock                   exact versions of every package, generated by uv, committed
├── .python-version           3.12: the Python uv uses, same as the image
├── Dockerfile                python:3.12-slim + uv, packages in /opt/venv, non-root user, CMD gunicorn; the worker overrides CMD
├── .dockerignore             keeps .venv, tests and .env out of the image
├── README.md                 the short entry page
├── app/                      the Django project: settings, URL root, the docs pages
├── kernel/                   what every module shares; depends on no module
├── modules/                  one Django app per bounded context, twelve of them
├── worker/                   a Django app holding only the run_worker command
└── tests/                    everything CI runs, cross-module, over HTTP, on real PostgreSQL
```

### Why these names

| Name | Why, and what it is not |
| --- | --- |
| `app` | The Django "project" package, the same role as `paihong_apis/app/`: settings, root `urls.py`, `wsgi.py`. Nothing business-related lives here. |
| `kernel` | Code every module stands on: tenancy, auth, errors, pagination, timers, idempotency, migration helpers. Not called `core` because the repository already has `core/` and the docs use "the core" for the whole product; not called `common` or `utils` because it is a layer with a rule (imports nothing above it), not a drawer. |
| `modules` | Matches the module list of `docs/architecture.md`. Each is a Django app with its own tables and migrations, so "a module owns its data" is literal: a model class lives in exactly one app. Nothing like `paihong_apis/core/models.py` with every model together. |
| `worker` | A Django app so it can hold a management command and be in `INSTALLED_APPS`; it owns no tables. One command, not two (`relay_outbox`, `run_jobs` were planned), because both loops share one poll cycle and one container. |
| `tests` at the top, not per module | Almost every test goes through HTTP and touches several modules (a booking test needs a tenant, a user, a site, a type, a resource). One `conftest.py` with the fixtures that build that world serves them all. |
| `service.py` | The one public door of a module. The name is deliberate: other modules call *services*, never models, selectors or views of another module. |
| `000N_db_rules.py` migrations | The hand-written SQL that Django cannot express: row-level security, composite same-tenant foreign keys, CHECK constraints, the exclusion constraint. Kept apart from the generated `0001_initial.py` so they are easy to find and review. |

### `app/`

| File | Does |
| --- | --- |
| `settings/__init__.py` | Loads `core/api/.env` into the environment (standard library, no interpolation) before any settings module runs. Shell variables win. |
| `settings/base.py` | Everything shared: `env()` helpers, `database_from_url()` with `ATOMIC_REQUESTS=True` (one request = one transaction, so `SET LOCAL app.tenant_id` lives exactly as long as the request), `INSTALLED_APPS`, the middleware list, `REST_FRAMEWORK` (our authentication class, our exception handler, ISO 8601 dates, throttle rate for `/auth/*`), the `JWT`, `WORKER`, `AUTH`, `EMAIL_*` groups, password validators, JSON logging. `USE_TZ = True`, `TIME_ZONE = "UTC"`. |
| `settings/local.py` | Defaults for a developer machine when a variable is missing: DEBUG on, database on `localhost:55433`, a local JWT secret, Vite origins for CORS, docs pages on, the team's notes folder for the docs hub. Then `from .base import *`. |
| `settings/test.py` | What pytest uses: test-only secrets, in-memory e-mail, no throttling, `CONN_MAX_AGE = 0`. |
| `settings/production.py` | `DEBUG = False`, `USE_X_FORWARDED_HOST` for Caddy. Everything else must come from the environment; a missing variable raises at start. |
| `urls.py` | `GET /api/healthz` (runs `SELECT 1`), `/api/v1/` including each module's `urls.py` in order, and the docs pages. |
| `docs.py` | The local docs hub at `/api/docs`: sign-in form, tenant picker, Swagger UI loading a copy of the contract with the tenant and idempotency headers made optional (the page fills them), ReDoc, the raw contract, and every markdown file of the repository and of the notes folder rendered in the browser. Only when `API_DOCS_ENABLED=true`; path checks keep it inside the allowed folders and never serve `.env` or Postman environments. |
| `wsgi.py` | Gunicorn entry. |

### `kernel/`

Shared by every module; imports Django, DRF and the standard library only.

| File | Does |
| --- | --- |
| `uuid7.py` | `uuid7()`: time-ordered ids for every table (`docs/backend.md`). |
| `models.py` | `BaseModel` (UUIDv7 id, created/updated), `TenantModel` (adds `tenant`), and the three infrastructure tables: `TransitionLog` (one row per status move of any object, insert-only), `ScheduledJob` (timers), `IdempotencyKey`. |
| `db.py` | Migration helpers that return `RunSQL` operations: `enable_rls(table)` (policy on `app.tenant_id`, `FORCE`), `same_tenant_fk()` (composite foreign key `(tenant_id, x_id)` so a row can never point into another tenant), `attributes_check()`; plus `violated_constraint()` and `sqlstate()` to read a database error. |
| `tenant_context.py` | The tenant of the current request or job in a `ContextVar`: `activate_tenant()` runs `SET LOCAL app.tenant_id`, `activate_user()` sets `app.user_id`, `tenant_scope()` is the context manager the worker uses per job, `fresh_tenant_context()` resets the variable per request (middleware). |
| `auth.py` | `AuthAdapter.verify()` checks signature, `exp`, `iss`, `aud` (JWKS or HS256). `JWTAuthentication` is DRF's authentication class: it maps `sub` to a core user through `modules.users.service.user_from_claims` (resolved by import path, so the kernel still imports no module) and returns a `Principal`. |
| `access.py` | The base views. `PublicAPIView` / `ThrottledPublicAPIView`: no token (the second is rate-limited, for sign-in). `TenantScopedAPIView`: reads `X-Tenant-Id` and activates the tenant. `TenantAPIView`: the base class of every tenant endpoint; on top of that it loads the caller's active membership and permission grants into `request.access` (an `Access` object), or raises 403. `require_perm()`, `require_somewhere()`, `require_any()` are what views call. |
| `permissions.py` | The 30 permission codes (`booking.create`, `payment.refund`, …) and their descriptions, served by `GET /permissions`. |
| `errors.py` | `ApplicationError` and its subclasses, one per contract error code: `ValidationFailed` (per-field errors), `BookingDenied` (reasons from the rule trace), `SlotTaken`, `InvalidTransition`, `StaleVersion`, `Unauthenticated`, `Forbidden`, `NotFound`. `problem_handler()` turns any exception, DRF's included, into RFC 9457 `application/problem+json` with a stable `code`. |
| `history.py` | `record_status()` and `history_of()`: `transition_log` rows for objects other than bookings (resources, payments, memberships), so every status change in the system is audited the same way. |
| `pagination.py` | Cursor pagination: `parse_limit()`, `paginate()` returning `{data, nextCursor}` with an opaque encoded cursor. |
| `idempotency.py` | `run_idempotent()`: stores the `Idempotency-Key` with a hash of endpoint and body; a replay with the same hash returns the first response, a different body is a 422. |
| `jobs.py` | Timers: `register_job(type, handler)`, `schedule_job()`, `cancel_jobs()`. Modules schedule inside their transaction; the worker runs due jobs through the registered handler. |
| `request_context.py` | `RequestIdMiddleware` (reuses `X-Request-ID` or makes one, echoes it, resets the tenant context), `current_request_id()`, and the JSON log formatter that puts request id and tenant id on every line. |
| `cors.py` | `LocalCorsMiddleware`: CORS for the Vite dev servers only; empty on servers because Caddy serves apps and API on one address. |
| `params.py` | `uuid_param()`, `datetime_param()`: query-parameter parsing that raises `ValidationFailed` with the field name. |
| `serializers.py` | `AwareDateTimeField` (rejects timestamps without an offset) and the two ways a view validates input: `parse_input()` returns the validated dict, `build_input()` returns what the serializer's `create()` builds (a service command). |
| `devtokens.py` | `sign()` (used by identity to issue tokens) and `mint()` (development tokens, DEBUG only). |
| `management/commands/dev_token.py` | `python manage.py dev_token --sub x --email y`. |
| `migrations/0001_initial.py`, `0002_db_rules.py` | The three kernel tables and their RLS. |

### `modules/`

Twelve Django apps. Every one has `apps.py`, `models.py`, `service.py`, `migrations/`; those with
endpoints add `views.py` and `urls.py`, plus `serializers.py` (request shape) and `presenters.py`
(response shape). Each file does one job, and `tests/test_module_layout.py` fails if `views.py`,
`serializers.py` or `presenters.py` holds anything else. Engine code gets its own file named
after what it does.

| Module | Tables | Endpoints | Engine files |
| --- | --- | --- | --- |
| `tenancy` | `tenants` | none (platform commands) | `management/commands/create_tenant.py`, `add_member.py`, `seed_demo.py` |
| `users` | `users`, `memberships`, `roles`, `role_permissions`, `membership_roles` | `/me`, `/me/accept-invitation`, `/permissions`, `/roles`, `/members` | `constants.py` (system roles and their permissions) |
| `identity` | `user_credentials`, `refresh_tokens`, `auth_tokens` | `/auth/*`, `/me/tenants` | `consumers.py` (sends the invitation e-mail on `member.invited`), `management/commands/auth_link.py` |
| `resources` | `locations`, `resource_types`, `resources` | `/sites` (and `close`, `reopen`), `/resource-types`, `/resources` and their actions | — (policy and field logic is delegated to `config`) |
| `config` | `policy_versions`, `field_definitions`, `object_schema_versions` | none (reached through `resources`) | `policy.py` (flowConfig ↔ body), `fields.py` (definitions → JSON Schema → value checks) |
| `availability` | `availability_rules`, `availability_exceptions` | `/availability`, `/sites/{id}/hours`, `/resources/{id}/hours`, `/availability-exceptions` | `search.py` (free-slot search; outside `service.py` to avoid an import cycle with booking) |
| `booking` | `bookings`, `booking_allocations` | `/bookings`, `/bookings/preview`, `/bookings/series`, `/bookings/upcoming-summary`, `/check-in`, `/bookings/{id}/approve|reject|check-in|check-in-token|check-out|complete|no-show|cancel` | `lifecycle.py` (`transition()`), `jobs.py` (the four timers) |
| `credits` | `credit_balances`, `credit_entries` | `/credits/balance`, `/credits/entries`, `/credits/grants` | none (the ledger is in `service.py`) |
| `notifications` | `notification_templates`, `notification_deliveries` | `/notification-templates`, `/notification-deliveries` | `catalogue.py` (events, channels, placeholders; pure), `channels.py` (e-mail through Django, SMS and Zalo ZNS through a sender named in settings), `consumers.py` (the worker's subscriber) |
| `payments` | `payments`, `payment_events`, `refunds` | `/payments/{id}`, `/payments/{id}/mark-paid`, `/refunds/{id}/mark-succeeded`, `/payments/reconciliation`, `/webhooks/payments/{gateway}/tenants/{tenantId}` | the mock gateway signature in `service.py` |
| `rules` | `rule_set_versions` | `/rules`, `/rules/{id}`, `/rules/impact`, `/rules/versions`, `/rules/versions/{v}` | `engine.py` (evaluation, pure), `jsonlogic.py` (the evaluator), `references.py` (checks a rule's scope against sites and types) |
| `events` | `outbox`, `processed_events` | `/events` | `consumers.py` (built-in subscribers), `relay_batch()` in `service.py` |

#### What each file inside a module does

Using `booking` as the fullest example; the others follow the same shape.

| File | Does |
| --- | --- |
| `models.py` | `BookingStatus` (the nine contract statuses, stored as-is), `Booking`, `BookingAllocation` (the time range a booking holds on a resource; `effect` HOLD or LOCK; `closed_at` when released). The exclusion constraint that forbids two open allocations on one resource at once is in `migrations/0003_db_rules.py`. |
| `lifecycle.py` | `MOVES`: the allowed `(from, move) -> to` table copied from `docs/domain/booking.md`. `transition()` is the only code that changes `bookings.status`: look up the move, run its guards (check-in window, cancellation deadline), update, run the effects of the new status (allocation HOLD/LOCK/close, timers), write one `transition_log` row, emit exactly one event. `Actor` says who moved (user, system, gateway). |
| `service.py` | The public interface. `evaluate()` runs pipeline steps 1–6 and only decides; `create_booking()` runs it then step 7 (writes); `preview_booking()` is steps 1–6 as a dry run. The actions `approve`, `reject`, `check_in`, `check_out`, `cancel` each check permissions and call `transition()`. `mark_paid`, `mark_refunded`, `apply_payment_webhook` are the payment side of the lifecycle. `run_timer()` is what the worker calls. `list_bookings`, `get_booking`, `describe()` read. |
| `jobs.py` | Registers `MARK_NO_SHOW`, `AUTO_COMPLETE`, `APPROVAL_TIMEOUT`, `EXPIRE_HOLD` with the kernel's job runner; each runs `transition()` as `SYSTEM`. |
| `serializers.py` | Request serializers (`CreateBookingRequest`, `PreviewBookingRequest`, `RejectBookingRequest`, `BookingListQuery`) with the contract's camelCase names. `create()` builds the `BookingRequest` / the list filters the service takes. |
| `presenters.py` | `booking_json()` shapes the response (`status`, `history`, `appliedConfig`, `payment`); `present_booking()` / `present_bookings()` load the view data and shape it. |
| `views.py` | One class per path, each method: permission check → serializer → **one** service call → `Response(presenter(...))`. `POST /bookings` wraps the service call in `run_idempotent()`. The four no-body moves share `BookingActionView`. |
| `urls.py` | The paths, kebab-case, no trailing slash. |
| `apps.py` | `AppConfig`; `ready()` imports `jobs` so the handlers register. |

Module-specific files elsewhere: `config/policy.py` (the JSON Schema of a policy body, and the
two-way mapping with the contract's `flowConfig`, units in seconds), `config/fields.py`
(`check_definitions`, `compile_schema`, `check_values`), `rules/jsonlogic.py` (`evaluate`,
`check`: the JSONLogic subset, tested against the shared example file), `rules/engine.py`
(`evaluate_rules` returns a `Decision` with a trace), `events/service.py` (`emit_event`,
`subscribe`, `relay_batch`), `identity/service.py` (`register`, `login`, `refresh`, `logout`,
`change_password`, `forgot_password`, `reset_password`, `send_invitation`,
`accept_invitation`, `guest`, `tenants_of`; tokens and links stored only as SHA-256 hashes).

### `worker/`

| File | Does |
| --- | --- |
| `management/commands/run_worker.py` | The loop: `relay_batch()` (deliver outbox events to subscribers, once each, with retries) then `run_due_jobs()` (claim due `scheduled_jobs` with `FOR UPDATE SKIP LOCKED`, run each inside `tenant_scope(job.tenant_id)` through its handler, mark done or retry). `--once` runs one pass, for tests. `--reload` (local only) restarts it when a Python file changes, through Django's own reloader. Stops cleanly on SIGTERM. |

### `tests/`

| File | Covers |
| --- | --- |
| `conftest.py` | Fixtures that build a world: a tenant with roles, a site with hours, people with memberships, resource types and resources, tokens; an `APIClient` wrapper that sets both headers. Switches the database role to a non-superuser so RLS applies. |
| `test_auth_and_tenancy.py` | Token checks (expired, wrong signature, wrong audience), membership checks, tenant A cannot see tenant B, the tenant context does not leak between requests. |
| `test_identity.py` | Register, login, lockout, refresh rotation and reuse detection, logout, password change and reset, invitation links, guest tokens, `/me/tenants`. |
| `test_people.py` | Roles, permissions, invitations, disable and enable, member lists. |
| `test_sites_and_resources.py` | Sites, hours, exceptions, resources and their status moves. |
| `test_resource_types.py`, `test_config_flex.py` | Types, policies, versions, restore, custom fields, adding and archiving fields, buffers and limits. |
| `test_availability.py` | Free-slot search, local time vs UTC, DST, buffers. |
| `test_bookings.py` | The pipeline over HTTP and the lifecycle actions. |
| `test_lifecycle.py` | Every allowed move works, every other move is `INVALID_TRANSITION`, one history row and one event per move (90 cases). |
| `test_concurrency.py` | Two parallel requests for one slot: exactly one succeeds, including the deadlock case. |
| `test_rules_engine.py`, `test_rules_api.py`, `test_rules_one_by_one.py` | The evaluator against the shared example, deny beats allow, scope precedence, quotas; publishing with `baseVersion`, preview; adding, editing, deleting one rule, per-rule versions, impact. |
| `test_module_layout.py` | One file, one job: `views.py` holds only View classes, `serializers.py` only request serializers, `presenters.py` only response functions. |
| `test_payments.py` | Upfront payment, mark-paid, signed webhooks, duplicates, forged signatures, expiry, refunds, reconciliation. |
| `test_worker.py`, `test_flow_end.py` | Outbox delivery once per subscriber, retries, the four timers. |
| `test_seed_demo.py` | The seed command produces a usable tenant with every role, a fixed password only in DEBUG, a second tenant with one shared person, and a clear error for a taken slug. |
| `test_docs_pages.py` | The docs hub is local-only and never serves files outside the allowed folders. |

### Outside `core/api/` but part of the backend's world

| Path | Role |
| --- | --- |
| `infra/compose.yaml`, `infra/postgres/init.sql` | The local stack (also started by CI); the database role without `BYPASSRLS` |
| `infra/compose.dev.yaml` | Local-only override added by `dev.py`: mounts `core/api` into the containers and turns on reload |
| `scripts/dev.py` | The one entry point for local work |
| `contracts/openapi.yaml` | The contract this code implements (105 operations); the frontend owns its shape |
| `.gitlab-ci.yml` | `lint_api`, `test_api`, `build_images`, `deploy_demo` |

## One request, end to end

> Which tables each of the 69 operations reads and writes, measured: [api-table-map.md](../core/docs/api-table-map.md).

What happens between a client sending `POST /api/v1/bookings` and the response, and what the
worker does afterwards. Read it with [Structure of `core/api/`](#structure-of-coreapi) open; every step names its
file.

### The three kinds of endpoints

| Kind | Endpoints | Must carry | Base view |
| --- | --- | --- | --- |
| Public | `/auth/register`, `/auth/login`, `/auth/refresh`, `/auth/logout`, `/auth/password/forgot`, `/auth/password/reset`, `/auth/invitations/accept`, `/auth/guest` | nothing; throttled per client address (`AUTH_RATE`) | `kernel/access.py: ThrottledPublicAPIView` |
| Gateway | `/webhooks/payments/{gateway}/tenants/{tenantId}` | `X-Signature` (HMAC-SHA256 of the raw body); the tenant is in the URL because payments sit behind RLS and the gateway has no JWT | `payments/views.py: PaymentWebhookView` |
| Signed in, no tenant | `/auth/password/change`, `/me/tenants` | `Authorization: Bearer <access token>` | DRF `APIView` with `JWTAuthentication` |
| In a tenant | everything else | `Authorization` and `X-Tenant-Id`; `Idempotency-Key` on `POST /bookings` | `kernel/access.py: TenantAPIView` |

### Step by step: `POST /bookings`

```text
client ──► Caddy (/api/*) ──► gunicorn (app.wsgi) ──► Django middleware ──► DRF view ──► service ──► PostgreSQL
```

1. **Middleware** (`app/settings/base.py: MIDDLEWARE`).
   `LocalCorsMiddleware` answers the browser's preflight locally. `RequestIdMiddleware`
   reuses `X-Request-ID` or makes one, binds it to the log context, and resets the tenant
   `ContextVar` so nothing from the previous request on this thread survives. Django opens the
   request transaction here (`ATOMIC_REQUESTS=True`).

2. **Authentication** (`kernel/auth.py: JWTAuthentication`).
   `AuthAdapter.verify()` checks signature, `exp`, `iss`, `aud` (HS256 with `JWT_SECRET`, or a
   JWKS). `modules.users.service.user_from_claims()` maps `iss|sub` to a `users` row (tokens
   the core issued always point at an existing user; a token from another issuer may create
   one on first sight or claim a pending invitation when the e-mail is verified).
   `activate_user()` runs `SET LOCAL app.user_id`. Failure → `401 UNAUTHENTICATED`.

3. **Tenant and permissions** (`kernel/access.py: TenantAPIView.initial`).
   `parse_tenant_header()` requires a UUID in `X-Tenant-Id` (else `422 VALIDATION_FAILED`,
   field `X-Tenant-Id`). `activate_tenant()` runs `SET LOCAL app.tenant_id`; from now on every
   query on a tenant table is filtered by row-level security. `modules.users.service.resolve_access()`
   loads the caller's ACTIVE membership in that tenant and its grants (role → permission codes,
   optionally per site) into `request.access`. No membership → `403 FORBIDDEN`.

4. **View** (`modules/booking/views.py: BookingListView.post`).
   `require_perm(request.access, perms.BOOKING_CREATE)` (403 if missing).
   `CreateBookingRequest(data=request.data).is_valid(raise_exception=True)`: shape only, with the
   contract's camelCase names; DRF errors become `422 VALIDATION_FAILED` with per-field
   `errors[]` through `problem_handler`. Then `run_idempotent()` wraps the one service call.

5. **Idempotency** (`kernel/idempotency.py`).
   The key is stored with a hash of endpoint and body in a savepoint. Same key and same hash
   → the stored response is returned without running anything; same key and a different body
   → 422 on field `Idempotency-Key`; missing key → 422.

6. **Service: the pipeline** (`modules/booking/service.py: create_booking → evaluate`).
   The seven steps of `docs/domain/booking.md`, each a call into another module's `service.py`:

   | Step | Calls | Denies with |
   | --- | --- | --- |
   | 1 validate request | `config.service.validate_values()` (JSON Schema compiled from the type's booking-scoped fields); slot alignment; resource status | `422 VALIDATION_FAILED` per field, or `BOOKING_DENIED resource.status` |
   | 2 availability | `availability.service.is_open()` (site or resource hours in local time, exceptions), buffers | `BOOKING_DENIED availability.hours` |
   | 3–5 rules and limits | `rules.service.decide()`: every enabled rule in scope, one pass, with the fixed context (`booking`, `resource`, `user`, `user.roles`, `time`, `usage`), plus the policy's own limits. `require_approval` and `require_payment` matches switch approval or payment on | `BOOKING_DENIED` with the rule ids in `reasons[]` |
   | 6 price | `payments.service.quote()` from the policy (also when a `require_payment` rule matched) | — |
   | 7 save | below | `409 SLOT_TAKEN` |

   Steps 1–6 write nothing, which is why `POST /bookings/preview` can run them as a dry run.

7. **Service: step 7, in the same transaction.**
   Insert the `booking_allocations` row first (HOLD or LOCK). PostgreSQL's exclusion constraint
   on `(tenant_id, resource_id, during)` for open allocations rejects the second of two racing
   requests; `kernel/db.py: violated_constraint()` recognises it and the service raises
   `SlotTaken`. Then insert `bookings`, call `payments.service.start_payment()` when the policy
   charges up front, and run `lifecycle.transition(booking, "confirm" | "require_approval" |
   "require_payment", actor)`.

8. **`transition()`** (`modules/booking/lifecycle.py`).
   Looks the move up in `MOVES` (else `409 INVALID_TRANSITION`), runs the guards, sets the
   status and its timestamp, runs the effects of the new status (allocation HOLD → LOCK or
   close; schedule or cancel `scheduled_jobs` such as `MARK_NO_SHOW`, `AUTO_COMPLETE`,
   `APPROVAL_TIMEOUT`, `EXPIRE_HOLD`), inserts one `transition_log` row with the request id,
   and calls `events.service.emit_event()` once: one `outbox` row in the same transaction.

9. **Response.** `booking_json()` (`booking/presenters.py`) shapes the contract's `Booking` (`status`, `history` from
   `transition_log`, `appliedConfig` from the policy version the booking stored, `payment`).
   The idempotency row is updated with the response. Django commits; `SET LOCAL` values vanish
   with the transaction. `X-Request-ID` is echoed.

10. **Any failure** anywhere raises; Django rolls the transaction back, so there is never a
    booking without its allocation, history and event. `problem_handler()` renders
    `application/problem+json` with `type`, `title`, `status`, `code`, `detail`, and `errors[]`
    or `reasons[]`. Two deliberate exceptions: `/auth/login` and `/auth/refresh` are
    `non_atomic_requests` views that commit the failed-login counter and the revocation of a
    reused refresh token before answering 401.

### After the response: the worker

`worker/management/commands/run_worker.py` loops every `WORKER_POLL_SECONDS`:

1. **Outbox delivery** (`modules/events/service.py: relay_batch`). Claims undelivered `outbox`
   rows with `FOR UPDATE SKIP LOCKED`. For each subscriber of the event's name
   (`events/consumers.py`, `identity/consumers.py`, registered with `@subscribe`): skip when a
   `processed_events` row exists, else run the handler inside `tenant_scope(event.tenant_id)`
   and insert the `processed_events` row. Failures increase `attempts` and push
   `available_at` back; after `WORKER_MAX_ATTEMPTS` the event is parked.

2. **Timers** (`run_due_jobs`). Claims `scheduled_jobs` with `status = PENDING` and `run_at <= now()`,
   marks them RUNNING, and runs the handler registered for the job type
   (`modules/booking/jobs.py`) inside `tenant_scope(job.tenant_id)`. Every handler goes through
   `transition()` as `SYSTEM`, so a timer can never do what the API cannot. Done → `DONE`;
   error → retry later.

The worker scans across tenants, so `outbox`, `processed_events` and `scheduled_jobs` have no
row-level security; only code writes them, and `GET /events` filters by tenant explicitly
([open-decisions.md](../core/docs/open-decisions.md), item 5).

### The same shape everywhere

Every other write endpoint follows steps 1–4 and then **one** service function in one
transaction that writes its rows, a `transition_log` row when a status changed (bookings
through `transition()`, everything else through `kernel/history.py: record_status()`), and an
`outbox` row through `emit_event()`. Read endpoints stop after step 4 and call a `*_qs()` or
`get_*()` function plus `kernel/pagination.py: paginate()`.

## Backend data and tenancy

> Reads and writes per endpoint: [api-table-map.md](../core/docs/api-table-map.md). Choices about tables that the shared docs do not record yet: [open-decisions.md](../core/docs/open-decisions.md).

Thirty-two tables in one PostgreSQL database, each owned by exactly one Django app. The
design is the 24-table MVP of the team's database document (`../../../docs/database/`, with
`booking_core_mvp.dbml`), plus four tables added while building: `rule_set_versions` and the
three sign-in tables. Measured reads and writes per endpoint: [api-table-map.md](../core/docs/api-table-map.md).

### Tables by owner

| Module | Table | Holds | RLS |
| --- | --- | --- | --- |
| tenancy | `tenants` | One customer organisation: slug, name, timezone, currency, `settings` JSONB (e.g. `guestBooking`) | no (the root) |
| users | `users` | A person across tenants: `auth_subject` (`<issuer>|<sub>`), e-mail (nullable: guests), name | no (not tenant-scoped) |
| users | `memberships` | A person in a tenant: status INVITED / ACTIVE / DISABLED, display name, default site | yes, plus `own_memberships` (read your own while no tenant is active, for `/me/tenants`) |
| users | `roles`, `role_permissions`, `membership_roles` | Roles per tenant (5 system roles plus tenant-made ones), their permission codes, who has which role, optionally at one site | yes |
| identity | `user_credentials` | PBKDF2 password hash, failed attempts, `locked_until` | no (per user) |
| identity | `refresh_tokens` | SHA-256 of each refresh token, its family, what replaced it, when revoked | no |
| identity | `auth_tokens` | SHA-256 of one-time links (password reset, invitation), purpose, expiry, used-at | no |
| resources | `locations` | A site: code, name, timezone, address, status | yes |
| resources | `resource_types` | A template: code, name, slot minutes, booking mode, `current_policy_version` | yes |
| resources | `resources` | One bookable thing: type, site, name, code, status, `attributes` JSONB, `schema` (the form version its values were checked against) | yes |
| config | `policy_versions` | Immutable published policy bodies per type, version n, `based_on_version` | yes |
| config | `field_definitions` | Custom field definitions: object, type, key, label JSONB, scope, validation, status | yes |
| config | `object_schema_versions` | The compiled JSON Schema of one object's fields at one version | yes |
| availability | `availability_rules` | Weekly opening hours of a site or a resource, in local time | yes |
| availability | `availability_exceptions` | A blocked or extra-open range on a site or resource, with reason | yes |
| booking | `bookings` | The claim: resource, booker, `start_at`/`end_at`, status (nine contract values), `attributes`, `policy_version`, rule set version, channel, public code | yes |
| booking | `booking_allocations` | The time range a booking holds on a resource: effect HOLD/LOCK, `during` (generated range), `closed_at` | yes |
| credits | `credit_balances` | What one member can still spend, in credits; never below zero | yes |
| credits | `credit_entries` | The ledger: every purchase, gift, correction, spend and refund, with the balance after it (insert only) | yes |
| notifications | `notification_templates` | What a tenant sends for one event on one channel (email, sms, zalo_zns), unique per event and channel | yes |
| notifications | `notification_deliveries` | One message per event and channel with the text sent and its status (sent, failed, skipped); unique per event and channel | yes |
| payments | `payments` | One payment per booking: amount minor units, status, gateway session, refunded amount | yes |
| payments | `payment_events` | Every gateway message received, stored before it is checked: gateway, event id, outcome (applied, duplicate, ignored, needs reconciliation) | yes |
| payments | `refunds` | A refund request: amount, applied rule, status | yes |
| rules | `rule_set_versions` | Immutable snapshot of the whole rule set at version n, with note and publisher | yes |
| events | `outbox` | Events waiting for delivery: name, tenant, subject, actor, changes, versions, attempts | no (worker scans all tenants) |
| events | `processed_events` | `(consumer, event_id)` already handled | no |
| kernel | `transition_log` | One row per status move of any object: object code, record, action, from, to, actor kind and membership, reason, request id | yes |
| kernel | `scheduled_jobs` | Timers: job type, record, `run_at`, status, attempts, `locked_until` | no (worker scans all tenants) |
| kernel | `idempotency_keys` | Key, endpoint, request hash, stored response, expiry | yes |
| resources | `extras`, `resource_type_services` | `extras` (resources module): a bookable extra, forced RLS and composite same-tenant foreign keys to its site and optional equipment resource. `resource_type_services`: a versioned list of catalog service IDs for a (tenant, resource type, site), also forced RLS with composite same-tenant foreign keys to resource types and locations | yes |

`resources.extra_ids` lists explicitly added catalog IDs, validated for tenant and site by the
resource service; `excluded_extra_ids` stores exclusions. Effective offerings are resolved
dynamically, with bulk queries for resource pages, and validated again during booking.
`bookings.extras` is the immutable JSON snapshot of selected lines; existing
`booking_allocations` reserve equipment alongside the primary resource. Migrations: resources
0004–0007, booking 0004.

Two tables are written by no endpoint, by design: `tenants` only by platform commands
(`create_tenant`, `seed_demo`), `processed_events` only by the worker.

### Row-level security

The core's isolation does not depend on remembering a `WHERE tenant_id = …`.

1. `infra/postgres/init.sql` creates the application role `booking_app` with `NOSUPERUSER
   NOBYPASSRLS`. Superusers and `BYPASSRLS` roles skip policies even when forced, so the
   application must never connect as one. Tests switch to such a role when they find
   themselves superuser (CI's service container), otherwise the tenancy tests would pass for
   the wrong reason.
2. Every tenant table's `000N_db_rules.py` migration calls `kernel.db.enable_rls(table)`, which
   emits `ENABLE ROW LEVEL SECURITY`, `FORCE ROW LEVEL SECURITY` (so even the table owner is
   filtered) and one policy: `tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`.
   No setting → the expression is NULL → no row is visible. Missing context returns nothing
   rather than everything.
3. `kernel/access.py` runs `SET LOCAL app.tenant_id = '<uuid>'` after the membership check;
   `SET LOCAL` lives for the transaction, which is the request (`ATOMIC_REQUESTS=True`). The
   worker does the same per job through `kernel.tenant_context.tenant_scope()`.
4. `users/migrations/0003_own_memberships.py` adds the one exception: a SELECT-only policy on
   `memberships` for `user_id = app.user_id` while `app.tenant_id` is empty, so `GET /me/tenants`
   can list a person's tenants before a tenant is chosen.

A regression test (`test_auth_and_tenancy.py: test_a_request_leaves_no_tenant_behind`) guards
the one bug this design had: the tenant `ContextVar` leaking from one request to the next on
the same thread. `RequestIdMiddleware` now resets it per request.

### Same-tenant foreign keys

A row must never reference a row of another tenant, even through a bug in application code.
`kernel.db.same_tenant_fk(table, column, target)` adds a composite foreign key
`(tenant_id, <column>) REFERENCES <target>(tenant_id, id)`, which needs a matching unique
`(tenant_id, id)` on the target (also emitted). Every `000N_db_rules.py` of a module with
cross-table references uses it: a booking's resource, a resource's type and site, a
membership role's role, and so on.

### Database-level business rules

| Rule | Where | Error surfaced as |
| --- | --- | --- |
| No two open allocations overlap on one resource | `booking/migrations/0003_db_rules.py`: generated `during tstzrange` column, `CHECK (end_at > start_at)`, `EXCLUDE USING gist (tenant_id WITH =, resource_id WITH =, during WITH &&) WHERE (closed_at IS NULL)` | `409 SLOT_TAKEN` (`kernel.db.violated_constraint` names the constraint) |
| `attributes` is a JSON object | `kernel.db.attributes_check()` on `resources`, `bookings`, `memberships` | 500 (should never happen: the service validates first) |
| One gateway message once | unique `(gateway, gateway_event_id)` on `payment_events` | outcome `duplicate` |
| One refresh token hash | unique `token_hash` on `refresh_tokens` | — |

### Conventions

- **IDs** are UUIDv7 (`kernel/uuid7.py`): time-ordered, so indexes stay compact and ids sort by
  creation.
- **Time** is `timestamptz`, stored in UTC (`USE_TZ=True`). Opening hours are the exception:
  `availability_rules` keeps local wall-clock times with the site's timezone, because "open
  07:00–21:00" must survive daylight-saving changes; comparisons convert to UTC per day.
- **Statuses** are the contract's strings (`confirmed`, `awaiting_payment`, …) in `bookings`,
  and upper-case codes in the older tables (`ACTIVE`, `PENDING`, `PAID`). Only the booking ones
  are visible as-is through the API; the others are mapped in the serializers.
- **JSONB** columns (`attributes`, `settings`, `body`, `label`, `changes`) are the flexibility
  of the product: a tenant adds a custom field without a schema change. Their shape is checked
  in Python (`config/fields.py`, `config/policy.py`) against the version the row points to.
- **Nullable text** means "not set", distinct from `""` (ruff rule DJ001 is disabled for that
  reason).

### Migrations

| File | Holds |
| --- | --- |
| `0001_initial.py` (and `0002_initial.py` where a second pass was needed) | Generated by `makemigrations`: tables, plain columns, Django-level indexes |
| `000N_db_rules.py` | Hand-written `RunSQL` through `kernel/db.py`: RLS, composite foreign keys, CHECKs, the exclusion constraint, extra indexes |
| Named migrations, e.g. `payments/0003_payment_events_refunds.py`, `users/0003_own_memberships.py` | A later feature, named after what it adds |

Rules: migrations run as a separate step (`migrate` container, `deploy_demo` job), never at
app start; a change must be backward compatible for one release (add, deploy, remove later);
a table with `tenant_id` gets its RLS and composite keys in the same merge request that
creates it. The foreign-key cycle `memberships → locations → memberships` is why `users`
has a second migration adding `default_location_id` after `resources` exists.

### Looking at the data

```bash
python scripts/dev.py psql                       # as booking_app: RLS applies, you see nothing until
# SET app.tenant_id = '<tenantId>';              # …you set the tenant for the session
python scripts/dev.py manage shell               # Django shell inside the container
python scripts/dev.py timers <tenantId>          # make pending timers due, then watch `logs worker`
```

## Auth

> Choices about sign-in that wait for approval (nullable `users.email`, roles from code, the two non-atomic views): [open-decisions.md](../core/docs/open-decisions.md), items 6, 9, 13 and 14.

The core signs people in itself (decision D-003): module `modules/identity`, endpoints under `/api/v1/auth/`. It issues JWTs; every other endpoint only verifies them, so the rest of the core does not care who issued a token.

- **Email + password.** Hashed with Django's PBKDF2 hasher, checked by Django's password validators (8+ characters, not common, not all digits). Passwords and tokens are never stored in clear: refresh tokens and emailed links are stored as SHA-256 hashes.
- **Tokens.** A short access token (15 minutes, `AUTH_ACCESS_TTL_SECONDS`) and a refresh token (30 days) that works once: `/auth/refresh` returns a new pair. Reusing an already used refresh token ends that whole session (it has probably leaked). Logout, password change and password reset end sessions too.
- **Brute force.** Unknown email and wrong password get the same 401. After 5 wrong passwords the account locks for 15 minutes. Sign-in endpoints are rate-limited per client address (`AUTH_RATE`).
- **Accounts.** Members and guests register themselves (`/auth/register`). Staff and admins are invited (`POST /members/invite`); the worker emails a one-time link, and `/auth/invitations/accept` sets the password and activates the membership. An address with a pending invitation cannot register: the link is the way in.
- **Guest (no-account) booking.** `/auth/guest` gives a short-lived access token (2 hours, no refresh token) for a new member with the `guest` role in one tenant, unless the tenant turned guests off (`settings.guestBooking`). There is still no unauthenticated path to the booking API.
- **Verify every token:** signature, `exp`, `iss`, `aud`, in one `AuthAdapter` class. Tokens are HS256 with `JWT_SECRET` from the server's `.env`; plan a move to asymmetric keys (RS256) with a JWKS endpoint before products verify tokens themselves. An external identity provider can still be plugged in through `JWT_JWKS_URL`.
- **Map the user:** `sub` maps to a core user. `GET /me/tenants` lists the person's tenants (an RLS policy allows reading one's own memberships only while no tenant is active).
- **Tenant and role come from the core:** the user's membership in the tenant named by `X-Tenant-Id`. One person can belong to several tenants.
- **Roles per tenant:** `owner`, `admin`, `staff`, `member`, `guest`; optionally scoped to a site.
- **Email.** Invitation and reset emails are sent after commit through Django's mail backend: console locally (the worker or API log), SMTP on servers (`EMAIL_*`).
- **Service tokens** for product backends (after December) are JWTs with a `scope` claim.

## The engines

> What is built, decided or still a known gap, including the answers to the frontend's contract questions: [open-decisions.md](../core/docs/open-decisions.md).

The backend is a small number of guarantees, each with one place in the code and one test
file that proves it. When you change code, find the engine you are inside and keep its
guarantee; when you add a feature, decide which engine it belongs to before writing.

| Engine | Lives in | Guarantees | Proven by |
| --- | --- | --- | --- |
| **Tenancy** | `kernel/access.py`, `kernel/tenant_context.py`, `kernel/db.py`, every `*/migrations/*_db_rules.py` | Every tenant table is filtered by row-level security, forced, with the tenant set per request or per job; composite foreign keys keep every reference inside one tenant; no membership → 403; the tenant context cannot leak between requests | `test_auth_and_tenancy.py` |
| **Sign-in** (D-003) | `modules/identity/` | Email + password with PBKDF2 and Django's validators; 15-minute access tokens; refresh tokens that work once and end the whole session when reused; lockout after 5 wrong passwords; the same 401 for unknown e-mail and wrong password; one-time links stored hashed; guest tokens without refresh; e-mails sent after commit | `test_identity.py` |
| **People and access** | `modules/users/` | Roles are sets of permission codes, optionally per site; the five system roles follow the code and cannot be edited; invitations are claimed only by the invited e-mail (link, or a verified external token); disabling a member cuts access at once | `test_people.py` |
| **Config versions** | `modules/config/service.py`, `modules/resources/service.py` | Policies are immutable versions; an edit on a stale `baseVersion` is `STALE_VERSION`; a booking keeps the version it was made under; restore republishes an old body as the newest version; a no-op edit publishes nothing; every publish emits `config.published` | `test_resource_types.py`, `test_config_flex.py` |
| **Custom fields** | `modules/config/fields.py` | Field definitions compile to JSON Schema that the browser (Ajv) and the server check identically (patterns, not formats); fields can be added or archived later without rewriting records; keys are permanent; values are checked against the form version the record points to | `test_resource_types.py`, `test_config_flex.py` |
| **Availability** | `modules/availability/` | Hours in the site's local time compared in UTC, daylight-saving safe; a resource may override its site's hours; blocked and extra-open ranges; buffers before and after; the free-slot search combines hours, exceptions (site, a type at a site, or one resource: D-005), open allocations and resource status; a `mustBeAvailable` reference field (a provider) must be open and free too and is held with the booking (D-010) | `test_availability.py`, `test_sites_and_resources.py` |
| **Pipeline** | `modules/booking/service.py: evaluate, create_booking, preview_booking` | The seven steps run in a fixed order; steps 1–6 decide only (so preview is free of side effects); every denial names the setting or rule in `reasons[]` | `test_bookings.py`, `test_rules_api.py` |
| **Rules** | `modules/rules/` | Rule sets are immutable versions checked at publish; conditions are a JSONLogic subset over a fixed context; deny beats allow; the more specific scope wins; quotas count real usage; every decision carries a trace; a booking records the rule set version that judged it | `test_rules_engine.py`, `test_rules_api.py` |
| **No double booking** | `modules/booking/migrations/0003_db_rules.py`, `kernel/db.py` | PostgreSQL's exclusion constraint on open allocations makes a race impossible; the loser gets `409 SLOT_TAKEN`, including when the two transactions deadlock | `test_concurrency.py` |
| **Lifecycle** | `modules/booking/lifecycle.py: transition` | The only code that changes a booking's status; moves outside the table are `409 INVALID_TRANSITION`; each move runs its guards and effects, writes exactly one history row and emits exactly one event, all in the caller's transaction | `test_lifecycle.py` (90 cases), `test_flow_end.py` |
| **Payments** | `modules/payments/service.py`, the payment side of `modules/booking/service.py` | An up-front policy holds the slot until paid; the desk (`mark-paid`) or a signed gateway webhook pays exactly once (duplicates and forged signatures are recorded and ignored); an unpaid hold expires; refunds follow the policy's rules; late or unmatched money goes to a reconciliation queue | `test_payments.py` |
| **Outbox and worker** | `modules/events/service.py`, `worker/` | An event is saved in the same transaction as the change; the worker delivers it at least once and each subscriber processes it at most once; failures retry with growing delays, then park | `test_worker.py` |
| **Timers** | `kernel/jobs.py`, `modules/booking/jobs.py` | No-show, auto-complete, approval timeout and hold expiry are scheduled inside the transaction that needs them and cancelled when the booking moves on; every timer acts through `transition()` as `SYSTEM` | `test_worker.py`, `test_payments.py`, `test_flow_end.py` |
| **Credits** (D-007) | `modules/credits/`, `payments.pay_with_credits`, the booking pipeline | The `credits` payment mode spends a prepaid balance at submit; not enough is `BOOKING_DENIED` `credits.balance` (also in preview); the balance row is locked and cannot go below zero (CHECK); every change is one ledger row and one event; a cancellation or rejection gives credits back by the refund rules; a retried purchase credits once | `test_payment_modes_and_credits.py` |
| **Recurring bookings** (D-009) | `modules/booking/recurrence.py`, `service.create_series`, `cancel_series` | Occurrences repeat on the site's wall clock (daylight-saving safe), each runs the whole pipeline on its own date and shares a `seriesId`; a refused occurrence is skipped and reported, the rest are kept; cancelling one never touches the others | `test_series_checkin_summary.py` |
| **Check-in tokens** (D-011) | `modules/booking/checkin_token.py`, `service.issue_check_in_token`, `check_in_with_token` | A signed code for a confirmed booking, valid minutes and never past the check-in window, own audience; a device checks in with it without a JWT through the same `transition()`, as actor `CHECK_IN_TOKEN` | `test_series_checkin_summary.py` |
| **Notifications** (D-012) | `modules/notifications/` | A channel is on for an event when its template exists and is enabled; the worker sends it once per event and channel (unique key), skips members with no address and records failures; if every send fails the event is retried | `test_notifications.py` |

Booking extras extend the pipeline and no-double-booking guarantees: selected equipment uses
the same exclusion constraint and transaction as the primary resource, with per-resource
buffers. `tests/test_booking_extras.py` covers snapshots, totals, atomic rollback, concurrent
shared-equipment claims, cancellation, input validation, permissions, and tenant isolation.

### How they connect

```text
                 ┌──────────── Sign-in ────────────┐
   token ───────►│ verify, map to user             │
                 └───────────────┬─────────────────┘
                 ┌───────────────▼─────────────────┐
   X-Tenant-Id ─►│ Tenancy: SET LOCAL, membership  │──► People and access: permission?
                 └───────────────┬─────────────────┘
                                 ▼
   POST /bookings ──► Pipeline ──┬─► Custom fields   (step 1)
                                 ├─► Availability    (step 2)
                                 ├─► Rules           (steps 3–5)
                                 ├─► Payments: quote (step 6)
                                 └─► step 7: allocation ──► No double booking
                                              booking
                                              Lifecycle.transition() ──► history row
                                                                    ├──► Outbox event
                                                                    └──► Timers scheduled
   later: Worker ──► delivers events to subscribers (e-mail, audit, …)
                 └─► runs due timers ──► Lifecycle.transition() as SYSTEM
```

Config versions sit underneath: the pipeline reads the policy version current at booking time
and the booking stores it, so a later edit never changes an existing booking's rules.

### What is deliberately not an engine (yet)

- **Price plans and discounts** beyond what a `set_price` rule and the credits mode give:
  `payments.service.quote()` reads the policy and the matching rule. A pricing catalogue is a
  later engine (`docs/product.md`, axis 5).
- **Real SMS and Zalo ZNS providers**: the notifications engine, templates and delivery log are
  built; the default SMS and Zalo senders only log the message. A server points
  `NOTIFICATIONS_SMS_SENDER` and `NOTIFICATIONS_ZALO_SENDER` at a provider's adapter.
- **Outbound webhooks** to products, with signatures and retries: planned before the first
  product (`docs/architecture.md`, "Before the first product starts").
- **Service tokens** with scopes for product backends: same.

## Backend conventions

> A convention the code follows that the shared docs do not say yet is recorded in [open-decisions.md](../core/docs/open-decisions.md).

The habits the code follows. Most come from the rules above and `docs/api.md`; this section
says how they look in Django, and where the team's earlier Django style (`paihong_apis`) was
kept or changed.

### The module template

The role of every file in a module (models, service, serializers, presenters, views, urls,
migrations) is fixed in [How to build a feature or an API](#how-to-build-a-feature-or-an-api),
section 3. Two more rules for the rest of a module:

- `apps.py`: `ready()` imports side-effect modules (`jobs`, `consumers`) so handlers register.
- Anything else gets its own file named after what it does (`rules/references.py`,
  `availability/search.py`, `booking/lifecycle.py`). Engine files are pure where possible
  (`rules/engine.py`, `rules/jsonlogic.py`, `config/fields.py`, `config/policy.py`: data in,
  data out; no ORM, no clock), which is what makes them cheap to test exhaustively.

Cross-module calls go `service -> service`. If a module needs a query that combines several
modules' tables (free-slot search), the function lives outside `service.py`
(`availability/search.py`) and the import direction is chosen to avoid a cycle.

### Errors

| Situation | Raise | Becomes |
| --- | --- | --- |
| Bad input shape | DRF serializer error, or `ValidationFailed.one(field, message)` / `ValidationFailed(errors=[…])` | `422 VALIDATION_FAILED`, `errors[{field, message}]` |
| A policy or rule says no | `BookingDenied(reasons=[{ruleId, message}])` | `422 BOOKING_DENIED` |
| The slot is taken | `SlotTaken` | `409 SLOT_TAKEN` |
| Move not in the lifecycle table, or wrong current state | `InvalidTransition` | `409 INVALID_TRANSITION` |
| Edit on an old version | `StaleVersion` | `409 STALE_VERSION` |
| Not signed in / bad token | `Unauthenticated` | `401 UNAUTHENTICATED` |
| Not a member, no permission | `Forbidden` | `403 FORBIDDEN` |
| Not found in this tenant | `NotFound` | `404 NOT_FOUND` (never 403: do not reveal other tenants' ids) |

Messages are for humans and may change; `code` and `errors[].field` are the contract. Never
return `{status, data, message}` wrappers: the frontend's client is generated from the
contract and expects the bare object.

### Transactions and side effects

- A request is one transaction (`ATOMIC_REQUESTS`). Do not open nested `transaction.atomic()`
  for business reasons; use a savepoint only to survive an expected integrity error
  (`idempotency.py`, the allocation insert).
- Anything that must happen *after* commit (sending an e-mail, calling a gateway) is either an
  outbox event handled by the worker, or `transaction.on_commit()` for the rare case where the
  request itself must send it (`identity.forgot_password`).
- Never call another system inside the transaction.
- The two `non_atomic_requests` views (`/auth/login`, `/auth/refresh`) are the documented
  exception; do not add a third without a note in [open-decisions.md](../core/docs/open-decisions.md).

### Time

- Store UTC (`timestamptz`), accept and return ISO 8601 with an offset
  (`kernel.serializers.AwareDateTimeField` rejects naive timestamps).
- Opening hours and "the date D at site S" are local: convert with the site's `ZoneInfo`
  per day (`availability/service.py: _local`, `day_bounds`). Never add a fixed +7.
- `django.utils.timezone.now()` everywhere; tests freeze or compute relative times.

### Lint and format

`ruff` with the rule sets in `pyproject.toml` (pyflakes, pycodestyle, isort, bugbear,
pyupgrade, Django, bandit, simplify, ruff). Line length 100. `ruff format`. Per-file
exceptions are listed with their reason. `lint-imports` enforces the two contracts
(modules only through `service.py`; kernel imports nothing above it). `python scripts/dev.py
check` runs all of it the way CI does.

### Kept from `paihong_apis`, and changed

| Kept | Changed, and why |
| --- | --- |
| Thin views; serializers validate shape; services hold the rules with keyword-only arguments and `@transaction.atomic`; one named migration per change | One `models.py` per module instead of one for the project (import-linter, ownership) |
| `seed_*` style management commands (`seed_demo`, `create_tenant`) | Responses are the bare contract object, not `{status, data, message}` |
| Settings in `app/`, a `.env` file for local configuration | `422` with per-field errors and stable codes instead of `400` with one message |
| | UUIDv7 ids, cursor pagination, string enums, `USE_TZ=True`: all required by the contract |
| | Permission per tenant and site (`require_perm(access, code, site_id)`) instead of a global role |
| | History and events written in the same transaction, not fire-and-forget |
| | One worker on PostgreSQL instead of Celery, APScheduler and Redis |
| Code mounted into the containers with auto-reload, for local work (`infra/compose.dev.yaml`) | `ruff` instead of black, isort and flake8 |
| A lock file and `pyproject.toml` (uv here, Poetry there) | uv instead of Poetry: same `pyproject.toml` standard (PEP 621), much faster installs in Docker and CI |

## How to build a feature or an API

For anyone writing code in `core/api/`. This section gathers, in one place, the rules for
building a feature the way a senior engineer would: what to do first, which file does what,
where a filter, a pagination, a permission or a query goes, and what a reviewer rejects.

### 1. The five principles

1. **One file, one job.** A reader must know what a file holds from its name alone. If a file
   holds something else, move it; do not leave a "small helper" behind.
2. **One door per module.** Another module may import only `service.py`. Inside a module, a
   layer only calls the layer below it (see section 2). `lint-imports` enforces the first
   rule; `tests/test_module_layout.py` enforces the file roles.
3. **One request, one transaction, one service call.** The view calls one service function.
   Everything that must succeed or fail together happens inside it.
4. **The contract owns the shape.** Names, status codes and error codes come from
   `contracts/openapi.yaml`. The backend does not invent them.
5. **Write each thing once (DRY), but only when it is truly the same thing.** Two blocks that
   look alike today but change for different reasons stay separate. Three copies of the same
   rule go to one place (a kernel helper, a base class, a service function).

### 2. The layers and their direction

```text
urls.py -> views.py -> serializers.py   (request shape)
                    -> service.py        (rules, queries, writes)
                    -> presenters.py     (response shape)

service.py -> models.py, other modules' service.py, engine files
kernel/    -> imports no module (shared base classes, helpers)
```

| Layer | Knows about | Never does |
| --- | --- | --- |
| `views.py` | HTTP: request, response, status code | Business rules, queries, loops over models, JSON building |
| `serializers.py` | The request's shape | Business rules, database access, response shaping |
| `service.py` | The domain: rules, queries, transactions, events | HTTP objects (`Request`, `Response`), JSON shapes |
| `presenters.py` | The response's shape | Queries of its own, business decisions, writes |
| `models.py` | Tables and constraints | Business logic |

### 3. The role of each file (exactly)

#### `views.py`: declare View classes, nothing else

- Contains **imports and View classes only**. No functions, no constants, no helpers.
- Pick the base class: `TenantAPIView` (tenant endpoint, loads `request.access`),
  `TenantScopedAPIView` (tenant header, no membership yet), `PublicAPIView`,
  `ThrottledPublicAPIView` (no token).
- A method does four things, in this order:
  1. `require_perm(request.access, perms.X)`
  2. `parse_input(Serializer, request.data)` or `build_input(Serializer, request.data)`
  3. **one** service call
  4. `Response(presenter(...), status=...)`
- No `try/except` for business errors: raise from the service, `problem_handler` converts it.
- Several actions with the same four steps: one base class with the shared steps and a small
  subclass per action (`BookingActionView`). Never copy the method.

#### `serializers.py`: the request's shape

- Classes only, camelCase fields exactly as the contract.
- `validate()` checks **shape across fields** (exactly one of A or B). It never checks a
  business rule and never touches the database.
- A serializer may turn its validated data into the command the service takes, by
  implementing `create()` (`CreateBookingRequest.create()` returns a `BookingRequest`). Then
  the view calls `build_input(...)` and never rebuilds the command by hand.
- Query strings get a serializer too (`BookingListQuery`): a filter is validated here, not
  read raw from `request.query_params` in a view.

#### `presenters.py`: the response's shape

- Plain functions: `thing_json(obj)` builds one object's JSON; `present_things(rows)`
  fetches what the shape needs for a page and returns a list. Used as the `serialize`
  argument of `paginate`.
- Plain functions, not `ModelSerializer`: responses are assembled from several tables and the
  contract's names differ from the columns.
- If a response needs data from another module, ask that module's `service.py` (preferably one
  batch call for the whole page, not one query per row).

#### `service.py`: the only file other modules import

- Keyword-only arguments. `@transaction.atomic` on anything that writes.
- Raises `kernel.errors.*` when a rule is broken; never returns an error value.
- Holds **every query and every business rule**, including list filters.
- Reads return a queryset (so the view can paginate) or a small frozen dataclass.
- Public functions are verbs: `create_booking`, `publish`, `list_rules`. Private ones start
  with `_`. A service file that grows too large is split by job into files named after the
  job (`search.py`, `references.py`, `lifecycle.py`), never into `utils.py`.

#### `models.py`, `urls.py`, `migrations/`

- `models.py`: this module's tables only. Inherit `TenantModel` (or `BaseModel`). Status
  enums are `TextChoices` with string values.
- `urls.py`: kebab-case, plural nouns, no trailing slash. Actions are `POST /things/{id}/verb`.
  Put the fixed paths (`rules/impact`) before the variable ones (`rules/<rule_id>`).
- `migrations/`: generated `000N_*.py`, plus a hand-written `*_db_rules.py` for row-level
  security and composite keys in the same merge request.

#### `kernel/`: what every module shares

Base views (`kernel/access.py`), `parse_input` / `build_input` (`kernel/serializers.py`),
`user_agent`, `uuid_param`, `datetime_param` (`kernel/params.py`), `paginate`
(`kernel/pagination.py`), errors, idempotency, tenant context. Rule: kernel imports **no**
module. If two modules need the same helper, it goes here; if only one needs it, it stays in
that module's `service.py` or in a file named after its job.

### 4. Where does X go? (quick lookup)

| I need to... | Put it in |
| --- | --- |
| Check a permission | The view, first line: `require_perm(request.access, perms.X)` |
| Validate the request body | A request serializer in `serializers.py` |
| Validate the **query string** (filters, sort) | A `*Query` serializer in `serializers.py` |
| **Apply a filter** to a list | `service.list_*(**filters)`: it builds the queryset. The serializer's `create()` maps validated names to the service's argument names |
| **Paginate** | The view calls `kernel.pagination.paginate(queryset, request.query_params, presenter)`. The service returns the queryset; the presenter shapes a page. Never `OFFSET`, never a hand-made cursor |
| **Order** a list | The queryset's order is set by `paginate` (`-id`, newest first, ids are UUIDv7). A different order needs a different cursor, so decide it with the lead first |
| Build response JSON | `presenters.py` |
| Check a business rule | `service.py` (or an engine file it calls) |
| Query the database | `service.py` (or a job-named file beside it, like `search.py`) |
| Call another module | Its `service.py`, from your `service.py` |
| Change a booking's status | Only `transition()` in `booking/lifecycle.py` |
| Send an email, call a gateway | After commit: an outbox event, or `transaction.on_commit()` |
| A constant used by one module | In that module's service or engine file, named and commented |
| A helper used by two modules | `kernel/` |
| A new error code | `kernel/errors.py` and the contract |
| A new event | `emit_event()` in the service, and `docs/domain/events.md` |
| A new permission | `kernel/permissions.py`, then the role sets in `users/constants.py` |

### 5. The order of work for one API

Follow these steps in order. Do not start code before step 1 is clear.

1. **Read.** The contract operation, the domain doc of the area ([domain/](domain/)),
   [Backend conventions](#backend-conventions) and the row of [The engines](#the-engines) you touch.
2. **Contract first.** Find or add the operation in `contracts/openapi.yaml`: path, request,
   response, error codes. A contract change needs the lead and one engineer per affected role.
   If the task needs a decision the docs do not give, stop and ask; do not invent it.
3. **Tables.** Missing table or column: model, `makemigrations`, hand-written `_db_rules`
   migration (RLS, same-tenant keys). Update [Backend data and tenancy](#backend-data-and-tenancy).
4. **Service function** (`service.py`): keyword-only arguments, `@transaction.atomic`,
   order inside: validate business rules, write, `transition()` or `record_status()`,
   `emit_event()`. Raise `kernel.errors` subclasses.
5. **Request serializer** (`serializers.py`), with `create()` if the service takes a command.
6. **Presenter** (`presenters.py`): `thing_json` and, for lists, `present_things`.
7. **View class** (`views.py`): permission, parse, one service call, response.
8. **URL** (`urls.py`).
9. **Tests** (`tests/`), written with the code, never after (section 8).
10. **Check:** `python scripts/dev.py check` (ruff, import-linter, pytest).
11. **Docs and tools:** engine row if a guarantee changed, [open-decisions.md](../core/docs/open-decisions.md)
    if you chose something the shared docs do not say, Postman scenario, `api-table-map.md`.
12. **Summary** in the merge request: what changed, what is undone or uncertain, which doc
    should change.

### 6. Writing code: the rules

#### Clean code

- **A function does one thing**, has a verb name, and fits on a screen. If you need a comment
  to say "now do the second part", it is two functions.
- **Names say the fact.** `starts_in_minutes`, not `diff`. No abbreviations the domain does
  not use. Booleans read as questions (`is_active`, `can_check_in`).
- **Early return and guard clauses** instead of deep nesting. Maximum about three levels.
- **No magic values.** A number or string that carries meaning gets a named constant or an
  enum.
- **Comments explain why**, never what. A comment that repeats the code is deleted.
- **No dead code, no commented-out code, no `TODO` without an owner and a ticket.**
- **No drive-by changes.** Do not refactor, rename or reformat code outside the task.
- **Prefer data to branching:** a mapping table (`MOVES`, a tuple of `(key, column)` pairs)
  over a chain of `if`.
- **Type hints on every public function.** Return types are honest (`X | None`, not `Any`
  when the shape is known).

#### DRY, applied

- Same three lines of request parsing in many views → `parse_input()` / `build_input()`.
- Same view with different service call → one base class with `perform = staticmethod(...)`.
- Same "request to command" mapping in two views → the serializer's `create()`.
- Same query in two services → one function in the owning module, called by the other.
- Do **not** merge two things that merely look alike but change for different reasons.

#### Data and tenancy

- Every tenant table inherits `TenantModel`; row-level security is on and **forced**.
- Never filter by tenant by hand "for safety" and never bypass RLS; the database enforces it.
- A foreign key to another tenant table is a composite key `(tenant_id, x_id)`.
- Not found in this tenant is `404`, never `403` (do not reveal other tenants' ids).
- No hard deletes of business rows: change a status (`ARCHIVED`, `CLOSED`).

#### Transactions and side effects

- A request is one transaction (`ATOMIC_REQUESTS`). Do not open `transaction.atomic()` for
  business reasons; use a savepoint only to survive an expected integrity error.
- Never call another system (mail, gateway, HTTP) inside the transaction.
- A change that others must hear about writes an outbox event in the same transaction.
- Race conditions are solved by the database (exclusion constraint, `SELECT ... FOR UPDATE`,
  `SKIP LOCKED`), not by a Python check followed by a write.

#### Time

- Store UTC; accept and return ISO 8601 with an offset (`AwareDateTimeField`).
- "The date D at site S" is local: convert with the site's `ZoneInfo`. Never add a fixed +7.
- `django.utils.timezone.now()` only; tests freeze or compute relative times.

#### Errors

- Raise the specific `kernel.errors` class (`ValidationFailed`, `BookingDenied`, `SlotTaken`,
  `InvalidTransition`, `StaleVersion`, `Forbidden`, `NotFound`). Never return `{status, data,
  message}` wrappers; the response is the bare contract object.
- `code` and `errors[].field` are the contract; messages are for humans and may change.

#### Security

- No secrets in code, tests, fixtures, commits or logs. Passwords and tokens are stored only
  as hashes.
- Every endpoint has a permission check or is deliberately public and throttled. A permission
  that depends on a site passes `site_id`.
- No new dependency without asking: name the package, why, and the alternative considered.

### 7. Naming

One naming table for the whole backend.

| Thing | Style | Example |
| --- | --- | --- |
| Python module, function, variable | `snake_case` | `list_bookings` |
| Class | `PascalCase`; request serializers end in `Request` or `Query` | `CreateBookingRequest`, `BookingListQuery` |
| View | `<Thing>View`, action views `<Verb><Thing>View` | `RuleDetailView`, `ApproveBookingView` |
| Presenters | `thing_json` (one), `present_things` (page, fetches) | `booking_json`, `present_bookings` |
| Service: write / read | verb / `list_`, `get_`, `*_qs` | `create_booking`, `list_rules` |
| Table | plural `snake_case` | `booking_allocations` |
| JSON field | `camelCase` (the contract) | `slotMinutes` |
| URL path | `kebab-case`, plural nouns | `/resource-types` |
| Event | past-tense `object.verb` | `booking.confirmed` |
| Permission | `object.verb` | `booking.check_in` |
| Error code / job type | `UPPER_SNAKE` | `SLOT_TAKEN`, `MARK_NO_SHOW` |

### 8. Tests

- Written **in the same merge request** as the code. No test, no merge.
- For every endpoint: the happy path over HTTP; each error code the contract lists; the
  tenant-isolation case (tenant B cannot see or do it); for an action, one wrong-state move
  returns `409`.
- For a list: filter, pagination (two pages, `nextCursor` ends as `null`), and the permission
  that limits what a member sees.
- Real PostgreSQL always (`pytest-django`). No SQLite, no mocking the database (RLS, the
  exclusion constraint and `SKIP LOCKED` are the point).
- Over HTTP through `APIClient` when the behaviour is visible to a client; direct service calls
  for engine internals (`test_lifecycle.py`, `test_rules_engine.py`).
- `@pytest.mark.django_db(transaction=True)` only when the code under test commits on purpose
  (login, refresh) or needs two connections (concurrency).
- Engine code (`rules/engine.py`, `config/policy.py`) is pure: test it directly with data.
- A test name states the fact: `test_reusing_a_refresh_token_ends_the_session`.
- Fixtures build worlds (`conftest.py`), tests state facts.
- `tests/test_module_layout.py` fails when `views.py`, `serializers.py` or `presenters.py`
  hold code that belongs in another file. Do not weaken it; move the code.

### 9. Definition of done (checklist)

- [ ] The contract operation exists and the response matches it.
- [ ] Each file holds only its own job (section 3); `test_module_layout.py` is green.
- [ ] The view has no query, no loop, no helper, no business `try/except`.
- [ ] Rules and queries are in `service.py`; the view calls it once.
- [ ] Writes are atomic and emit their event and history row in the same transaction.
- [ ] Tenant isolation holds; a missing record is `404`.
- [ ] Tests cover happy path, every contract error, tenant isolation, wrong state.
- [ ] `python scripts/dev.py check` is green (ruff, import-linter, pytest).
- [ ] No product-specific code, no secret, no new dependency without approval.
- [ ] Docs updated where behaviour changed; the summary lists what is undone or uncertain.

### 10. What a reviewer rejects at once

- A helper, constant or query in `views.py`.
- A response shape built in `serializers.py` or in `service.py`.
- A business rule inside a serializer's `validate()`.
- Reading `request.query_params` by hand instead of a `*Query` serializer.
- A service import of another module's `models.py` or `views.py`.
- Two service calls in one view method for one action.
- A booking status set outside `transition()`.
- A list endpoint that does not use `paginate`, or that uses `OFFSET`.
- A copied block of three lines or more that already exists elsewhere.
- A test that mocks the database, or no test at all.
- A contract change that is not in the merge request description.

## What the tests must cover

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

## Reading the code like a senior engineer

> For why each file exists, read [build-walkthrough.md](../core/docs/build-walkthrough.md) beside it.

A path through `core/api/` in the order that builds understanding fastest: contract and
rules first, then the spine of one request, then each engine from its purest file outwards,
then the tests that pin behaviour down. Each stop names the file, the question to answer
before moving on, and what to look for. About two hours with the code open; run
`python scripts/dev.py up` and `seed` first so you can poke at `http://localhost:8000/api/docs`
while reading.

Principle: **read the constraints before the code.** This codebase is shaped by a handful of
rules (one service call per request, `transition()` only, RLS, outbox). Once you hold them, most
files are predictable and you read them to confirm, not to discover.

### Stop 0: the constraints (15 min)

| Read | Question to answer |
| --- | --- |
| `../../CLAUDE.md` ("Rules for everyone") and `../../docs/backend.md` ("Backend rules") | What may a route do? What must a service do? Who may change status? |
| `../../docs/core-boundaries.md` | Why is there no `if product == …` anywhere, and what do you do instead? |
| `../../docs/api.md` ("Conventions", "Errors") | What does every response and every error look like? |
| `core/api/pyproject.toml` (`[tool.importlinter]`) | Which imports are forbidden? Find the two contracts. |

### Stop 1: the spine of a request (20 min)

Follow one `POST /bookings` with [One request, end to end](#one-request-end-to-end) beside you.

| File | Look for |
| --- | --- |
| `app/settings/base.py` | `ATOMIC_REQUESTS`, `MIDDLEWARE`, `REST_FRAMEWORK` (authentication class, exception handler). Everything downstream assumes these. |
| `app/urls.py` | How modules are mounted under `/api/v1/`; `healthz`. |
| `kernel/auth.py` | `AuthAdapter.verify()`: what a token must have. `JWTAuthentication.authenticate()`: how `sub` becomes a user without the kernel importing `modules.users` (`import_string`). |
| `kernel/access.py` | `TenantAPIView.initial()`: the exact order header → `SET LOCAL` → membership → `Access`. `require_perm()`: what a site-scoped permission means. |
| `kernel/errors.py` | The class per code; `problem_handler()`: how DRF's `ValidationError` becomes `errors[{field, message}]`. |
| `modules/booking/views.py` | `BookingListView.post`: count the lines; this is the whole pattern (permission, serializer, one call, response). |
| `kernel/idempotency.py` | Why the insert is in a savepoint; what differs between replay and conflict. |

Check yourself: without looking, say what status and `code` you get for a missing header, a
wrong tenant, a missing permission, a bad field, a taken slot.

### Stop 2: the lifecycle, the heart (20 min)

| File | Look for |
| --- | --- |
| `../../docs/domain/booking.md` ("The lifecycle") | The table of allowed moves. Keep it open. |
| `modules/booking/models.py` | `BookingStatus` (nine values, stored as-is), `BookingAllocation` (`effect`, `closed_at`): why allocations are rows, not a flag. |
| `modules/booking/lifecycle.py` | `MOVES` is the doc's table verbatim. Read `transition()` top to bottom: lookup → guards → status → effects → history → one event. Then `_effects()`: what each target status does to allocations and timers. `check_in_window()`, `cancel_deadline()`: policy values in seconds. |
| `modules/booking/migrations/0003_db_rules.py` | The generated `during` column and the exclusion constraint: the one line that makes double booking impossible. |
| `tests/test_lifecycle.py` | How 90 cases are generated from `MOVES`; the "every other move is 409" half. |

Check yourself: name the only function that writes `bookings.status`, and the three things it
always writes alongside.

### Stop 3: the pipeline (20 min)

| File | Look for |
| --- | --- |
| `../../docs/domain/booking.md` ("The pipeline") | The seven steps and "steps 1–6 only decide". |
| `modules/booking/service.py` | `BookingRequest`, `Evaluation`, `evaluate()`: find each step and the module it calls. `create_booking()`: where step 7 starts, the allocation insert and `SlotTaken`, `start_payment`, the `transition()` call and which move. `preview_booking()`: how little it adds. Then the actions (`approve` … `cancel`) and the payment side (`mark_paid`, `apply_payment_webhook`, `run_timer`). |
| `modules/booking/presenters.py` | `booking_json()`: where `history`, `appliedConfig` and `payment` come from. |
| `tests/test_bookings.py`, `tests/test_concurrency.py` | The race test: two threads, one slot, and the deadlock variant. |

### Stop 4: the engines the pipeline calls (30 min)

Read each from its pure file to its service.

| Engine | Pure file | Then | Question |
| --- | --- | --- | --- |
| Custom fields | `modules/config/fields.py` | `config/service.py: validate_values, add_fields, archive_field`; `config/models.py` | Why `pattern` instead of `format`? What does a record's `schema_id` point to and why does it never change? |
| Policies and versions | `modules/config/policy.py` | `config/service.py: publish_body`; `resources/service.py: update_flow_config, restore_policy_version` | Where does `STALE_VERSION` come from? Why is restore a new version? |
| Availability | `modules/availability/service.py: open_intervals, _subtract, free_slots` | `availability/search.py`; `availability/models.py` | Why are hours stored in local time while everything else is UTC? Why is `search.py` outside `service.py`? |
| Rules | `modules/rules/jsonlogic.py`, then `rules/engine.py` | `rules/service.py: check_rules, publish`; `docs/examples/rule.json` | How does "deny beats allow, specific scope wins" appear in `evaluate_rules()`? Where is the trace built? Why can a rule switch payment on but never off? |
| Payments | `modules/payments/service.py: quote, start_payment, record_webhook, refund_for` | `payments/views.py: PaymentWebhookView` | Why is the gateway message stored *before* it is checked? How does the tenant get set for a request with no JWT? |

### Stop 5: events, worker, timers (15 min)

| File | Look for |
| --- | --- |
| `../../docs/domain/events.md` | Why the outbox exists; "subscribers must cope with duplicates". |
| `modules/events/service.py` | `emit_event()` (in the caller's transaction), `subscribe`, `relay_batch()` (`SKIP LOCKED`, `processed_events`, retries). |
| `modules/events/consumers.py`, `modules/identity/consumers.py` | What a subscriber looks like; why the invitation e-mail is sent from here and not from the request. |
| `kernel/jobs.py`, `modules/booking/jobs.py` | `register_job`, `schedule_job`, `cancel_jobs`; each handler is a `transition()` as `SYSTEM`. |
| `worker/management/commands/run_worker.py` | `run_due_jobs()`: claim, `tenant_scope`, handler, done or retry. The loop. |
| `tests/test_worker.py`, `tests/test_flow_end.py` | "Delivered twice, processed once"; a no-show happening by itself. |

### Stop 6: tenancy and people (15 min)

| File | Look for |
| --- | --- |
| `kernel/db.py` | The SQL `enable_rls` emits, especially `NULLIF(...)` and `FORCE`; `same_tenant_fk`. |
| `infra/postgres/init.sql`, `tests/conftest.py: django_db_setup` | Why the role must not be superuser; how tests make sure of it. |
| `kernel/tenant_context.py` | `activate_tenant`, `tenant_scope`, `fresh_tenant_context`: the `ContextVar` and the bug it once had. |
| `modules/users/service.py` | `resolve_access()`: membership → grants; `user_from_claims()`: three ways a token maps to a user; `invite_member` → `accept_invitation`. `users/constants.py`: system roles from code. |
| `modules/users/migrations/0003_own_memberships.py` | The one RLS exception and when it applies. |
| `tests/test_auth_and_tenancy.py` | `test_a_request_leaves_no_tenant_behind`. |

### Stop 7: sign-in (10 min)

| File | Look for |
| --- | --- |
| `modules/identity/service.py` | `login()`: why it is not atomic and what it commits before raising. `refresh()`: family revocation on reuse. `issue_link` / `_use_link`: only hashes stored. `guest()`. |
| `kernel/access.py` | `ThrottledPublicAPIView`: no authentication, `AllowAny`, throttle scope `auth` (the base of the identity views). |
| `modules/identity/urls.py` | Which two views are `non_atomic_requests` and why. |
| `tests/test_identity.py` | Which tests need `transaction=True` and why. |

### Stop 8: the edges (10 min)

| File | Look for |
| --- | --- |
| `app/docs.py` | What the hub serves and refuses (`_safe_file`); why Swagger gets a modified copy of the contract. |
| `modules/tenancy/management/commands/seed_demo.py` | Everything goes through the same service functions as the API; the people and the password. |
| `scripts/dev.py`, `infra/compose.yaml`, `infra/compose.dev.yaml`, `.env.example` | How configuration reaches each process; what the local override changes (source mount, reload). |
| `Dockerfile`, `pyproject.toml`, `uv.lock` | What the image contains and how dependencies are pinned. |
| `.gitlab-ci.yml` | Which commands CI runs; `python scripts/dev.py check` mirrors them. |

### When you are done

You should be able to answer, from memory: the four headers a client may send and when; the
order of checks on a request; the only writer of booking status and its three side effects;
why double booking is impossible and what the loser sees; how a change becomes an event and
how the worker delivers it once; why a missing tenant setting returns nothing instead of
everything; what a module may import from another module.

Then pick the engine your task touches, open its row in [The engines](#the-engines), and read
its test file first: the tests are the behaviour you must keep.

## Documentation map

Every backend document, and nothing else to hunt for.

| Document | Role | Read it |
| --- | --- | --- |
| `docs/backend.md` (this file) | Rules, handbook and reading path: the one source of truth for writing backend code | First, and again before writing code |
| [build-history.md](../core/docs/build-history.md) | How the backend was built from an empty folder: order, reasons, what changed from the plan (short) | To understand why the code is the way it is |
| [build-walkthrough.md](../core/docs/build-walkthrough.md) | The same story folder by folder: why each folder and file was created, why it has its name, what each file does | When you work in a folder and want its reasons |
| [open-decisions.md](../core/docs/open-decisions.md) | Choices the code makes that the shared docs do not yet record, who must approve them, and the known gaps | Before changing a convention; when you choose something the docs do not say |
| [api-table-map.md](../core/docs/api-table-map.md) | For each operation, the tables it reads and writes (generated, do not edit by hand) | Looking up what an endpoint touches |
| [core/api/README.md](../core/api/README.md) | The short entry page of the package: run, layout, dependencies | When you open the `core/api/` folder |
| `http://localhost:8000/api/docs` | Swagger UI, ReDoc, the contract and every markdown file, when the stack runs | While you try an endpoint |

Shared docs this guide depends on, owned by the lead and both roles: [api.md](api.md),
[domain/booking.md](domain/booking.md), [domain/rules.md](domain/rules.md),
[domain/configuration.md](domain/configuration.md), [domain/events.md](domain/events.md),
[core-boundaries.md](core-boundaries.md), [architecture.md](architecture.md),
[operations.md](operations.md), [decisions.md](decisions.md).

The team's notes folder next to this repository (`../../docs/`, Vietnamese) holds the API test
scenario, the flow diagram, the database design and the Postman collection that proves the API.
`api-table-map.md` is generated from that scenario.

### Keeping the documents true

- A merge request that changes a folder, a file's role, an engine or a convention updates the
  matching section of this file. Reviewers check it like code.
- The root `README.md` is generated from `docs/`: run `python scripts/merge-docs.py` after any
  change here.
- `api-table-map.md` is generated: run `python docs/postman/trace/trace_run.py` then
  `python docs/postman/flows_build.py` from the notes folder after changing the scenario.
- Anything that changes what the frontend relies on (an endpoint, an event, an error code)
  belongs in a shared doc and in the contract.
