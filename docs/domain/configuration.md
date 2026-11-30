# Configuration and custom fields

Everything a tenant configures (resource types, custom fields, policies, rules, notification templates) is data with a version number. Tenants never edit the live version directly.

## How a change goes live

1. **Draft:** the admin edits a copy; the live version keeps running.
2. **Validate:** the system checks it makes sense (min ≤ max, no unknown fields, no rule that blocks everything).
3. **Preview:** "test this rule against last week's bookings".
4. **Publish:** the draft becomes the new version; `config.published` records who, when and what.
5. **Roll back:** any earlier version can be republished as the newest.

- Saving a setting never silently rewrites stored data.
- Keys are permanent; labels can change freely.
- Bookings keep the config version they were made under.
- Drafts carry the version they're based on; publishing over a newer version fails with `STALE_VERSION`.

## Custom fields

| Layer | Answers | Tool |
| --- | --- | --- |
| Field definition | "Capacity is an integer, required, 1–200" | Our own format, edited in the console |
| Per-field validation | "Is `capacity: 250` valid?" | JSON Schema, generated from the definition |

We keep our own definition format because the console needs labels, order, help text and widgets, which JSON Schema lacks. It compiles to JSON Schema, which the browser and the server both validate against. Errors come back per field. Rules across several fields ("with video conferencing, capacity must be at least 4") are after December. Example: [examples/field-definition.json](../examples/field-definition.json).

### Field scope

Every field has a `scope`, set once when it's defined:

| Scope | Who sets the value | Where it's shown |
| --- | --- | --- |
| `resource` (default) | An admin, per resource instance (e.g. a meeting room's TV type) | Editable by admins on the resource; read-only to members at booking |
| `booking` | The member, on every booking (e.g. number of attendees) | The booking form |

A field's scope is part of its definition, like its type: it never changes in place (see "Changing a field's type" below).

### Reference fields

A `reference` field's value is another resource's id. Its definition fixes which resource type that id must belong to (`FieldValidation.targetResourceTypeId`), chosen once when the field is defined — e.g. a `meeting_room`'s `primary_table` field is scoped to the `table` resource type. The console offers a picker of that type's resources wherever the value is set, instead of a raw id.

A reference is normally a `resource`-scoped field: an admin assigns the specific table once, when setting up the meeting room, the same as any other attribute. Nothing stops a `booking`-scoped reference (the member picks from a list at booking time), but that's the less common case.

A `multi_reference` field stores an array of distinct resource ids. Its definition sets
`validation.targetResourceTypeIds` to one or more allowed types (up to 100). For example,
add an **Amenities** field to Meeting room, choose **Multiple resource references**, and
allow Projector and TV types. When creating or editing a room, select the actual equipment
using the shared multi-select. Displayed values use resource names; saved values use ids.
Static text choices remain available through `multi_select`.

Both reference types validate that selected resources exist in the current tenant and
belong to an allowed type. Multiple references accept at most 100 resources; `minItems`
and `maxItems` can narrow that limit. Required multiple references need at least one
selection. Allowed target types, like single-reference targets, cannot change after the
field is saved; their ordering may change. Names, help text and selection limits remain editable.

Multiple references are descriptive links: they do not check availability, reserve
equipment, add prices or quantities, or allocate resources when a booking is made.
Use [booking extras](#booking-extras) for optional equipment that must be reserved.

A resource type can reference any other resource type, including itself. The core only stores the id and resolves it for display; it doesn't enforce lifecycle coupling (e.g. deleting a referenced resource doesn't cascade) — that stays a cross-product concern, same as [core-boundaries.md](../core-boundaries.md) describes for anything else a specific product needs.

A reference field may also be marked `mustBeAvailable` (D-010). Pipeline step 2 ([booking.md](booking.md)) then checks the referenced resource's own schedule — hours, blackouts, buffers — the same way it checks the primary resource, before the booking is offered or confirmed. This is how staff and service-provider scheduling works: the provider is just another resource type with its own resource-specific schedule, referenced from the appointment type's booking form.

### Field types

| Type | Stored as | Validations |
| --- | --- | --- |
| text, long_text | string | required, minLength, maxLength, pattern |
| integer, number | number | required, min, max, multipleOf |
| boolean | boolean | required |
| date, datetime | ISO string | required |
| select | string | required, options |
| multi_select | array | required, options, minItems, maxItems |
| email, url, phone | string | required |
| reference | id | required, target type |
| multi_reference | array of distinct ids | required, allowed target types, minItems, maxItems (hard limit 100) |
| file, multi_file | — | Reserved: refused with `VALIDATION_FAILED` on `fields[i].type` until there is an upload endpoint |

When a definition is saved: min ≤ max, the pattern compiles and is length-capped, option values are unique, keys are snake_case and unique.

The console's select and multi-select option editors ask for one name per option. New
option values use the same `nameToKey` conversion as field keys: lowercase ASCII letters
and underscores only (for example, `Client meeting` → `client_meeting`). Names without
usable letters or producing an already-used value must be corrected before saving.
Saved option values remain unchanged when their displayed names are edited, preserving
stored answers. The API continues to carry both `label` and `value` for compatibility.


## Changing a field's type

A field's type and scope never change in place. To change them, the admin archives the field and adds a new one with a different key:

1. Archive the old field (`POST /resource-types/{id}/fields/{key}/archive`). Stored values stay on the records; new records no longer ask for it.
2. Add the new field (`POST /resource-types/{id}/fields`). Keys are permanent, so the new field needs a new key.
3. Existing records keep the form version they were checked against; new records are checked against the new form.

Converting stored values from one type to another (dry run, impact count, background migration, value history) is after December.

## Booking extras

Extras are a site-scoped catalog, separate from custom fields. Admins manage reusable
entries on the console Services page (backed by `/extras`), then choose default services per resource type at each site, with optional additions and exclusions on individual resources. One catalog entry can be offered by many resources at its site. An extra has
a name, kind (`service`, `item`, or `resource`), fixed unit price in tenant-currency minor
units, maximum quantity **per booking** (not stock), and an Active flag. Deactivation prevents new selections without
changing existing bookings. Editing an extra affects every resource offering it; its site
cannot change.

A resource extra reserves one specific exclusive resource at the same site, with quantity
one. A primary resource cannot offer itself, and one booking cannot reserve the same
resource through two extras. Resource status, schedules, exceptions, and buffers still
apply. Equipment follows the parent booking's policies; it does not start another booking
or run its own approval/payment lifecycle. Service and item extras record requests and
quantities; stock control, provider assignment, and separate service times are not included.

Type defaults are read and replaced at
`/resource-types/{resourceTypeId}/sites/{siteId}/services`. They have their own
`version` (zero until first saved); writes require `baseVersion` and reject stale
edits. Changing defaults affects all existing and future resources of that type at
that site without rewriting resources or changing booking snapshots.

Resource writes use `extraIds` for explicit additions and `excludedExtraIds` for
exclusions. Resource reads return the effective `extraIds`, plus
`additionalExtraIds`, `inheritedExtraIds`, and `excludedExtraIds` so editors can
preserve intent. Effective offerings are the union of defaults and additions minus
exclusions. An exclusion persists if a default is removed and later re-added.
Clearing both override lists resets a resource to its type defaults. Existing
assignments remain explicit additions. A resource never inherits an equipment
service targeting itself. Inactive services may remain configured but are rejected
for new bookings. Defaults and overrides only accept catalog entries at the same
site and tenant. Resource list resolution uses bulk queries, not a query per resource.

Partial cancellation and independent extra fulfillment are deferred. Custom reference fields retain their existing descriptive meaning.


## Editing resource and type details (D-016)

Resource details support name, capacity, site and resource-scoped custom values.
Existing values initialize the editor. Updating values validates the current form;
archived values are retained separately and are not asked for again. Resource type
details support name and the complete active field list: labels, help, required,
options and validation can change. Removing a field archives it; saved field keys,
types, scopes and reference targets stay fixed. Each edit publishes new form versions,
leaving existing schemas, booking snapshots and stored values unchanged. An archived
key cannot be reused. Booking-scoped definitions are edited on the type too.

Editors send their original `baseUpdatedAt`; stale edits return `STALE_VERSION`.
Type edits also carry `baseVersion` for the booking policy. `baseUpdatedAt` is required
when replacing field definitions. Opening an editor snapshots its version tokens;
background refetches must not silently update the tokens for an unsaved draft.

Moving a resource requires management permission at both sites, an active destination,
no upcoming or running reservations (including equipment allocations), and no catalog
service pointing at that resource. Reassign such equipment services before moving.
Booking creation and relocation lock the resources to serialize concurrent attempts.
Moves clear service additions/exclusions and inherit destination type defaults.
Resource-specific weekly hours keep their local clock times in the destination zone;
resource-specific exceptions keep their absolute instants. Existing bookings retain
their original site. Resource codes stay stable unless the destination already uses
the code, in which case a new site-unique code is generated.


## Deleting resources and resource types

Console detail pages offer Delete with a confirmation dialog. `DELETE /resources/{id}`
and `DELETE /resource-types/{id}` return 204 and archive the record. Lists and direct
management reads omit archived records; new bookings, edits, reactivation, and new
resources under an archived type are refused. Stored keys remain reserved. There is
no restore action. Booking history, configuration versions and descriptive references
are retained; deleted reference choices display their saved id until removed.

A resource cannot be deleted while it has upcoming or running bookings (including
equipment allocations and overdue checked-in bookings), or is linked to an equipment
service, even an inactive one. Settle bookings and reassign services first. These
checks use the same resource lock as booking creation and service assignment.
A resource type can be deleted only after all its resources at every site are deleted;
inactive and maintenance resources count too. Type deletion and resource creation
share a type lock. Deleting a type does not cascade to other field definitions or rules.

Deletion requires resource management permission at the resource's site, or tenant-wide
resource-type management permission for a type. Blocked deletion returns
`409 INVALID_TRANSITION` with a reason; history and an outbox event are recorded atomically.


### Bulk resource actions

`POST /resources/bulk-action` accepts `action` (`activate`, `deactivate`, `delete`) and
1–100 distinct `resourceIds`. A 200 response contains an ordered result for each id:
`updated`, `unchanged`, or `failed` with an error code and reason. The request requires
resource management permission somewhere; each item also requires that permission at
its current site. Missing and foreign-tenant ids return per-item `NOT_FOUND`.

Each resource uses the individual action's locks, dependency checks and audit events.
Savepoints isolate expected failures; successfully processed resources remain changed.
Locks are acquired in id order. Already-active/inactive resources return `unchanged`
without duplicate events. Resource type deletion remains separate and still requires
all resources across every site to be deleted.

The console scopes bulk selection to the current resource type and site. It sends
larger selections in sequential batches of 100, shows progress, and keeps blocked
resources selected for retry. A request-level failure stops subsequent batches and
reports unconfirmed/unprocessed rows; the list refreshes before another action.

## Reusable booking forms

The Forms page manages tenant-wide sets of additional booking questions. Resource and
time controls remain fixed. Forms support the existing supported custom-field types,
required settings, help text, validation, ordering and preview. File uploads remain
unavailable. Resource attributes (including amenities) remain on resource types.

A form has a mutable draft and immutable published versions. Save draft does not change
booking questions; Publish creates a new version. Both operations require the latest
`baseVersion`. Published question keys, types and reference targets are permanent;
renaming a question keeps its key, and a removed published key cannot be reused.
Deleting an unassigned form archives it and preserves booking snapshots.

A resource type may set `bookingFormId` as its default at every site. Each resource has
`bookingFormMode`: `inherit` uses its type default, `form` chooses its own published
`bookingFormId`, and `none` explicitly collects no extra questions. The resource list
can apply these assignments to many selected resources using the existing bulk flow.
Only published forms can be assigned; drafts are never exposed to bookers.

`GET /resources/{id}/booking-form` returns the effective published questions and version.
Booking preview and creation validate answers against that form. Callers send
`expectedFormVersionId` (including null for no form); a changed assignment or publication
returns `STALE_VERSION` so the caller reloads and reviews the questions. Existing clients
may omit this guard. Booking responses include `formSnapshot`, ensuring historical
answers display the question definitions originally used, even after later edits.

Migration `config.0006` moves each type's existing booking questions into an automatically
published form. Keys, versions and historical answers are preserved; old definitions
are archived and the type inherits the new form. Types without booking questions need
no form. The old API may still create booking-scoped type fields for compatibility;
these are used only when no managed form is selected and live legacy definitions exist.
The console creates additional booking questions exclusively through Forms.
