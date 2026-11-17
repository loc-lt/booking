import { beforeEach, describe, expect, it } from 'vitest';
import type { Booking, RuleImpactResult } from '../generated/models';
import {
	approveOp,
	checkInOp,
	completeOp,
	createBookingOp,
	noShowOp,
	rejectOp,
	resetBookingsState,
	ruleImpactOp,
	upcomingBookingSummaryOp,
} from './bookingsOperations';
import {
	DEMO_SITE_TIMEZONE_OFFSET,
	PHONE_BOOTH_TYPE_ID,
	SPORTS_COURT_TYPE_ID,
} from './resourceTypesOperations';

// Seeded booking ids (bookingsOperations.ts's seedBookings).
const PENDING_APPROVAL_BOOKING_ID = '0193f4c7-6ba2-7dae-de91-805c3d2e1f0a';
const CONFIRMED_PHONE_BOOTH_BOOKING_ID = '8a4bf29c-4883-4836-8ce8-9126b41a873b';
const CONFIRMED_COURT_BOOKING_ID = '06364cc3-eea0-474a-af58-c86c15e8f0cf';

// Seeded bookings (bookingsOperations.ts's seedBookings): two fixed-date
// meeting-room bookings on 2026-12-15 (09:00-09:30 confirmed, 14:00-16:30
// pending_approval), plus a dynamic-time phone-booth booking and a
// dynamic-time sports-court booking, both starting 5 minutes before "now".

const DEC_15_RANGE = {
	from: `2026-12-15T00:00:00${DEMO_SITE_TIMEZONE_OFFSET}`,
	to: `2026-12-16T00:00:00${DEMO_SITE_TIMEZONE_OFFSET}`,
};

beforeEach(() => {
	resetBookingsState();
});

function impact(overrides: Partial<Parameters<typeof ruleImpactOp>[0]> = {}): RuleImpactResult {
	const result = ruleImpactOp({
		scope: {},
		consequence: 'deny',
		when: null,
		...DEC_15_RANGE,
		...overrides,
	});
	return result.body as RuleImpactResult;
}

describe('ruleImpactOp', () => {
	it('counts only bookings overlapping the given time range', () => {
		expect(impact().bookingsInRange).toBe(2); // the two fixed Dec 15 bookings
	});

	it('excludes bookings entirely outside the range', () => {
		const farFuture = impact({
			from: '2027-01-01T00:00:00+07:00',
			to: '2027-01-02T00:00:00+07:00',
		});
		expect(farFuture.bookingsInRange).toBe(0);
	});

	it('scope-filters bookings the same way a real evaluation would', () => {
		const now = new Date();
		const wideRange = {
			from: new Date(now.getTime() - 60 * 60_000).toISOString(),
			to: new Date(now.getTime() + 60 * 60_000).toISOString(),
		};
		// Both dynamic-time seeds (phone booth, sports court) overlap "now".
		expect(impact({ scope: {}, ...wideRange }).bookingsInRange).toBe(2);
		// Scoping to the phone booth's type excludes the sports-court booking.
		expect(
			impact({ scope: { resourceTypeId: PHONE_BOOTH_TYPE_ID }, ...wideRange }).bookingsInRange,
		).toBe(1);
		expect(
			impact({ scope: { resourceTypeId: SPORTS_COURT_TYPE_ID }, ...wideRange }).bookingsInRange,
		).toBe(1);
	});

	it('affectedCount reflects how many bookings in range the condition matches', () => {
		expect(impact({ when: null }).affectedCount).toBe(2); // no condition always matches
		expect(impact({ when: { '==': [1, 2] } }).affectedCount).toBe(0); // never matches
		expect(impact({ when: { in: ['guest', { var: 'user.roles' }] } }).affectedCount).toBe(2); // every demo booking is made by the one seeded "guest" member
	});

	it("decision mirrors the candidate rule's own consequence", () => {
		expect(impact({ consequence: 'deny' }).decision).toBe('deny');
		expect(impact({ consequence: 'require_approval' }).decision).toBe('require_approval');
		expect(impact({ consequence: 'require_payment' }).decision).toBe('require_payment');
	});
});

describe('upcomingBookingSummaryOp', () => {
	it('counts future active bookings and exposes the closest start per resource', () => {
		const result = upcomingBookingSummaryOp(new Date('2026-12-15T08:30:00+07:00').getTime());
		const meetingRoom = result.body.resources.find(
			(summary) => summary.resourceId === '0193f4c4-3e7f-7a7c-ab6e-5d3f0a9b8c7d',
		);

		expect(meetingRoom).toEqual({
			nextBookingStart: '2026-12-15T09:00:00+07:00',
			resourceId: '0193f4c4-3e7f-7a7c-ab6e-5d3f0a9b8c7d',
			upcomingBookingCount: 2,
		});
	});
});

describe('operator-triggered actor attribution', () => {
	it('approveOp attributes the transition to the demo operator, not `system`', () => {
		const result = approveOp(PENDING_APPROVAL_BOOKING_ID);
		const booking = result.body as Booking;
		const entry = booking.history.at(-1);
		expect(entry?.actor.type).toBe('user');
		expect(entry?.actor.id).toBeTruthy();
	});

	it('rejectOp attributes the transition to the demo operator, not `system`', () => {
		const result = rejectOp(PENDING_APPROVAL_BOOKING_ID, { reason: 'No longer needed' });
		const booking = result.body as Booking;
		const entry = booking.history.at(-1);
		expect(entry?.actor.type).toBe('user');
		expect(entry?.actor.id).toBeTruthy();
	});

	it('completeOp attributes the transition to the demo operator, not `system`', () => {
		checkInOp(CONFIRMED_PHONE_BOOTH_BOOKING_ID);
		const result = completeOp(CONFIRMED_PHONE_BOOTH_BOOKING_ID);
		const booking = result.body as Booking;
		const entry = booking.history.at(-1);
		expect(entry?.actor.type).toBe('user');
		expect(entry?.actor.id).toBeTruthy();
	});

	it('noShowOp attributes the transition to the demo operator, not `system`', () => {
		const result = noShowOp(CONFIRMED_COURT_BOOKING_ID);
		const booking = result.body as Booking;
		const entry = booking.history.at(-1);
		expect(entry?.actor.type).toBe('user');
		expect(entry?.actor.id).toBeTruthy();
	});
});

describe('createBookingOp idempotency', () => {
	const request = {
		resourceId: PHONE_BOOTH_TYPE_ID, // not a real resource, but isResourceFree falls back harmlessly
		start: '2026-12-20T09:00:00+07:00',
		end: '2026-12-20T09:30:00+07:00',
	};

	it('rejects a request with no Idempotency-Key', () => {
		const result = createBookingOp(request, null);
		expect(result.status).toBe(422);
	});

	it('replays the original booking for a repeated key with an identical body', () => {
		const first = createBookingOp(request, 'key-1');
		const second = createBookingOp(request, 'key-1');
		expect((second.body as Booking).id).toBe((first.body as Booking).id);
		expect(second.headers?.['Idempotent-Replayed']).toBe('true');
		expect(first.headers?.['Idempotent-Replayed']).toBeUndefined();
	});

	it('rejects a repeated key reused with a different body', () => {
		createBookingOp(request, 'key-2');
		const conflict = createBookingOp({ ...request, end: '2026-12-20T10:00:00+07:00' }, 'key-2');
		expect(conflict.status).toBe(422);
	});
});

describe('timestamp convention', () => {
	it("writes createBookingOp's timestamps in the site's offset, not bare UTC", () => {
		const result = createBookingOp(
			{
				resourceId: PHONE_BOOTH_TYPE_ID,
				start: '2026-12-21T09:00:00+07:00',
				end: '2026-12-21T09:30:00+07:00',
			},
			'key-3',
		);
		const booking = result.body as Booking;
		expect(booking.createdAt).toMatch(/\+07:00$/);
		expect(booking.updatedAt).toMatch(/\+07:00$/);
		expect(booking.history[0]?.occurredAt).toMatch(/\+07:00$/);
	});

	it("writes a transition's occurredAt in the site's offset, not bare UTC", () => {
		const result = noShowOp(CONFIRMED_COURT_BOOKING_ID);
		const booking = result.body as Booking;
		expect(booking.history.at(-1)?.occurredAt).toMatch(/\+07:00$/);
		expect(booking.updatedAt).toMatch(/\+07:00$/);
	});
});
