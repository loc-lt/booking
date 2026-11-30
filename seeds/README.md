# Demo datasets

| Dataset | Contents | Apply |
| --- | --- | --- |
| [Booking forms](booking-forms.json) | Four small standalone form examples | `python scripts/seed-booking-forms.py` |
| [Lotus Commons](lotus-commons/README.md) | A full shared building, resources, extras, forms, rules, schedules, bookings, persona scenarios and capability gaps | `python scripts/seed-dataset.py seeds/lotus-commons/dataset.json --verify` |

Both commands default to the shared local mock at `http://localhost:4000/api/v1`
and preserve existing records. See each dataset's guide for backend support and
limitations; the mock and real backend do not implement every feature identically.

The general runner uses declarative JSON records, in dependency order:

- `ref` names a record; `{"$ref": "name"}` resolves its ID, and
  `{"$ref": "name.version"}` resolves a returned property.
- `collection`, `identity`, and `body` describe a public create endpoint and how
  to find an existing row. Ambiguous identities stop the run.
- `repeat` expands `{n}` and `{n:03}` placeholders, starting at one.
- `after` configures a newly created record immediately; top-level `actions`
  configure relationships after all records exist. Each action is tracked by its
  owner ID and action name, so normal reruns preserve later user edits.
- `{"$time": [dayOffset, "HH:MM"]}` and `{"$date": dayOffset}` resolve relative to
  the stored start date in the dataset's time zone.
- `profiles` limits a record/action/check to a declared API profile.
- `bookings` are created last with idempotency keys; saved states are reached using
  action endpoints, never a writable status property.
- `checks` describe read-only booking previews and expected response properties.
  `--verify` reports each outcome and exits unsuccessfully if any expectation fails.

Run `--dry-run` for counts without API access. The JSON report and resume state
belong in `.cache/`, not version control. Credentials are read only from environment
variables; they are never part of datasets or reports.
