import type { Booking } from '@booking-core/api-client';
import { describe, expect, it } from 'vitest';
import { isCancelOpen } from './cancel-window';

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
			checkIn: { required: false, opensMinutesBefore: 0, noShowAfterMinutes: 0 },
			cancellation: { allowedUntilMinutesBefore: 60 },
		},
		history: [],
		createdAt: '2026-12-15T08:00:00+07:00',
		updatedAt: '2026-12-15T08:00:00+07:00',
		...overrides,
	};
}

describe('isCancelOpen', () => {
	it('is open well before the cutoff', () => {
		const now = new Date('2026-12-14T00:00:00+07:00');
		expect(isCancelOpen(booking(), now)).toBe(true);
	});

	it('is closed once inside the cutoff window', () => {
		const now = new Date('2026-12-15T09:45:00+07:00'); // 15 min before start, cutoff is 60 min before
		expect(isCancelOpen(booking(), now)).toBe(false);
	});

	it('is closed exactly at the cutoff', () => {
		const now = new Date('2026-12-15T09:00:00+07:00'); // exactly 60 min before start
		expect(isCancelOpen(booking(), now)).toBe(false);
	});

	it('a zero-minute cutoff allows cancelling right up until the start', () => {
		const booked = booking({
			appliedConfig: {
				...booking().appliedConfig,
				cancellation: { allowedUntilMinutesBefore: 0 },
			},
		});
		const now = new Date('2026-12-15T09:59:00+07:00');
		expect(isCancelOpen(booked, now)).toBe(true);
	});

	it.each(['completed', 'expired', 'rejected', 'cancelled', 'no_show', 'checked_in'] as const)(
		'is closed once the booking is %s',
		(status) => {
			expect(isCancelOpen(booking({ status }), new Date('2026-12-14T00:00:00+07:00'))).toBe(false);
		},
	);
});
