import { describe, expect, it } from 'vitest';
import { mergeCalendarBookings } from './use-booking-calendar-data';

describe('mergeCalendarBookings', () => {
	it('adds completed-only results to the normal calendar feed', () => {
		expect(
			mergeCalendarBookings(
				[{ id: 'upcoming', status: 'confirmed' }],
				[{ id: 'historical', status: 'completed' }],
			),
		).toEqual([
			{ id: 'upcoming', status: 'confirmed' },
			{ id: 'historical', status: 'completed' },
		]);
	});

	it('deduplicates completed bookings already present in the normal feed', () => {
		const normalCopy = { id: 'historical', source: 'normal' };
		expect(
			mergeCalendarBookings([normalCopy], [{ id: 'historical', source: 'completed-query' }]),
		).toEqual([normalCopy]);
	});
});
