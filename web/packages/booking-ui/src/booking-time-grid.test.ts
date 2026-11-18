import type { AvailabilityException, Booking } from '@booking-core/api-client';
import { describe, expect, it } from 'vitest';
import type { BlackoutWindow } from './blackout';
import { isBlockingBooking } from './booking-occupancy';
import {
	getDragBounds,
	getMoveBounds,
	getMoveMaxEnd,
	nudgeOutsideBufferedWindows,
	scrollTopForTime,
} from './booking-time-grid';

const MINUTES_PER_DAY = 24 * 60;

const BLACKOUT: AvailabilityException = {
	id: 'blackout-1',
	resourceId: 'resource-1',
	kind: 'block',
	start: '2026-01-01T10:00:00+00:00',
	end: '2026-01-01T12:00:00+00:00',
	createdAt: '2026-01-01T08:00:00+00:00',
};

const BLACKOUT_WINDOW: BlackoutWindow = {
	startMinutes: 10 * 60,
	endMinutes: 12 * 60,
	label: 'Maintenance',
	exception: BLACKOUT,
};

function booking(overrides: Partial<Booking> = {}): Booking {
	return {
		id: 'booking-1',
		resourceId: 'resource-1',
		resourceTypeId: 'type-1',
		siteId: 'site-1',
		memberId: 'member-1',
		start: '2026-01-01T09:00:00+00:00', // 540 minutes
		end: '2026-01-01T10:00:00+00:00', // 600 minutes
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
		createdAt: '2026-01-01T08:00:00+00:00',
		updatedAt: '2026-01-01T08:00:00+00:00',
		...overrides,
	};
}

describe('scrollTopForTime', () => {
	it('aligns a booking start with the top of the timeline', () => {
		expect(scrollTopForTime(9 * 60, 100, 2400, 600)).toBe(900);
	});

	it('clamps late bookings to the bottom of the scrollable timeline', () => {
		expect(scrollTopForTime(23 * 60, 100, 2400, 600)).toBe(1800);
	});
});

describe('nudgeOutsideBufferedWindows', () => {
	// booking() is 09:00–10:00 (540–600); with a 15m buffer its window is 525–615.
	it('leaves an anchor in free space alone', () => {
		expect(nudgeOutsideBufferedWindows([booking()], 660, isBlockingBooking, 15)).toBe(660);
	});

	it('leaves an anchor exactly on a window edge alone', () => {
		expect(nudgeOutsideBufferedWindows([booking()], 615, isBlockingBooking, 15)).toBe(615);
	});

	it('nudges an anchor snapped into the trailing buffer out to the buffer end', () => {
		expect(nudgeOutsideBufferedWindows([booking()], 600, isBlockingBooking, 15)).toBe(615);
	});

	it('nudges an anchor snapped into the leading buffer out to the buffer start', () => {
		expect(nudgeOutsideBufferedWindows([booking()], 540, isBlockingBooking, 15)).toBe(525);
	});

	it('ignores a non-blocking booking', () => {
		const cancelled = booking({ status: 'cancelled' });
		expect(nudgeOutsideBufferedWindows([cancelled], 600, isBlockingBooking, 15)).toBe(600);
	});
});

describe('getDragBounds', () => {
	it('is unbounded for an empty day', () => {
		expect(getDragBounds([], 300, isBlockingBooking, 0)).toEqual({
			lower: 0,
			upper: MINUTES_PER_DAY,
		});
	});

	it("clamps the upper bound to a later booking's start, with no buffer", () => {
		const bounds = getDragBounds([booking()], 300, isBlockingBooking, 0);
		expect(bounds).toEqual({ lower: 0, upper: 540 });
	});

	it("clamps the lower bound to an earlier booking's end, with no buffer", () => {
		const bounds = getDragBounds([booking()], 700, isBlockingBooking, 0);
		expect(bounds).toEqual({ lower: 600, upper: MINUTES_PER_DAY });
	});

	it('returns a zero-width range when the anchor itself is inside a booking', () => {
		const bounds = getDragBounds([booking()], 570, isBlockingBooking, 0);
		expect(bounds).toEqual({ lower: 570, upper: 570 });
	});

	it('expands the blocked window by the buffer on both sides', () => {
		// Booking is 540-600; a 15-minute buffer pushes the real obstacle to 525-615.
		const boundsBefore = getDragBounds([booking()], 500, isBlockingBooking, 15);
		expect(boundsBefore).toEqual({ lower: 0, upper: 525 });

		const boundsAfter = getDragBounds([booking()], 620, isBlockingBooking, 15);
		expect(boundsAfter).toEqual({ lower: 615, upper: MINUTES_PER_DAY });
	});

	it('treats an anchor inside the buffer zone (but not the booking itself) as inside the obstacle', () => {
		const bounds = getDragBounds([booking()], 530, isBlockingBooking, 15);
		expect(bounds).toEqual({ lower: 530, upper: 530 });
	});

	it('ignores a non-blocking booking entirely, buffer included', () => {
		const cancelled = booking({ status: 'cancelled' });
		expect(getDragBounds([cancelled], 300, isBlockingBooking, 15)).toEqual({
			lower: 0,
			upper: MINUTES_PER_DAY,
		});
	});

	it('bounds against the nearest of several bookings, not just the first', () => {
		const earlier = booking({
			start: '2026-01-01T07:00:00+00:00',
			end: '2026-01-01T07:30:00+00:00',
		});
		const later = booking({ start: '2026-01-01T12:00:00+00:00', end: '2026-01-01T13:00:00+00:00' });
		const bounds = getDragBounds([earlier, later], 540, isBlockingBooking, 0);
		expect(bounds).toEqual({ lower: 450, upper: 720 });
	});

	it('clamps a selection to the start of the next blackout window', () => {
		expect(getDragBounds([], 540, isBlockingBooking, 0, [BLACKOUT_WINDOW])).toEqual({
			lower: 0,
			upper: 600,
		});
	});
});

describe('getMoveBounds', () => {
	const DURATION = 30;

	it('is unbounded (minus its own duration) for an empty day', () => {
		expect(getMoveBounds([], 300, DURATION, isBlockingBooking, 0)).toEqual({
			lower: 0,
			upper: MINUTES_PER_DAY - DURATION,
		});
	});

	it('clamps the upper bound so the moved block cannot overlap a later booking', () => {
		const bounds = getMoveBounds([booking()], 300, DURATION, isBlockingBooking, 0);
		expect(bounds).toEqual({ lower: 0, upper: 540 - DURATION });
	});

	it('clamps the lower bound so the moved block cannot overlap an earlier booking', () => {
		const bounds = getMoveBounds([booking()], 700, DURATION, isBlockingBooking, 0);
		expect(bounds).toEqual({ lower: 600, upper: MINUTES_PER_DAY - DURATION });
	});

	it('when the desired position overlaps the booking, nudges toward whichever side is closer', () => {
		// Booking is 540-600. Desired start 595 overlaps it; the "before" slot
		// would end at 540 - 30 = 510 (85 away), the "after" slot starts at 600
		// (5 away) — closer, so the lower bound is pushed up to it instead.
		const bounds = getMoveBounds([booking()], 595, DURATION, isBlockingBooking, 0);
		expect(bounds).toEqual({ lower: 600, upper: MINUTES_PER_DAY - DURATION });
	});

	it('extends the blocked window by the buffer on both sides', () => {
		const bounds = getMoveBounds([booking()], 300, DURATION, isBlockingBooking, 15);
		expect(bounds).toEqual({ lower: 0, upper: 525 - DURATION });
	});

	it('never returns an upper bound below its own lower bound', () => {
		// A gap narrower than the block's own duration shouldn't invert the range.
		const before = booking({
			start: '2026-01-01T09:00:00+00:00',
			end: '2026-01-01T09:10:00+00:00',
		});
		const after = booking({ start: '2026-01-01T09:15:00+00:00', end: '2026-01-01T10:00:00+00:00' });
		const bounds = getMoveBounds([before, after], 545, 60, isBlockingBooking, 0);
		expect(bounds.upper).toBeGreaterThanOrEqual(bounds.lower);
	});

	it('moves an overlapping block to the nearest side of a blackout window', () => {
		expect(getMoveBounds([], 660, 60, isBlockingBooking, 0, [BLACKOUT_WINDOW])).toEqual({
			lower: 720,
			upper: MINUTES_PER_DAY - 60,
		});
	});
});

describe('getMoveMaxEnd', () => {
	it('is the end of the day when nothing follows', () => {
		expect(getMoveMaxEnd([], 300, isBlockingBooking, 0)).toBe(MINUTES_PER_DAY);
	});

	it('is the start of the next blocking booking, with no buffer', () => {
		expect(getMoveMaxEnd([booking()], 300, isBlockingBooking, 0)).toBe(540);
	});

	it('is pulled back by the buffer', () => {
		expect(getMoveMaxEnd([booking()], 300, isBlockingBooking, 15)).toBe(525);
	});

	it('ignores a booking that starts at or before the given start time', () => {
		expect(getMoveMaxEnd([booking()], 600, isBlockingBooking, 0)).toBe(MINUTES_PER_DAY);
	});

	it('ignores a non-blocking booking', () => {
		const cancelled = booking({ status: 'cancelled' });
		expect(getMoveMaxEnd([cancelled], 300, isBlockingBooking, 15)).toBe(MINUTES_PER_DAY);
	});

	it('stops a moved block at the next blackout window', () => {
		expect(getMoveMaxEnd([], 540, isBlockingBooking, 0, [BLACKOUT_WINDOW])).toBe(600);
	});
});
