import { beforeEach, describe, expect, it } from 'vitest';
import type { Rule } from '../generated/models';
import {
	COURT_1_ID,
	resetResourceTypesState,
	SPORTS_COURT_TYPE_ID,
} from './resourceTypesOperations';
import {
	bookingToEvalContext,
	createRuleOp,
	deleteRuleOp,
	evaluateBooking,
	listRulesOp,
	type RuleEvalInput,
	resetRulesState,
	updateRuleOp,
} from './rulesOperations';

const MEETING_ROOM_TYPE_ID = '0193f4c4-2d6e-7f6b-ba5d-4c2e9f8a7b6c';
const CONFERENCE_ROOM_TYPE_ID = '0193f4c2-7a3b-7c3e-8e2a-3f1c7d6e5f4b';
const RESOURCE_A = 'resource-a';
const SITE_ID = 'site-1';

function baseContext(overrides: Partial<RuleEvalInput['booking']> = {}): RuleEvalInput {
	return {
		booking: {
			resourceId: RESOURCE_A,
			resourceTypeId: MEETING_ROOM_TYPE_ID,
			siteId: SITE_ID,
			durationMinutes: 60,
			startHour: 10,
			startsInMinutes: 1440,
			...overrides,
		},
		user: { id: 'member-1', roles: ['guest'] },
		usage: { activeBookingStarts: [] },
	};
}

function addRule(overrides: Partial<Parameters<typeof createRuleOp>[0]> = {}): Rule {
	const result = createRuleOp({
		label: 'Test rule',
		scope: {},
		consequence: 'deny',
		priority: 0,
		...overrides,
	});
	return result.body as Rule;
}

beforeEach(() => {
	resetResourceTypesState();
	resetRulesState();
});

describe('scope matching and specificity', () => {
	it('a tenant-wide rule (empty scope) matches any booking', () => {
		addRule({ scope: {} });
		const { reasons } = evaluateBooking(baseContext());
		expect(reasons).toHaveLength(1);
	});

	it('a resource-type-scoped rule only matches bookings of that type', () => {
		addRule({ scope: { resourceTypeId: MEETING_ROOM_TYPE_ID } });
		expect(evaluateBooking(baseContext()).reasons).toHaveLength(1);
		expect(
			evaluateBooking(baseContext({ resourceTypeId: CONFERENCE_ROOM_TYPE_ID })).reasons,
		).toHaveLength(0);
	});

	it('a resource-scoped rule only matches that exact resource, not its whole type', () => {
		addRule({ scope: { resourceId: RESOURCE_A } });
		expect(evaluateBooking(baseContext()).reasons).toHaveLength(1);
		expect(evaluateBooking(baseContext({ resourceId: 'resource-b' })).reasons).toHaveLength(0);
	});

	it('a site-scoped rule only matches bookings at that site', () => {
		addRule({ scope: { siteId: SITE_ID } });
		expect(evaluateBooking(baseContext()).reasons).toHaveLength(1);
		expect(evaluateBooking(baseContext({ siteId: 'other-site' })).reasons).toHaveLength(0);
	});

	it('orders matched rules by priority, highest first', () => {
		addRule({ label: 'low priority', priority: 1 });
		addRule({ label: 'high priority', priority: 10 });
		const { reasons } = evaluateBooking(baseContext());
		expect(reasons.map((r) => r.message)).toEqual(['high priority', 'low priority']);
	});

	it('ties in priority go to the more specific scope first (docs/domain/rules.md)', () => {
		addRule({ label: 'tenant-wide', priority: 5, scope: {} });
		addRule({
			label: 'resource-type-scoped',
			priority: 5,
			scope: { resourceTypeId: MEETING_ROOM_TYPE_ID },
		});
		addRule({ label: 'resource-scoped', priority: 5, scope: { resourceId: RESOURCE_A } });
		const { reasons } = evaluateBooking(baseContext());
		expect(reasons.map((r) => r.message)).toEqual([
			'resource-scoped',
			'resource-type-scoped',
			'tenant-wide',
		]);
	});

	it('never matches a disabled rule', () => {
		addRule({ enabled: false });
		expect(evaluateBooking(baseContext()).reasons).toHaveLength(0);
	});
});

describe('condition matching', () => {
	it('a rule with no condition always matches', () => {
		addRule({ when: null });
		expect(evaluateBooking(baseContext()).reasons).toHaveLength(1);
	});

	it('evaluates a JSONLogic condition against the real context, e.g. user.roles', () => {
		addRule({ when: { in: ['guest', { var: 'user.roles' }] } });
		expect(evaluateBooking(baseContext()).reasons).toHaveLength(1);
		expect(evaluateBooking({ ...baseContext(), user: { roles: ['staff'] } }).reasons).toHaveLength(
			0,
		);
	});
});

describe('consequence (docs/domain/rules.md)', () => {
	it('a "deny" rule denies when its condition matches, and never requires approval', () => {
		addRule({ consequence: 'deny', when: null });
		const decision = evaluateBooking(baseContext());
		expect(decision.reasons).toHaveLength(1);
		expect(decision.requiresApproval).toBe(false);
	});

	it('a "require_approval" rule requires approval instead of denying, and reports no reasons', () => {
		addRule({ consequence: 'require_approval', when: null });
		const decision = evaluateBooking(baseContext());
		expect(decision.requiresApproval).toBe(true);
		expect(decision.reasons).toHaveLength(0);
	});

	it('does not require approval when no require_approval rule matches', () => {
		addRule({ consequence: 'require_approval', when: { in: ['staff', { var: 'user.roles' }] } });
		expect(evaluateBooking(baseContext()).requiresApproval).toBe(false);
	});

	it('collects deny reasons and the approval flag independently, from separate rules', () => {
		addRule({ consequence: 'deny', label: 'deny reason' });
		addRule({ consequence: 'require_approval', label: 'approval reason' });
		const decision = evaluateBooking(baseContext());
		expect(decision.reasons.map((r) => r.message)).toEqual(['deny reason']);
		expect(decision.requiresApproval).toBe(true);
	});

	it('sets the payment flag without denying when a matching require_payment rule applies', () => {
		addRule({
			consequence: 'require_payment',
			scope: { resourceId: COURT_1_ID },
			when: { in: ['guest', { var: 'user.roles' }] },
		});
		const decision = evaluateBooking(
			baseContext({ resourceId: COURT_1_ID, resourceTypeId: SPORTS_COURT_TYPE_ID }),
		);
		expect(decision.requiresPayment).toBe(true);
		expect(decision.reasons).toHaveLength(0);
	});

	it('does not set the payment flag when the require_payment condition does not match', () => {
		addRule({
			consequence: 'require_payment',
			scope: { resourceId: COURT_1_ID },
			when: { in: ['staff', { var: 'user.roles' }] },
		});
		expect(
			evaluateBooking(baseContext({ resourceId: COURT_1_ID, resourceTypeId: SPORTS_COURT_TYPE_ID }))
				.requiresPayment,
		).toBe(false);
	});
});

describe('the "Member\'s active bookings" condition clause', () => {
	// What the rules-editor condition builder's active-bookings clause
	// compiles to (condition.ts's ACTIVE_BOOKINGS_IN_WINDOW_OP) — written
	// directly here rather than via `compileCondition`, since this package is
	// a dependency of rules-editor, not the other way around.
	function activeBookingsAtMax(maxCount: number, windowDays: number) {
		return {
			'>=': [
				{ activeBookingsCountInWindow: [{ var: 'usage.activeBookingStarts' }, windowDays] },
				maxCount,
			],
		};
	}

	it('denies at or over the limit, counting only bookings within windowDays', () => {
		addRule({ scope: {}, when: activeBookingsAtMax(2, 7) });
		expect(evaluateBooking(baseContext()).reasons).toHaveLength(0);

		const inOneDay = new Date(Date.now() + 1 * 24 * 60 * 60_000).toISOString();
		const inTwentyDays = new Date(Date.now() + 20 * 24 * 60 * 60_000).toISOString();

		const underLimit = { ...baseContext(), usage: { activeBookingStarts: [inOneDay] } };
		expect(evaluateBooking(underLimit).reasons).toHaveLength(0);

		const atLimit = { ...baseContext(), usage: { activeBookingStarts: [inOneDay, inOneDay] } };
		expect(evaluateBooking(atLimit).reasons).toHaveLength(1);

		// Same count, but both bookings fall outside the 7-day window, so they shouldn't count.
		const outsideWindow = {
			...baseContext(),
			usage: { activeBookingStarts: [inTwentyDays, inTwentyDays] },
		};
		expect(evaluateBooking(outsideWindow).reasons).toHaveLength(0);
	});
});

describe('bookingToEvalContext', () => {
	it('reads the start hour from the ISO string as written, not a UTC conversion', () => {
		const context = bookingToEvalContext({
			start: '2026-12-15T07:00:00+07:00',
			end: '2026-12-15T07:30:00+07:00',
		});
		expect(context.booking.startHour).toBe(7);
	});

	it('computes duration in minutes from start/end', () => {
		const context = bookingToEvalContext({
			start: '2026-12-15T09:00:00+07:00',
			end: '2026-12-15T11:30:00+07:00',
		});
		expect(context.booking.durationMinutes).toBe(150);
	});
});

describe('rule CRUD', () => {
	it('creates a rule with version 1 and enabled defaulting to true', () => {
		const result = createRuleOp({
			label: 'New rule',
			scope: {},
			consequence: 'deny',
			priority: 0,
		});
		expect(result.status).toBe(201);
		expect((result.body as Rule).version).toBe(1);
		expect((result.body as Rule).enabled).toBe(true);
	});

	it('rejects an enabled require_payment rule whose resource type has no price', () => {
		const result = createRuleOp({
			label: 'Meeting room must be paid',
			scope: { resourceTypeId: MEETING_ROOM_TYPE_ID },
			consequence: 'require_payment',
			priority: 0,
		});
		expect(result.status).toBe(422);
		expect(result.body).toMatchObject({
			code: 'VALIDATION_FAILED',
			errors: [{ field: 'consequence', message: expect.stringContaining('payment amount') }],
		});
	});

	it('allows an unpriced require_payment draft while disabled, then rejects enabling it', () => {
		const created = addRule({
			consequence: 'require_payment',
			enabled: false,
			scope: { resourceTypeId: MEETING_ROOM_TYPE_ID },
		});
		expect(created.enabled).toBe(false);

		const enabled = updateRuleOp(created.id, {
			baseVersion: created.version,
			label: created.label,
			priority: created.priority,
			when: created.when ?? null,
			enabled: true,
		});
		expect(enabled.status).toBe(422);
		expect((enabled.body as { code: string }).code).toBe('VALIDATION_FAILED');
	});

	it('updates a rule and bumps its version', () => {
		const created = addRule({ label: 'Original' });
		const updated = updateRuleOp(created.id, {
			baseVersion: created.version,
			label: 'Renamed',
			priority: 5,
			when: null,
			enabled: true,
		});
		expect(updated.status).toBe(200);
		expect((updated.body as Rule).label).toBe('Renamed');
		expect((updated.body as Rule).version).toBe(2);
	});

	it('409s with STALE_VERSION when updating from an old version', () => {
		const created = addRule();
		const result = updateRuleOp(created.id, {
			baseVersion: created.version - 1,
			label: 'Renamed',
			priority: 0,
			when: null,
			enabled: true,
		});
		expect(result.status).toBe(409);
		expect((result.body as { code: string }).code).toBe('STALE_VERSION');
	});

	it('404s updating or deleting a rule that does not exist', () => {
		expect(
			updateRuleOp('missing', {
				baseVersion: 1,
				label: 'x',
				priority: 0,
				when: null,
				enabled: true,
			}).status,
		).toBe(404);
		expect(deleteRuleOp('missing').status).toBe(404);
	});

	it('deletes a rule', () => {
		const created = addRule();
		expect(deleteRuleOp(created.id).status).toBe(204);
		expect(listRulesOp({}).body.data.find((r) => r.id === created.id)).toBeUndefined();
	});

	it('lists rules filtered by consequence and scope', () => {
		// Seeded rules already include: "No early bookings" (deny, scoped to
		// MEETING_ROOM_TYPE_ID), one tenant-wide require_approval preset, and
		// two more tenant/sports-court-scoped deny presets — three deny, one
		// require_approval.
		addRule({ consequence: 'deny', scope: { resourceTypeId: MEETING_ROOM_TYPE_ID } });
		addRule({ consequence: 'require_approval', scope: {} });
		expect(listRulesOp({ consequence: 'deny' }).body.data).toHaveLength(4);
		expect(listRulesOp({ resourceTypeId: MEETING_ROOM_TYPE_ID }).body.data).toHaveLength(2);
		expect(listRulesOp({ consequence: 'require_approval' }).body.data).toHaveLength(2);
		expect(listRulesOp({}).body.data.length).toBeGreaterThanOrEqual(6);
	});
});
