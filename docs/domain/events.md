# Events

Every change in the core produces an event. Notifications, automations, webhooks, analytics and booking history **listen to events** instead of being called directly. That's what lets us add features without touching booking code.

## The outbox

A change and its event are saved in the **same database transaction**. A worker then delivers each event to its subscribers.

- **Nothing is lost:** if the change saved, the event exists; if the save failed, there is no event.
- **Subscribers can't break bookings:** a slow email server or broken webhook never blocks a booking; delivery retries in the background.
- **New subscribers need no core changes.**

## What every event carries

| Field | Example |
| --- | --- |
| Name | `booking.confirmed`, past tense: a fact, not a command |
| Tenant | The tenant's id |
| Subject | Booking 8841 on Room A |
| Actor | A user, `system` for timers, or `check_in_token` for device-triggered check-in (D-011) |
| Time | When it happened |
| Changes | Status `pending_approval` → `confirmed` |
| Config version | The flow config and rule set versions in force |

Example: [examples/event.json](../examples/event.json).

## Event catalogue

| Event | When | Typical subscribers |
| --- | --- | --- |
| `booking.requested` | A member submits a request | Analytics |
| `booking.denied` | A rule blocks the request (nothing is saved) | Analytics |
| `booking.awaiting_payment` | Payment needed | Payments, notifications |
| `booking.approval_requested` | Approval needed | Notification to approver |
| `booking.confirmed` | Booking confirmed | Email, SMS, Zalo ZNS, calendar, analytics, webhooks |
| `booking.rejected` | Approver rejects | Email, SMS, Zalo ZNS, analytics |
| `booking.expired` | Payment fails or times out | Email, SMS, Zalo ZNS, analytics |
| `booking.checked_in` | Member, admin, or a verified check-in token checks in (D-011) | Analytics |
| `booking.completed` | Booking ends | Analytics; invoicing later |
| `booking.cancelled` | Member or admin cancels | Email, SMS, Zalo ZNS, analytics |
| `booking.no_show` | Check-in window passes | Email, SMS, Zalo ZNS, strike counter, analytics |
| `resource.deleted`, `resource_type.deleted` | Admin archives a resource or empty type | Audit, analytics |
| `resource.created`, `resource.updated` | Admin changes a resource | Audit, analytics |
| `config.published` | Admin publishes settings or rules | Audit, cache refresh |
| `credits.purchased` | A customer buys a credit package (D-007) | Notifications, analytics |
| `credits.consumed` | A booking debits a credit balance (D-007) | Analytics |
| `credits.refunded` | A cancelled or refunded booking returns credits (D-007) | Notifications, analytics |
| `credits.adjusted` | An admin gives credits for free or corrects a balance (D-007) | Analytics |
| `notification_template.created`, `.updated`, `.deleted` | A tenant changes a message template (D-012) | Analytics |

## Ground rules

1. Events are never edited or deleted; a correction is a new event.
2. Subscribers must cope with receiving the same event twice.
3. Event names and fields are a contract: change them like an API, with a version.
4. To react to something, subscribe to its event. Never ask the Booking module to call you.

### Extras catalog

`extra.created` and `extra.updated` record catalog changes in the request transaction.
The subject is the extra ID; the actor is the admin membership. Booking extras share the
parent booking's existing lifecycle events and do not emit independent booking events.


`resource_type.services_updated` records a change to service defaults at a site.
The subject is the resource type; changes include `siteId`, `extraIds`, and the
new defaults `version`. Resource-specific changes use `resource.updated` with
`extraIds` and/or `excludedExtraIds`.


`resource_type.updated` records type name or slot-length changes. Field-definition
edits publish `config.published` with `fieldsUpdated` and the new form versions.
Resource relocation uses `resource.updated` with source/destination `siteId` and
cleared service overrides, in the same transaction as the move.

Booking forms emit `booking_form.saved`, `booking_form.published` and
`booking_form.deleted` with subject type `booking_form` and the acting membership.
Resource and type assignment changes use `resource.updated` and `resource_type.updated`.
Published form versions and booking answers are retained after form deletion.
