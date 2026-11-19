# Implementation guide: how to build a feature or an API

For anyone writing code in `core/api/`. This page gathers, in one place, the rules for
building a feature the way a senior engineer would: what to do first, which file does what,
where a filter, a pagination, a permission or a query goes, and what a reviewer rejects.

It does not replace the other pages, it points to them:
[conventions.md](conventions.md) (module template, errors, time, tests),
[request-lifecycle.md](request-lifecycle.md) (what happens to one request),
[structure.md](structure.md) (every folder and file), [engines.md](engines.md) (the guarantees),
[backend.md](../../docs/backend.md) (the shared rules). If this page and the code disagree,
fix one of them in the same merge request.

## 1. The five principles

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

## 2. The layers and their direction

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

## 3. The role of each file (exactly)

### `views.py`: declare View classes, nothing else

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

### `serializers.py`: the request's shape

- Classes only, camelCase fields exactly as the contract.
- `validate()` checks **shape across fields** (exactly one of A or B). It never checks a
  business rule and never touches the database.
- A serializer may turn its validated data into the command the service takes, by
  implementing `create()` (`CreateBookingRequest.create()` returns a `BookingRequest`). Then
  the view calls `build_input(...)` and never rebuilds the command by hand.
- Query strings get a serializer too (`BookingListQuery`): a filter is validated here, not
  read raw from `request.query_params` in a view.

### `presenters.py`: the response's shape

- Plain functions: `thing_json(obj)` builds one object's JSON; `present_things(rows)`
  fetches what the shape needs for a page and returns a list. Used as the `serialize`
  argument of `paginate`.
- Plain functions, not `ModelSerializer`: responses are assembled from several tables and the
  contract's names differ from the columns.
- If a response needs data from another module, ask that module's `service.py` (preferably one
  batch call for the whole page, not one query per row).

### `service.py`: the only file other modules import

- Keyword-only arguments. `@transaction.atomic` on anything that writes.
- Raises `kernel.errors.*` when a rule is broken; never returns an error value.
- Holds **every query and every business rule**, including list filters.
- Reads return a queryset (so the view can paginate) or a small frozen dataclass.
- Public functions are verbs: `create_booking`, `publish`, `list_rules`. Private ones start
  with `_`. A service file that grows too large is split by job into files named after the
  job (`search.py`, `references.py`, `lifecycle.py`), never into `utils.py`.

### `models.py`, `urls.py`, `migrations/`

- `models.py`: this module's tables only. Inherit `TenantModel` (or `BaseModel`). Status
  enums are `TextChoices` with string values.
- `urls.py`: kebab-case, plural nouns, no trailing slash. Actions are `POST /things/{id}/verb`.
  Put the fixed paths (`rules/impact`) before the variable ones (`rules/<rule_id>`).
- `migrations/`: generated `000N_*.py`, plus a hand-written `*_db_rules.py` for row-level
  security and composite keys in the same merge request.

### `kernel/`: what every module shares

Base views (`kernel/access.py`), `parse_input` / `build_input` (`kernel/serializers.py`),
`user_agent`, `uuid_param`, `datetime_param` (`kernel/params.py`), `paginate`
(`kernel/pagination.py`), errors, idempotency, tenant context. Rule: kernel imports **no**
module. If two modules need the same helper, it goes here; if only one needs it, it stays in
that module's `service.py` or in a file named after its job.

## 4. Where does X go? (quick lookup)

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

## 5. The order of work for one API

Follow these steps in order. Do not start code before step 1 is clear.

1. **Read.** The contract operation, the domain doc of the area ([domain/](../../docs/domain/)),
   [conventions.md](conventions.md) and the row of [engines.md](engines.md) you touch.
2. **Contract first.** Find or add the operation in `contracts/openapi.yaml`: path, request,
   response, error codes. A contract change needs the lead and one engineer per affected role.
   If the task needs a decision the docs do not give, stop and ask; do not invent it.
3. **Tables.** Missing table or column: model, `makemigrations`, hand-written `_db_rules`
   migration (RLS, same-tenant keys). Update [data-and-tenancy.md](data-and-tenancy.md).
4. **Service function** (`service.py`): keyword-only arguments, `@transaction.atomic`,
   order inside: validate business rules, write, `transition()` or `record_status()`,
   `emit_event()`. Raise `kernel.errors` subclasses.
5. **Request serializer** (`serializers.py`), with `create()` if the service takes a command.
6. **Presenter** (`presenters.py`): `thing_json` and, for lists, `present_things`.
7. **View class** (`views.py`): permission, parse, one service call, response.
8. **URL** (`urls.py`).
9. **Tests** (`tests/`), written with the code, never after (section 8).
10. **Check:** `python scripts/dev.py check` (ruff, import-linter, pytest).
11. **Docs and tools:** engine row if a guarantee changed, [open-decisions.md](open-decisions.md)
    if you chose something the shared docs do not say, Postman scenario, `api-table-map.md`.
12. **Summary** in the merge request: what changed, what is undone or uncertain, which doc
    should change.

## 6. Writing code: the rules

### Clean code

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

### DRY, applied

- Same three lines of request parsing in many views → `parse_input()` / `build_input()`.
- Same view with different service call → one base class with `perform = staticmethod(...)`.
- Same "request to command" mapping in two views → the serializer's `create()`.
- Same query in two services → one function in the owning module, called by the other.
- Do **not** merge two things that merely look alike but change for different reasons.

### Data and tenancy

- Every tenant table inherits `TenantModel`; row-level security is on and **forced**.
- Never filter by tenant by hand "for safety" and never bypass RLS; the database enforces it.
- A foreign key to another tenant table is a composite key `(tenant_id, x_id)`.
- Not found in this tenant is `404`, never `403` (do not reveal other tenants' ids).
- No hard deletes of business rows: change a status (`ARCHIVED`, `CLOSED`).

### Transactions and side effects

- A request is one transaction (`ATOMIC_REQUESTS`). Do not open `transaction.atomic()` for
  business reasons; use a savepoint only to survive an expected integrity error.
- Never call another system (mail, gateway, HTTP) inside the transaction.
- A change that others must hear about writes an outbox event in the same transaction.
- Race conditions are solved by the database (exclusion constraint, `SELECT ... FOR UPDATE`,
  `SKIP LOCKED`), not by a Python check followed by a write.

### Time

- Store UTC; accept and return ISO 8601 with an offset (`AwareDateTimeField`).
- "The date D at site S" is local: convert with the site's `ZoneInfo`. Never add a fixed +7.
- `django.utils.timezone.now()` only; tests freeze or compute relative times.

### Errors

- Raise the specific `kernel.errors` class (`ValidationFailed`, `BookingDenied`, `SlotTaken`,
  `InvalidTransition`, `StaleVersion`, `Forbidden`, `NotFound`). Never return `{status, data,
  message}` wrappers; the response is the bare contract object.
- `code` and `errors[].field` are the contract; messages are for humans and may change.

### Security

- No secrets in code, tests, fixtures, commits or logs. Passwords and tokens are stored only
  as hashes.
- Every endpoint has a permission check or is deliberately public and throttled. A permission
  that depends on a site passes `site_id`.
- No new dependency without asking: name the package, why, and the alternative considered.

## 7. Naming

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

## 8. Tests

- Written **in the same merge request** as the code. No test, no merge.
- For every endpoint: the happy path over HTTP; each error code the contract lists; the
  tenant-isolation case (tenant B cannot see or do it); for an action, one wrong-state move
  returns `409`.
- For a list: filter, pagination (two pages, `nextCursor` ends as `null`), and the permission
  that limits what a member sees.
- Real PostgreSQL always. No SQLite, no mocking the database (RLS, the exclusion constraint
  and `SKIP LOCKED` are the point).
- Engine code (`rules/engine.py`, `config/policy.py`) is pure: test it directly with data.
- A test name states the fact: `test_reusing_a_refresh_token_ends_the_session`.
- Fixtures build worlds (`conftest.py`), tests state facts.
- `tests/test_module_layout.py` fails when `views.py`, `serializers.py` or `presenters.py`
  hold code that belongs in another file. Do not weaken it; move the code.

## 9. Definition of done (checklist)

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

## 10. What a reviewer rejects at once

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
