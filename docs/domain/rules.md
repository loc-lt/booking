# Rules

A rule is **scope + condition + consequence + priority**: what the condition compares, and what happens when it matches — chosen directly, not inferred from a pipeline position. Example: [examples/rule.json](../examples/rule.json).

| Part | Values |
| --- | --- |
| Scope | Tenant, site, resource type or resource |
| Condition (`when`) | JSONLogic over a fixed context: `booking`, `resource`, `user`, `user.roles`, `time`, `usage` |
| Consequence | `deny`, `require_approval`, `require_payment` or `set_price` — what happens when the condition matches |
| Priority | Higher runs first |

## How rules are evaluated

1. Load the published rules for the booking's scope, most general first: tenant → site → resource type → resource.
2. Build the context from the fixed keys above.
3. Evaluate every enabled rule's condition, highest priority first, and collect the consequences: `deny` matches become reasons the booking is blocked; any `require_approval` match sets the approval flag; any `require_payment` match sets the payment flag.
4. Resolve conflicts: deny beats allow; ties go to the more specific scope.
5. Return a decision and a **trace** naming every rule that matched and what it did.

`require_payment` sits alongside the resource type's payment policy ([booking.md](booking.md)), not instead of it: it can push a booking the policy wouldn't otherwise gate into `awaiting_payment`, the same way `require_approval` can add approval on top of a policy that doesn't ask for it. It never skips a payment the policy already takes earlier (e.g. `upfront`'s hold at submit).

A `set_price` rule sets the booking's price when its condition matches — the mechanism behind dynamic pricing: peak/off-peak, weekday/weekend, seasonal or customer-segment rates (D-004). Unlike `deny`, `require_approval` and `require_payment`, which all accumulate across every matching rule, only the highest-priority matching `set_price` rule sets the price — prices never stack. Without a match, the resource type's base price plan applies.

An enabled `require_payment` rule can only be published when every resource type its current scope reaches has a positive `flowConfig.payment.amountMinor`. The console rejects an unpriced scope immediately instead of publishing a rule that would silently make no difference. Disabled drafts may be saved first, but the same validation runs when they are enabled.

The same rules run in Python (the server's decision) and in the browser (admin impact checks). A shared file of example rules and expected results runs against both evaluators in the pipeline, so they can never disagree silently.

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

- No loops, no external calls inside conditions, and a cap on rules per consequence. Anything beyond that is an extension.
- AI-written rules come from the AI service ([ai.md](../ai.md)) through the core, as drafts in the condition builder's clause form. The core validates them against the rule schema, the admin can check their impact, and a person publishes them. The model never publishes.

## Impact analysis before publishing

Before publishing a rule (new or edited), an admin can check its impact: pick a time range, and the candidate rule's condition runs against the tenant's real bookings that overlap that range and fall within the rule's scope, reporting how many of them it matches and what would happen to them (`deny` → rejected, `require_approval` → newly needs approval, `require_payment` → newly needs payment).

This is purely informational: it's a dry run over steps 3–5 of the pipeline ([booking.md](booking.md)), reporting what the rule *would* do if those same booking patterns were attempted again. Publishing a rule never retroactively re-evaluates or changes a booking already made, same as resource-type config changes (see [configuration.md](configuration.md)).
