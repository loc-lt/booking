import type { Booking } from '@booking-core/api-client';
import { describe, expect, it } from 'vitest';
import { canSelfCheckIn } from './can-self-check-in';

function booking(overrides: Partial<Booking> = {}): Booking {
	return {
		id: 'booking-1',
		resourceId: 'resource-1',
		resourceTypeId: 'type-1',
		siteId: 'site-1',
		memberId: 'member-1',
		start: '2026-12-15T10:00:00+07:00',
		end: '2026-12-15T10:30:00+07:00',
		status: 'confirmed',
		customFieldValues: {},
		appliedConfig: {
			flowConfigVersion: 1,
			ruleSetVersion: 1,
			confirmation: 'instant',
			checkIn: { required: true, opensMinutesBefore: 15, noShowAfterMinutes: 15 },
			cancellation: { allowedUntilMinutesBefore: 60 },
		},
		history: [],
		createdAt: '2026-12-15T08:00:00+07:00',
		updatedAt: '2026-12-15T08:00:00+07:00',
		...overrides,
	};
}

const WITHIN_WINDOW = new Date('2026-12-15T10:00:00+07:00');
const OUTSIDE_WINDOW = new Date('2026-12-15T07:00:00+07:00');

describe('canSelfCheckIn', () => {
	it('is true when required, self-check-in is left at its default, and the window is open', () => {
		expect(canSelfCheckIn(booking(), WITHIN_WINDOW)).toBe(true);
	});

	it('is true when selfCheckInAllowed is explicitly true', () => {
		const explicit = booking({
			appliedConfig: {
				...booking().appliedConfig,
				checkIn: {
					required: true,
					selfCheckInAllowed: true,
					opensMinutesBefore: 15,
					noShowAfterMinutes: 15,
				},
			},
		});
		expect(canSelfCheckIn(explicit, WITHIN_WINDOW)).toBe(true);
	});

	it('is false when the resource type turns self-check-in off, a meeting-room-with-front-desk case', () => {
		const selfCheckInOff = booking({
			appliedConfig: {
				...booking().appliedConfig,
				checkIn: {
					required: true,
					selfCheckInAllowed: false,
					opensMinutesBefore: 15,
					noShowAfterMinutes: 15,
				},
			},
		});
		expect(canSelfCheckIn(selfCheckInOff, WITHIN_WINDOW)).toBe(false);
	});

	it('is false when check-in is not required at all, even with selfCheckInAllowed true', () => {
		const notRequired = booking({
			appliedConfig: {
				...booking().appliedConfig,
				checkIn: {
					required: false,
					selfCheckInAllowed: true,
					opensMinutesBefore: 15,
					noShowAfterMinutes: 15,
				},
			},
		});
		expect(canSelfCheckIn(notRequired, WITHIN_WINDOW)).toBe(false);
	});

	it('is false outside the check-in window, even when required and allowed', () => {
		expect(canSelfCheckIn(booking(), OUTSIDE_WINDOW)).toBe(false);
	});

	it('is false for a booking that is not confirmed', () => {
		expect(canSelfCheckIn(booking({ status: 'checked_in' }), WITHIN_WINDOW)).toBe(false);
	});
});
