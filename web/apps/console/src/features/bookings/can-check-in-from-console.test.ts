import type { Booking } from '@booking-core/api-client';
import { describe, expect, it } from 'vitest';
import { canCheckInFromConsole } from './can-check-in-from-console';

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

describe('canCheckInFromConsole', () => {
	it('is true when check-in is required, the booking is confirmed, and the window is open', () => {
		expect(canCheckInFromConsole(booking(), WITHIN_WINDOW)).toBe(true);
	});

	it('is false when the resource type does not use check-in at all, even inside the window', () => {
		const notRequired = booking({
			appliedConfig: {
				...booking().appliedConfig,
				checkIn: { required: false, opensMinutesBefore: 15, noShowAfterMinutes: 15 },
			},
		});
		expect(canCheckInFromConsole(notRequired, WITHIN_WINDOW)).toBe(false);
	});

	it('is false outside the check-in window, even when required', () => {
		expect(canCheckInFromConsole(booking(), OUTSIDE_WINDOW)).toBe(false);
	});

	it('is false for a booking that is not confirmed, even inside what would be the window', () => {
		expect(canCheckInFromConsole(booking({ status: 'pending_approval' }), WITHIN_WINDOW)).toBe(
			false,
		);
	});

	it('is not gated by selfCheckInAllowed — an operator can always check in manually once required', () => {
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
		expect(canCheckInFromConsole(selfCheckInOff, WITHIN_WINDOW)).toBe(true);
	});
});
