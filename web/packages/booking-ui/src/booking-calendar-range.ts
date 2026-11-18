import type { Booking } from '@booking-core/api-client';
import type { CalendarViewMode } from './calendar-navigation';
import { getVisibleDays, toDateKey, toLocalDate } from './calendar-navigation';
import { siteDateKey } from './site-time';

/**
 * The `listBookings` `from`/`to` window to cover everything `BookingTimeGrid`
 * or `BookingMonthGrid` could show for this reference date and view —
 * padded a week either side for Month view, since its grid shows a few days
 * from the adjacent months too. Built at the site's own offset (not the
 * viewer's browser timezone) so the boundary days line up with what the grid
 * itself considers "today" — see site-time.ts.
 */
export function getQueryRange(
	referenceDate: string,
	viewMode: CalendarViewMode,
	siteOffset = '+00:00',
): { from: string; to: string } {
	if (viewMode === 'month') {
		const reference = toLocalDate(referenceDate);
		const monthStart = new Date(reference.getFullYear(), reference.getMonth(), 1);
		const monthEnd = new Date(reference.getFullYear(), reference.getMonth() + 1, 0);
		monthStart.setDate(monthStart.getDate() - 7);
		monthEnd.setDate(monthEnd.getDate() + 7);
		return {
			from: `${toDateKey(monthStart)}T00:00:00${siteOffset}`,
			to: `${toDateKey(monthEnd)}T23:59:59${siteOffset}`,
		};
	}

	const days = getVisibleDays(referenceDate, viewMode);
	const first = days[0] ?? referenceDate;
	const last = days[days.length - 1] ?? referenceDate;
	return { from: `${first}T00:00:00${siteOffset}`, to: `${last}T23:59:59${siteOffset}` };
}

/** Groups bookings by the site-local calendar day their `start` falls on. */
export function groupBookingsByDay(bookings: Booking[]): Map<string, Booking[]> {
	const byDay = new Map<string, Booking[]>();

	for (const booking of bookings) {
		const key = siteDateKey(booking.start);
		const existing = byDay.get(key);

		if (existing) {
			existing.push(booking);
		} else {
			byDay.set(key, [booking]);
		}
	}

	return byDay;
}
