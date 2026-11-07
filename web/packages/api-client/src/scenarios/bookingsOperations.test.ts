import { beforeEach, describe, expect, it } from 'vitest';
import type { RuleImpactResult } from '../generated/models';
import { resetBookingsState, ruleImpactOp } from './bookingsOperations';
import {
	DEMO_SITE_TIMEZONE_OFFSET,
	PHONE_BOOTH_TYPE_ID,
	SPORTS_COURT_TYPE_ID,
} from './resourceTypesOperations';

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
		expect(impact({ when: { in: ['guest', { var: 'user.groups' }] } }).affectedCount).toBe(2); // every demo booking is made by the one seeded "guest" member
	});

	it("decision mirrors the candidate rule's own consequence", () => {
		expect(impact({ consequence: 'deny' }).decision).toBe('deny');
		expect(impact({ consequence: 'require_approval' }).decision).toBe('require_approval');
	});
});
