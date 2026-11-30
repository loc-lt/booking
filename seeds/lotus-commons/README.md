# Lotus Commons building demo

A fictional shared building in Ho Chi Minh City, using `Asia/Ho_Chi_Minh` and VND.
It is a configuration stress test with realistic examples, not a claim that every
business requirement is implemented. All names, contact details and payments are synthetic.

## Load and inspect

With the shared mock API running on port 4000:

```sh
python scripts/seed-dataset.py seeds/lotus-commons/dataset.json --dry-run
python scripts/seed-dataset.py seeds/lotus-commons/dataset.json --verify \
  --report .cache/seeds/lotus-commons-report.json
```

Select **Lotus Commons · Shared Building** on Sites, Resources, Services and the
booking calendar. Resource types, forms and rules use the **LC ·** prefix.
Search Forms for `LC` to see only this dataset's forms.

Bookings and dated exceptions start on the next Monday at least seven days from
initial seeding. The report's `startDate` is **day 0** in the scenarios below. Open
that week in the calendar: the dataset deliberately does not fill today's calendar
with historical bookings or force bookings into impossible lifecycle states.
`--start-date YYYY-MM-DD` pins a date for a fresh seed run; choose a future Monday.
The first anchor is retained on reruns so dates and bookings do not drift.

Existing data is preserved. The runner uses public endpoints, paginates lists,
resolves symbolic references and records completed setup actions in `.cache/seeds/`.
Rerunning keeps existing records and operator edits. Interrupted setup resumes its
unfinished actions. Keep the state file: it identifies records created by this
runner and prevents setup actions from being replayed. Existing matching records
not owned by the runner are never reconfigured. Ambiguous matches stop the run.
Do not run two copies against the same target concurrently.

A restarted mock loses its in-memory data; run the same command to repopulate it.
No reset, deletion, outgoing invitation, real charge, or gateway callback is part of
this seed. The demo's “cash” payments only exercise local bookkeeping.
`--no-bookings` loads configuration only; checks involving occupied slots require
bookings. Existing unrelated tenant-wide rules can affect these cases; use an
isolated mock for a clean baseline if your current rules override the examples.

For the authenticated backend, set `BOOKING_API_TOKEN` and `BOOKING_TENANT_ID` in
the environment, and use:

```sh
python scripts/seed-dataset.py seeds/lotus-commons/dataset.json \
  --api-url http://localhost:8000/api/v1 --profile backend --no-bookings
```

Use an existing demo tenant configured for VND. This command does not create a
new tenant or change its currency. The backend profile omits features that its
API currently rejects or interprets differently: two payment-policy specimen
types/resources, type-wide blackouts, mock-specific quota conditions, and the
mock booking/check scenarios. It adds the backend-only attendee capacity rule and
weekly usage example. Automated backend tests exercise the same configuration,
actual staff/guest roles, and the fixed-price extra limitation.

## Inventory

| Area | Data and purpose |
| --- | --- |
| Whole building | 1 site; floor/zone/accessibility attributes; 25 resource types |
| Basement | 24 car bays, 36 motorcycle bays, 12 bicycle racks, 4 EV bays; distinct prices and early/late hours |
| Ground floor | Reception context, 150-person event hall, 18 lockers, equipment pickup |
| First floor | 6 small meeting rooms, 2 training rooms, prepaid workshop suite |
| Second floor | 80 hot desks, 8 phone booths, 2 staff-only wellness rooms |
| Third floor | 40 hot desks, 12 members-only dedicated desks, 4 private day suites |
| Fourth floor | 4 larger meeting rooms, 2 boardrooms, 2 podcast studios, managed conference and production suites |
| Rooftop | Terrace with its own afternoon/evening schedule and private-event closure |
| Portable equipment | 4 projectors, 3 mobile TVs, 2 printers, 3 AV kits, 6 laptops; one projector under maintenance |
| Installed amenities | 14 descriptive resources: Wi-Fi, wired network, TV, whiteboard, monitors, accessibility, furniture and comfort features; inactive for direct booking |
| Total resources | 293 in the mock; 291 in the backend profile; 120 hot desks test pagination and bulk actions across 100-record batches |
| Extras | 29 entries: 11 services, 11 items including an inactive seasonal item, 7 equipment offerings including one under maintenance |
| Forms | 10: 9 published, including one with unpublished draft edits; 1 draft-only form |
| Rules | 32 in the mock / 33 in the backend; site, type and resource scopes; role access, payment, approval, duration, advance-window and disabled quota examples |
| Exceptions | 11 in the mock / 10 in the backend: site closure, resource maintenance, type closure, Sunday extra opening, overlapping opening/closure and one-off reopening |
| Example bookings | 20 mock bookings, including unpaid holds, paid/confirmed, pending approval, approval-before-payment, unpaid after-use payment, rejected and cancelled cases |

The managed conference and production packages deliberately demonstrate paid
policies applying to **everyone**, including staff. They are policy comparison
cases, not examples of a working staff exemption.

## Staff, members, guests and pricing

The normal resource types have `payment.mode = none` **and a configured amount**.
A type-scoped rule requires payment when none of `owner`, `admin`, `staff` or
`employee` is present. Thus base resource use is free internally and charged
externally. Rates are illustrative: a meeting room is VND 200,000/hour, a hot desk
VND 30,000/hour, a car bay VND 25,000/hour, and a private suite VND 1,500,000/booking.
There are no taxes, deposits or daily caps hidden in these numbers.

Dedicated desks require a staff/employee, `member`, or `premium_member` role.
Wellness rooms require an internal role. Membership here means an access role;
it does not create a paid subscription, included-hours balance or expiry job.
`personas.json` defines ten personas and their intended outcomes. They are **not
login accounts**. In particular, the mock ignores the booker's real role and
always evaluates bookings as a guest. Creating fake member IDs would not solve
that limitation, so the seeder does not do it.

Extras use fixed per-booking unit prices. Multiple equipment extras can be selected
in one booking, but a particular projector can only have quantity one. Snacks,
drinks and services can have larger quantities. A quantity maximum is per booking,
not stock inventory or staff availability.

**Unmet requirement:** internal staff selecting a paid extra still receive its
nonzero catalog price in the quote. A `none` payment policy can avoid collecting
money, but does not make that quoted extra free. Per-role extra pricing and
membership allowances need a real pricing capability, not duplicate catalogs or
a user-entered “I am staff” question.

## Guided scenarios

### Resource management and assignment

| Try | Expected result |
| --- | --- |
| Open Hot desk at the building and select all 120 | Selection spans pages; activate/deactivate works in batches; restore afterward |
| Bulk assign a published form to several desks | Resource overrides update; type defaults stay unchanged |
| Assign a form to multiple types from below Live preview | The published form becomes their default; existing individual overrides remain |
| Edit `LC · Meeting details`, save draft, then inspect a new booking | Bookers retain the published questions until Publish |
| Inspect `LC · Quick reservation` | Published v1 and a saved unpublished draft coexist |
| Try assigning the draft accessibility form | Assignment should be unavailable until it is published |
| Inspect F4 Meeting room L004 | Uses Hosted visitor instead of the meeting-type form |
| Inspect F2 Hot desk 080 and phone booths | Explicit no-form overrides suppress type questions |
| Edit a small meeting room's amenities | Multi-reference choices display installed facilities; no extra price or reservation is created |
| Inspect amenity resources | Not directly bookable; still useful as descriptive references |
| Deactivate F3 Hot desk 040 / B1 Car bay 024 | Already inactive examples reject new bookings |
| Inspect Projector 004 | Under maintenance; its extra is visible as a configured offering but cannot be booked |
| Delete a type with resources | Dependency check blocks deletion; bulk delete can be used after settling bookings and equipment dependencies |
| Delete a resource with a future booking | Blocked until its booking is settled; booking history must remain |
| Delete equipment offered as an extra | Equipment dependency must be handled first |
| Move a free resource to another site | Site schedules/default offerings should re-resolve; a resource with unsettled bookings cannot move |

### Extras and forms

| Try | Expected result |
| --- | --- |
| Book a small room + two distinct equipment extras + snacks | One parent booking, combined quote and equipment reservations |
| Book the same projector directly while an extra reserves it | Conflict; no double booking |
| Select projector A for a second overlapping room booking | Conflict; the primary room is free but the equipment is not |
| Select coffee quantity 61 | Rejected; maximum 60 per booking |
| Select equipment quantity 2 / duplicate an extra ID | Rejected |
| Select inactive seasonal fruit platter | Unavailable for new bookings |
| Inspect F1 Meeting room S001 | Inherits defaults, excludes cleaning, adds recording assistance |
| Inspect F4 Meeting room L004 | Excludes coffee/tea and adds reception plus the maintenance-projector example |
| Add a new type-default service | All inheriting resources at this site see it; exclusions remain |
| Edit an extra's price after booking | Existing booking snapshot retains its original price; a new quote uses the new price |
| Submit a stale expected form version | Rejected with `STALE_VERSION`; reload questions |
| Submit a stale expected total | Creation must require reviewing the new quote |
| Omit required meeting purpose/attendees | Field validation rejects the booking |
| Use unknown select values or excessive attendees | Field validation rejects invalid values; actual room-seat comparison is a backend-only rule |
| Enter event contact, URL, phone, number, date/time and dietary answers | Exercises all 14 supported field types across forms and resource attributes |
| Select destination/related rooms in equipment/visitor forms | Descriptive reference only; those rooms are not reserved |
| Rename a saved option | Label changes, existing stored value remains valid |

### Schedules, rules and policies

| Try | Expected result |
| --- | --- |
| Book a room on a normal Sunday (day 13) | Closed |
| Book during Sunday open house (day 6, 09:00–17:00) | Extra opening makes it available |
| Book S003 during day 6, 12:00–14:00 | Safety blackout wins over the extra opening |
| Book any resource during day 1, 14:00–15:00 | Whole-building fire drill blocks it, including parking with its own hours |
| Book S002 on day 2, 08:00–18:00 | Room repainting blocks it |
| Book hot desks on day 3, 08:00–10:00 | Type-scoped closure blocks them in the mock; backend profile omits this unsupported scope |
| Book S006 on a normal weekday | Empty weekly override means closed |
| Book S006 on day 2, 10:00–12:00 | Explicit one-off opening permits it |
| Reserve projector A on day 4, 10:00–12:00 | Equipment calibration blocks direct and extra reservations |
| Start immediately after a room booking | Turnaround buffer blocks the overlap |
| Book staff wellness room during 12:00–13:00 | Split schedule lunch closure applies (use a staff identity on the backend) |
| Book a guest meeting over two hours / 30 days or more ahead | Role-based denial with rule reason |
| Start an external booking at 19:00 | Approval is added; guest payment is still required |
| Book a boardroom/event hall | Approval policy applies; guest payment happens before review on normal conditional-payment types |
| Enable the disabled quota example | Mock: two active starts in next 30 days; backend: three bookings in the requested ISO week. These are different example rules, not equivalent implementations |
| Inspect prepaid workshop / managed conference / production | Compare upfront, after-approval and pay-before-completion policies; latter two are mock-only |
| Cancel a paid booking | Refund tier uses the saved policy; operator cancellation can have broader rights than self-cancellation |
| Try self check-in well before the opening window | Denied; repeat within 30 minutes before the start |
| Front desk checks in a staffed event | Staff permission path should work; self-check-in policy must be enforced by the real backend |
| Let a paid hold expire / miss check-in / reach end time | Real backend worker should drive expired/no-show/completed transitions; the shared mock does not run those timers |

The 40 machine-readable `checks` in `dataset.json` run **read-only previews** with
`--verify`. They assert totals, expected form errors, resource/equipment conflicts,
quantity limits, opening/blackout precedence and policy outcomes. They neither
send payments nor modify bookings. The report distinguishes these checks from the
manual scenarios above; manual entries are acceptance cases, not assertions that
have already been run.

## Gaps exposed by this dataset

| Priority | Requirement | Current boundary / next capability |
| --- | --- | --- |
| High | Free equipment and services for employees, paid for guests | Extras have one fixed price. Add trusted actor-based extra pricing/waivers and quote snapshots; never trust a form answer for identity |
| High | Real staff/member/guest comparison in the demo | Mock hardcodes guest roles. Use actual backend identities or a deliberate mock persona switcher |
| High | Payment timing parity | Frontend/mock support `confirm` and `complete`; backend request serializer currently accepts only `none`/`upfront`. Seed profiles explicitly separate these |
| High | Type-wide blackouts in the backend | Backend exception serializer has site/resource scope only and would ignore `resourceTypeId`, broadening the closure. Backend seed skips that record entirely |
| High | Subscription membership and included hours | Roles express eligibility; recurring billing, expiry, allowances, rollover and credits are not available booking features. Provision `employee` separately from operational `staff` permissions |
| Medium | Member discounts, peak pricing, daily parking caps | Current base prices are fixed per booking or per hour. `set_price`, packages and conditional extras are not implemented |
| Medium | Snack stock, print-page metering and cleaning capacity | `maxQuantity` is only a per-booking bound. Services/items have no inventory, replenishment or fulfillment lifecycle |
| Medium | Equipment pool, any available projector, per-hour equipment extra | Each equipment extra points to one specific exclusive resource and has a fixed unit charge per booking |
| Medium | Shared room capacity / access passes | The public create-type API does not configure a capacity/access-pass booking mode. Every desk/bay here is exclusive; a room's capacity does not allow multiple independent bookings |
| Medium | Attendee count versus room capacity | Backend can compare form/resource fields in JSONLogic; mock context lacks those fields. Rule is backend-only |
| High | Editing arbitrary rule conditions in the console | The condition builder drops unrecognized JSONLogic clauses. The backend-only attendee comparison and weekly quota examples must be managed through the API until editing preserves unsupported clauses |
| Medium | Usage quotas across engines | Backend has daily/weekly counts; mock uses active-start windows. Equivalent quota authoring/semantics need alignment |
| Medium | Booking recurrence, rescheduling, host sponsorship | No current public recurrence API; no linked host-paid visitor flow. Do not fake these with unrelated independent bookings |
| Medium | File upload, conditional questions and consent enforcement | File fields are rejected. Form sections/conditional visibility and cross-field validation are not configured here; a required boolean is not automatically a “must accept” legal-consent rule |
| Medium | Gate access, QR check-in, visitor badges, notifications | These integrations are not proved by a descriptive field or a name-badge extra. They need actual APIs/device/message delivery paths |
| Medium | Accurate lifecycle timers in local mock | No worker for real-time hold expiry/no-show/auto-complete. Future seed examples deliberately avoid fabricated historical states |
| Medium | Taxes, invoicing, deposits, corporate billing | Payment collection examples are not tax invoices, security deposits or recurring billing |

Suggested order after reviewing the building: resolve pricing/identity and backend
parity first, then membership entitlements and pooled equipment/inventory. Keep
these as reusable capabilities rather than special cases for this building.
