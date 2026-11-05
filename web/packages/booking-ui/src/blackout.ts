import type { BlackoutDate } from '@booking-core/api-client';

/** The blackout's label if `date` ('YYYY-MM-DD') falls within one of the resource type's closed ranges, else `undefined` — mirrors the server's own `blackoutLabelFor` (bookingsOperations.ts). */
export function blackoutLabelForDate(
	date: string,
	blackoutDates: BlackoutDate[],
): string | undefined {
	return blackoutDates.find((blackout) => date >= blackout.startDate && date <= blackout.endDate)
		?.label;
}

/** Whether `date` ('YYYY-MM-DD') can't be booked into at all — already past `today` (also 'YYYY-MM-DD', the caller's own notion of it — site-time for the grid, browser-local for a plain date picker), or inside one of the resource type's blackout ranges. Shared by `BookingTimeGrid` and `BookingCreatePanel` so the two always agree on which dates are off-limits. */
export function isDateDisabled(
	date: string,
	today: string,
	blackoutDates: BlackoutDate[],
): boolean {
	return date < today || blackoutLabelForDate(date, blackoutDates) !== undefined;
}
