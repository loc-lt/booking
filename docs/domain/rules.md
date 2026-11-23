# Rules

A rule is **scope + condition + consequence + priority**, with an optional **limit** on deny rules. Tenants combine these predefined parts; they never write new ones. Example: [examples/rule.json](../examples/rule.json).

| Part | Values |
| --- | --- |
| Scope | Tenant (`{}`), or one of `siteId`, `resourceTypeId`, `resourceId` |
| Condition (`when`) | JSONLogic over a fixed context: `booking`, `resource`, `user`, `user.roles`, `time`, `usage`. Absent = always |
| Consequence | `deny`, `require_approval`, `require_payment`, `set_price` (D-008) |
| Limit (deny only, optional) | `max_duration {minutes}`, `max_advance {days}`, `quota {per: day\|week, maxBookings?, maxMinutes?}` |
| Priority | Higher runs first |
| `label`, `message`, `enabled` | Name in the console; text shown to the member on a deny (defaults to `label`); `false` keeps the rule without applying it |

`user.roles` holds the member's role codes in the tenant (`owner`, `admin`, `staff`, `member`, `guest`, and the tenant's own roles). There is no separate "groups" concept.

An earlier version of this model had a `stage` (`eligibility`/`limits`/`approval`) and an `effect` object. Both are gone: `eligibility` and `limits` both denied, so one `deny` consequence loses nothing; "only these roles" (`allowed_groups`) is a deny with a negated `when`. Stored rule sets were converted by migration `rules/0003`.

### What each consequence does

| Consequence | Without `limit` | With `limit` |
| --- | --- | --- |
| `deny` | The booking is refused when `when` matches | `when` decides who the limit applies to; the booking is refused only when it exceeds the limit |
| `require_approval` | Adds approval on top of the resource type's `flowConfig.confirmation` | Not allowed |
| `require_payment` | Makes this booking paid even when the type is free (`payment.mode: none`); the price is still the type's `flowConfig.payment.amountMinor` | Not allowed |

Rules can only switch approval and payment **on**, never off: one source turns them on, so two rules can never disagree about it. A tenant that wants "always paid, except our team" sets the type free and writes one `require_payment` rule for everyone not in the team role. `flowConfig.confirmation` and `flowConfig.payment.mode` stay the no-exceptions default; rules handle the exceptions.

A `require_payment` rule scoped to a resource type or resource that has no price is rejected at publish (`VALIDATION_FAILED` on `rules[i].consequence`). With a tenant or site scope the type is only known at booking time; a type without a price then stays free.

The resource type's own limits (`flowConfig.limits`: min and max duration, lead time, booking window) stay where they are. They apply to everyone; rules add per-role or per-condition limits on top.

## How rules are evaluated

1. Load the enabled published rules for the booking's scope, most general first: tenant → site → resource type → resource.
2. Build the context from the fixed keys above.
3. Evaluate every enabled rule's condition in one pass, highest priority first, and collect the consequences: each matching `deny` adds a reason, any `require_approval` or `require_payment` match sets that flag.
4. Resolve conflicts: deny beats allow. For `max_duration` and `max_advance`, the most specific matching scope wins, so a room can allow longer than the tenant-wide limit; quotas are each checked.
5. Return a decision and a **trace** naming every rule that ran and what it did. A condition that cannot be evaluated denies instead of silently allowing.

`require_payment` sits alongside the resource type's payment policy ([booking.md](booking.md)), not instead of it: it can push a booking the policy wouldn't otherwise gate into `awaiting_payment`, the same way `require_approval` can add approval on top of a policy that doesn't ask for it. It never skips a payment the policy already takes earlier (e.g. `upfront`'s hold at submit).

A `set_price` rule sets the booking's price when its condition matches — the mechanism behind dynamic pricing: peak/off-peak, weekday/weekend, seasonal or customer-segment rates (D-008). Unlike `deny`, `require_approval` and `require_payment`, which all accumulate across every matching rule, only the highest-priority matching `set_price` rule sets the price — prices never stack. Without a match, the resource type's base price plan applies. A `set_price` rule carries `price {amountMinor, per: booking|hour}` and no other rule may. The pipeline quotes with the matching rule's price instead of the type's, even when the type is free: the amount is recorded on the booking (an invoicing product reads it) and money is taken only if the payment mode takes it. With payment mode `credits` the price is a number of credits.

The same rules run in Python (the server's decision) and in the browser (admin impact checks). A shared file of example rules and expected results runs against both evaluators in the pipeline, so they can never disagree silently.

## Storing and publishing

A tenant's rules are **one rule set with a version**. `PUT /rules` publishes the whole set with `baseVersion` (stale → `STALE_VERSION`); `GET /rules/versions` and `GET /rules/versions/{v}` show history. Each booking records the rule set version it was checked against, so rolling back is publishing an older set again.

The contract also lists per-rule operations that the console uses (`POST /rules`, `PATCH` and `DELETE /rules/{ruleId}`, `GET /rules` as a filtered list, `POST /rules/impact`). The backend publishes whole sets only and does not implement them yet.

## The condition builder's clause types

The console's condition builder composes a rule's `when` as an AND of clauses over the fixed context, rather than hand-written JSONLogic. Each clause type maps onto a distinct part of that context:

| Clause | Expresses | Compiles to |
| --- | --- | --- |
| Member is in group | Membership in one or more groups, with an is / is not toggle | `in`/`or` over `user.roles`, optionally negated |
| Booking duration | A numeric comparison against the booking's length | A comparison over `booking.durationMinutes` |
| Booking start hour | A numeric comparison against the booking's start hour | A comparison over `booking.startHour` |
| Booking starts within/after | How soon (or how far out) the booking starts, in minutes or days | A comparison over `booking.startsInMinutes` |
| Max active bookings | Whether the member is already at (or over) a cap of N active bookings starting within the next M days — e.g. "max 2" denies a 3rd attempt once 2 are already upcoming | A comparison over a windowed count of `usage.activeBookingStarts` |

A rule wanting both a minimum and a maximum notice period (e.g. "at least 1 hour, at most 30 days ahead") adds two separate rules, one per bound — a single AND-combined condition can't express an either/or.

## Limits

- No loops, no external calls inside conditions, and at most 200 rules per set. Anything beyond that is an extension.
- AI-written rules come from the AI service ([ai.md](../ai.md)) through the core, as drafts in the condition builder's clause form. The core validates them against the rule schema, the admin can check their impact, and a person publishes them. The model never publishes.

## Impact analysis before publishing

Before publishing a rule (new or edited), an admin can check its impact: pick a time range, and the candidate rule's condition runs against the tenant's real bookings that overlap that range and fall within the rule's scope, reporting how many of them it matches and what would happen to them (`deny` → rejected, `require_approval` → newly needs approval, `require_payment` → newly needs payment).

This is purely informational: it's a dry run over steps 3–5 of the pipeline ([booking.md](booking.md)), reporting what the rule *would* do if those same booking patterns were attempted again. Publishing a rule never retroactively re-evaluates or changes a booking already made, same as resource-type config changes (see [configuration.md](configuration.md)).
