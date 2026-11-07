import type { Booking } from '@booking-core/api-client';
import { describe, expect, it } from 'vitest';
import { isOwnBooking } from './is-own-booking';

function makeBooking(overrides: Partial<Booking> = {}): Booking {
	return {
		id: 'booking-1',
		resourceId: 'resource-1',
		resourceTypeId: 'type-1',
		siteId: 'site-1',
		memberId: 'member-1',
		start: '2026-12-15T09:00:00Z',
		end: '2026-12-15T09:30:00Z',
		status: 'confirmed',
		customFieldValues: {},
		appliedConfig: {
			flowConfigVersion: 1,
			ruleSetVersion: 1,
			confirmation: 'instant',
			checkIn: { required: false, opensMinutesBefore: 0, noShowAfterMinutes: 0 },
			cancellation: { allowedUntilMinutesBefore: 0 },
		},
		history: [],
		createdAt: '2026-12-15T08:00:00Z',
		updatedAt: '2026-12-15T08:00:00Z',
		...overrides,
	};
}

describe('isOwnBooking', () => {
	it('is true when the booking belongs to the signed-in member', () => {
		expect(isOwnBooking(makeBooking({ memberId: 'member-1' }), 'member-1')).toBe(true);
	});

	it('is false for a booking belonging to someone else', () => {
		expect(isOwnBooking(makeBooking({ memberId: 'member-1' }), 'member-2')).toBe(false);
	});
});
