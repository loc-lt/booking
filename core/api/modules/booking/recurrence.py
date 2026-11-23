"""Recurring bookings (D-009): which start and end times a recurrence produces.

Pure functions: no database, no clock. "Every Monday at 18:00" means 18:00 on the site's wall
clock, so each occurrence is built in local time and converted to UTC on its own date; a
daylight-saving change never moves it to 17:00 or 19:00.
"""

from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo

FREQUENCIES = ("daily", "weekly")
MAX_OCCURRENCES = 52
MAX_INTERVAL = 12


class RecurrenceError(ValueError):
    """The recurrence cannot be expanded; the message says what to change."""


def occurrences(
    *,
    start: datetime,
    end: datetime,
    tz: ZoneInfo,
    frequency: str,
    interval: int = 1,
    count: int | None = None,
    until: date | None = None,
) -> list[tuple[datetime, datetime]]:
    """(start, end) of every occurrence in UTC, the first being the request itself. Stops after
    `count` occurrences or after the local date `until` (inclusive), whichever comes first."""
    if frequency not in FREQUENCIES:
        raise RecurrenceError(f"Use one of: {', '.join(FREQUENCIES)}.")
    if not 1 <= interval <= MAX_INTERVAL:
        raise RecurrenceError(f"The interval is between 1 and {MAX_INTERVAL}.")
    if count is None and until is None:
        raise RecurrenceError("Give count or until.")
    if count is not None and not 2 <= count <= MAX_OCCURRENCES:
        raise RecurrenceError(f"The count is between 2 and {MAX_OCCURRENCES}.")
    duration = end - start
    first = start.astimezone(tz)
    step = timedelta(days=interval * (7 if frequency == "weekly" else 1))
    out: list[tuple[datetime, datetime]] = []
    day = first.date()
    while True:
        if count is not None and len(out) >= count:
            break
        if until is not None and day > until:
            break
        if len(out) >= MAX_OCCURRENCES:
            raise RecurrenceError(f"At most {MAX_OCCURRENCES} occurrences.")
        wall = datetime.combine(day, first.timetz().replace(tzinfo=None))
        begin = wall.replace(tzinfo=tz).astimezone(UTC)
        out.append((begin, begin + duration))
        day += step
    if len(out) < 2:
        raise RecurrenceError("A recurrence needs at least two occurrences.")
    return out
