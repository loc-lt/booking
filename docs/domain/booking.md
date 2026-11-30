# Booking: pipeline, lifecycle, policies

A booking request is first **evaluated** by the pipeline, then **lives** in the lifecycle. Both are the same for every product and tenant; tenants change their behaviour through settings, rules and policies.

## The pipeline

Every request runs through the same seven steps, in this order:

| Step | Job | Tenant configures | Changes data? |
| --- | --- | --- | --- |
| 1. Validate request | Fields present and valid | Booking form, custom fields | No |
| 2. Check availability | Resource free for that time, and any `mustBeAvailable` reference (e.g. an assigned provider) free too ([configuration.md](configuration.md), D-010) | Hours, blackouts, buffers, slots | No |
| 3. Eligibility rules | May this person book this resource? | Who may book what | No |
| 4. Limit rules | Duration, advance window, quotas | Limits | No |
| 5. Approval rules | Instant or needs approval? | Approval conditions | No |
| 6. Price | What it costs | Price plans, credits | No |
| 7. Save and start the lifecycle | Create the booking, run the submit transition, emit the event | — | **Yes** |

- **The order is how the engine evaluates, not how admins configure.** Admins edit each section independently, in any order.
- **Why it's fixed:** later steps depend on earlier ones, members get the most useful reason first, cheap checks run first, and results stay predictable.
- **Steps 1–6 only decide**, so they can run as a dry run: "would this booking be allowed?"
- **Every "no" names the setting or rule that stopped it**, shown to the member and tracked.
- **Payment is not a step.** It's a lifecycle policy (below).

## The lifecycle

Nine fixed statuses. Tenants never add statuses; their policies switch optional paths on or off. Tenants may rename the labels members see.

| Status | Kind | Meaning |
| --- | --- | --- |
| `awaiting_payment` | Optional | Waiting for payment; only when the payment policy needs it |
| `pending_approval` | Optional | Waiting for an approver; only when approval rules require it |
| `confirmed` | Main | Holds the slot |
| `checked_in` | Main | The member arrived |
| `completed` | End | Ended normally |
| `expired` | End | Payment failed or timed out |
| `rejected` | End | An approver rejected it |
| `cancelled` | End | Member or admin cancelled |
| `no_show` | End | No check-in within the window |

`submitted` is the entry point (pipeline step 7), not a stored status.

### Allowed moves

| From | Move | To | Triggered by | What runs |
| --- | --- | --- | --- | --- |
| submitted | `require_payment` | awaiting_payment | Payment policy, or a matching `require_payment` rule | Payment hold or charge |
| submitted, awaiting_payment | `require_approval`, `paid` | pending_approval | Approval rules | Approver notified |
| submitted, awaiting_payment, pending_approval | `confirm`, `paid`, `approve` | confirmed | System or approver | Confirmation, calendar update |
| pending_approval | `approve` | awaiting_payment | Approver, when payment is due after approval | Payment requested; confirmed once paid |
| awaiting_payment | `payment_failed`, timeout | expired | Payment provider or timer | Slot released |
| pending_approval | `reject` | rejected | Approver | Money released, member told why |
| awaiting_payment, pending_approval, confirmed | `cancel` | cancelled | Member or admin | Cancellation policy, refund if any |
| confirmed | `check_in` | checked_in | Member (if `selfCheckInAllowed`), admin, or a verified check-in token (D-011) | Only if check-in is `required`, and only inside the check-in window |
| confirmed | `complete` | completed | Timer (`AUTO_COMPLETE`) | Only if check-in is **not** `required` — otherwise the booking would sit in `confirmed` forever once it has no `checked_in` path to take |
| confirmed | `no_show` | no_show | Timer | No-show policy: release, fee or strike |
| checked_in | `complete` | completed | Timer or check-out | Usage recorded; when payment mode is `complete`, payment must already be paid |

Every move goes through one `transition()` function. It runs the rules and the payment hook, writes history, and emits exactly one event, so a booking can never reach an impossible state.

### Check-in tokens (D-011)

A `confirmed` booking can carry a signed, short-lived check-in token, verified by a dedicated endpoint instead of a user's JWT. This gives self-service kiosks, scanners and door systems a way to trigger the same `check_in` move a member or admin can trigger — it is a third actor on the existing transition, not a new status or a parallel check-in path.

### Recurring bookings (D-009)

A recurring request (e.g. "every Monday at 6pm") creates a group of ordinary bookings sharing one `seriesId`. Each occurrence runs the full 7-step pipeline on its own date — so a blackout or a rule change only affects the occurrences it actually applies to, and cancelling one occurrence never touches the others. The lifecycle keeps its nine fixed statuses; `seriesId` is just a grouping used by "my bookings," the booking workspace, and booking history to show the series together.

## Policies per resource type

Each resource type carries policies for confirmation, check-in, cancellation and payment. Example: [examples/flow-config.json](../examples/flow-config.json).

Check-in has two independent flags: `required` (whether check-in is part of this resource type's lifecycle at all — i.e. whether no-shows get tracked) and `selfCheckInAllowed` (whether a member can check themselves in, default `true`). A staffed meeting room might require check-in but leave it to the front desk (`selfCheckInAllowed: false`); an unstaffed phone booth leaves both on. `selfCheckInAllowed` never restricts an admin's own check-in action — an operator can always check a booking in manually once `required` is true.

Each booking stores a copy of the policies it was made under. Changing settings never changes existing bookings.

### Payment is a policy, not a step

The payment policy says **which transition takes the money** — `flowConfig.payment.mode`. Payment status is tracked separately from booking status: `pending`, `paid`, `failed`, `refund_pending`, `refunded`. Example: [examples/payment-policy.json](../examples/payment-policy.json).

| Tenant wants | `mode` | What happens |
| --- | --- | --- |
| Pay before review | `upfront` | Hold at submit, capture on approve, release on reject |
| Pay after approval | `confirm` | Approved → awaiting payment → confirmed once paid |
| Pay before completion | `complete` | Payment pending during use; completion is blocked until payment is paid |
| Monthly invoice | `none` + invoice | Each completed booking adds a line to the month's invoice |
| Free | `none` | The payment hook does nothing |
| Pay from a prepaid balance | `credits` (D-007) | Debits the customer's credit balance at the same transition another mode would charge money; an insufficient balance is declined the same way a failed payment is |

A new payment timing is a new `mode` option, never a change to the pipeline or the lifecycle.

`upfront` enters `awaiting_payment` at submission, then moves to `pending_approval` if review is required or `confirmed` otherwise. `confirm` enters `pending_approval` first when review is required; approval starts the unpaid hold and moves it to `awaiting_payment`. Without review, `confirm` enters `awaiting_payment` immediately. `complete` does not block confirmation or check-in on payment or start an unpaid slot-hold timer at submission. It leaves the booking `checked_in` until the linked payment is `paid`; payment success does not automatically complete the booking. Completion never marks a payment paid, and attempts while unpaid return `409 INVALID_TRANSITION` without changing the booking or payment. Payment timing and price are saved in the booking's `appliedConfig.payment`, so later policy changes cannot change its payment flow.

A `require_payment` rule ([rules.md](rules.md)) sits alongside the policy, not instead of it: it can push a booking that the policy wouldn't otherwise gate into `awaiting_payment`, the same way a `require_approval` rule can add approval on top of a policy that doesn't ask for it. It never skips a payment the policy already takes earlier (e.g. `upfront`'s hold at submit).

## Optional extras (D-014)

Creation and preview accept `extras: [{extraId, quantity}]`. The server verifies each extra
is active, offered by the primary resource, at the same site, and within its quantity limit.
Offerings combine type defaults at that site with resource additions, minus exclusions (D-015).
It adds fixed unit prices to the primary booking's quote. Preview returns the selected extras
and total without reserving anything. A caller can submit `expectedTotalMinor`; a changed
quote returns `VALIDATION_FAILED` so the caller reviews the new total before confirming.

The booking snapshots extra names, kinds, resource IDs, quantities, unit prices, totals,
and currency. Catalog changes never rewrite that snapshot. Equipment extras create additional
`booking_allocations` in the booking transaction, in stable resource-ID order. All allocations
succeed together or roll back together; the exclusion constraint prevents equipment from
being booked directly and as an extra at the same time. The equipment's own buffers apply.
Cancellation, rejection, expiry, completion, and no-show release all the booking's allocations
through the existing lifecycle. Approval and payment apply to the combined booking.

Extras use the parent's payment policy, including `none` for payment handled outside the
booking flow. There is no independent payment, cancellation, or fulfillment lifecycle per
extra in this version.

Filtering bookings by `resourceId` includes bookings that reserve that resource as equipment,
so its calendar reflects the allocation. Maintenance and blackout impact lists include these
bookings too; neither operation silently cancels them.
