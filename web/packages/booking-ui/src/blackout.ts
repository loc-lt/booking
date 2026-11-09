import type { AvailabilityException } from '@booking-core/api-client';

/** `start`/`end`'s own written-in offset ("07" in "...T07:00:00+07:00"), same convention as bookingsOperations.ts's `startHour` — not a UTC conversion, so a date comparison agrees with what the site-local calendar shows. */
function dateKey(isoTimestamp: string): string {
	return isoTimestamp.slice(0, 10);
}

/** The closing `block` exception's reason (`note`, falling back to `reasonCode`) if calendar date `date` ('YYYY-MM-DD') falls within one, else `undefined` — mirrors the server's own `closedReasonFor` (bookingsOperations.ts). Whole-day granularity, same as the old `BlackoutDate` model: an exception touching any part of `date` closes all of it. */
export function blackoutLabelForDate(
	date: string,
	exceptions: AvailabilityException[],
): string | undefined {
	const blocking = exceptions.find(
		(exception) =>
			exception.kind === 'block' &&
			dateKey(exception.start) <= date &&
			date <= dateKey(exception.end),
	);
	return blocking && (blocking.note ?? blocking.reasonCode ?? 'Closed');
}

/** Whether `date` ('YYYY-MM-DD') can't be booked into at all — already past `today` (also 'YYYY-MM-DD', the caller's own notion of it — site-time for the grid, browser-local for a plain date picker), or inside a `block` availability exception. Shared by `BookingTimeGrid` and `BookingCreatePanel` so the two always agree on which dates are off-limits. */
export function isDateDisabled(
	date: string,
	today: string,
	exceptions: AvailabilityException[],
): boolean {
	return date < today || blackoutLabelForDate(date, exceptions) !== undefined;
}
