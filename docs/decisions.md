# Decision log

Every decision that affects more than one person is recorded here, in the same merge request that changes the docs. Add new entries at the bottom with the next number (D-001, D-002, …). Never delete an entry: mark it "Superseded by D-0xx" and add the new one. Longer reasoning can go in `docs/decisions/D-0xx.md`.

| ID | Date | Decision | Why | Rejected |
| --- | --- | --- | --- | --- |
| D-001 | 2026-11-17 | Availability exceptions may target a site, a resource type within one site, or one resource. | Operators need to close a large category of resources at one location without editing every resource. Keeping the type scope site-bound gives every exception one unambiguous site timezone. | Resource-type opening hours: wrong abstraction for one-off closures. Tenant-wide resource-type exceptions: ambiguous across site timezones. |
| D-002 | 2026-11-17 | Replace automatic charge-on-completion with payment before completion, retaining payment mode `complete`. Completion requires the linked payment to be `paid` and never changes payment status. | A booking must remain open until payment has been received; clicking Complete is not evidence of payment. | A separate timing option: the requested behavior replaces the existing one. Moving a checked-in booking back to `awaiting_payment`: payment status can track the outstanding amount without losing the booking's check-in state. |
