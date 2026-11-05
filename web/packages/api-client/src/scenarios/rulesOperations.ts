import jsonLogic from 'json-logic-js';
import type {
	CreateRuleRequest,
	PreviewRuleRequest,
	Rule,
	RuleConsequence,
	RuleEvalResult,
	RuleReason,
	RuleScope,
	UpdateRuleRequest,
} from '../generated/models';
import {
	DEMO_SITE_TIMEZONE_OFFSET,
	MEETING_ROOM_TYPE_ID,
	type OperationResult,
	SPORTS_COURT_TYPE_ID,
} from './resourceTypesOperations';

/**
 * Transport-agnostic rule CRUD and evaluation: the same demo "backend" logic
 * used by the in-browser MSW scenario (rulesStore.ts, for solo dev and
 * tests), by the shared mock server (mock-server/, so console and member see
 * each other's data), and by the rules-editor package's live preview — one
 * evaluator so a preview can never disagree with what publishing the rule
 * would actually do (docs/domain/rules.md).
 */

// The "Member's active bookings" condition clause (rules-editor/condition.ts's
// ACTIVE_BOOKINGS_IN_WINDOW_OP — duplicated here rather than imported, since
// this package is a dependency of rules-editor, not the other way around)
// compiles to this custom JSONLogic operation: how many of a member's active
// booking starts fall within the next `windowDays`, evaluated fresh against
// "now" every time a rule runs — the same math the old `quota` effect used.
jsonLogic.add_operation('activeBookingsCountInWindow', (starts: unknown, windowDays: unknown) => {
	const list = Array.isArray(starts) ? starts : [];
	const windowEndMs = Date.now() + (Number(windowDays) || 0) * 24 * 60 * 60_000;
	return list.filter(
		(start) => typeof start === 'string' && new Date(start).getTime() <= windowEndMs,
	).length;
});

const NO_EARLY_BOOKINGS_RULE_ID = '0193f4c8-6bb2-7dbe-9e80-8a6c3d2e1f0a';
/**
 * Demo preset (docs/demo-plan.md step 4's "over 4h needs approval" half) —
 * seeded disabled so that step is "enable this rule" instead of building it
 * from the form live. Tenant-wide scope (no resourceTypeId) so it applies no
 * matter which resource type step 1's live "create a space" moment produces
 * that day. Deliberately doesn't also preset "guests max 2h" — that half is
 * step 6's AI-moment content (typed as one plain-language sentence); seeding
 * it here would create a duplicate once the AI assistant publishes it live.
 */
const OVER_4H_NEEDS_APPROVAL_RULE_ID = '0193f4c8-8dd4-7fda-ba02-ac8e5f4a3b2c';
/**
 * Demo presets covering the condition clause types no other seeded rule
 * exercises yet ("Max active bookings" and "Booking starts within/after" —
 * see rules-editor/condition.ts) — also disabled, enable-to-demo. The quota
 * rule's cap (2, within 7 days) is deliberately already met by the two
 * dynamic-time seeded bookings in bookingsOperations.ts, so enabling it and
 * attempting any new booking denies instantly — no extra setup live.
 */
const GUEST_QUOTA_RULE_ID = 'ec47df1d-75a0-499c-a7d0-c8f2ce193cc8';
const COURT_ADVANCE_NOTICE_RULE_ID = '4bc9491c-4bce-4953-9927-4f85a58f7284';

function seedRules(): Rule[] {
	const createdAt = `2026-10-28T09:00:00${DEMO_SITE_TIMEZONE_OFFSET}`;
	return [
		{
			id: NO_EARLY_BOOKINGS_RULE_ID,
			label: 'No early bookings',
			scope: { resourceTypeId: MEETING_ROOM_TYPE_ID },
			consequence: 'deny',
			priority: 10,
			when: { '<': [{ var: 'booking.startHour' }, 9] },
			enabled: true,
			version: 1,
			createdAt,
			updatedAt: createdAt,
		},
		{
			id: OVER_4H_NEEDS_APPROVAL_RULE_ID,
			label: 'Bookings over 4 hours need approval',
			scope: {},
			consequence: 'require_approval',
			priority: 5,
			when: { '>': [{ var: 'booking.durationMinutes' }, 240] },
			enabled: false,
			version: 1,
			createdAt,
			updatedAt: createdAt,
		},
		{
			id: GUEST_QUOTA_RULE_ID,
			label: 'Guests get at most 2 upcoming bookings',
			scope: {},
			consequence: 'deny',
			priority: 5,
			when: {
				and: [
					{ in: ['guest', { var: 'user.groups' }] },
					{
						'>=': [{ activeBookingsCountInWindow: [{ var: 'usage.activeBookingStarts' }, 7] }, 2],
					},
				],
			},
			enabled: false,
			version: 1,
			createdAt,
			updatedAt: createdAt,
		},
		{
			id: COURT_ADVANCE_NOTICE_RULE_ID,
			label: 'Courts need 2 hours notice',
			scope: { resourceTypeId: SPORTS_COURT_TYPE_ID },
			consequence: 'deny',
			priority: 5,
			when: { '<=': [{ var: 'booking.startsInMinutes' }, 120] },
			enabled: false,
			version: 1,
			createdAt,
			updatedAt: createdAt,
		},
	];
}

let rules = seedRules();

/** Restores the seeded rules. Call between tests. */
export function resetRulesState(): void {
	rules = seedRules();
}

function notFound(detail: string): OperationResult<unknown> {
	return {
		status: 404,
		body: { type: 'about:blank', title: 'Not found', status: 404, code: 'NOT_FOUND', detail },
	};
}

function staleVersion(detail: string): OperationResult<unknown> {
	return {
		status: 409,
		body: {
			type: 'about:blank',
			title: 'Stale version',
			status: 409,
			code: 'STALE_VERSION',
			detail,
		},
	};
}

export function listRulesOp(query: {
	consequence?: string | null;
	siteId?: string | null;
	resourceTypeId?: string | null;
	resourceId?: string | null;
}): OperationResult<{ data: Rule[]; nextCursor: null }> {
	const filtered = rules.filter(
		(rule) =>
			(!query.consequence || rule.consequence === query.consequence) &&
			(!query.siteId || rule.scope.siteId === query.siteId) &&
			(!query.resourceTypeId || rule.scope.resourceTypeId === query.resourceTypeId) &&
			(!query.resourceId || rule.scope.resourceId === query.resourceId),
	);
	return { status: 200, body: { data: filtered, nextCursor: null } };
}

export function createRuleOp(body: CreateRuleRequest): OperationResult<unknown> {
	const now = new Date().toISOString();
	const created: Rule = {
		id: crypto.randomUUID(),
		label: body.label,
		scope: body.scope,
		consequence: body.consequence,
		priority: body.priority,
		when: body.when ?? undefined,
		enabled: body.enabled ?? true,
		version: 1,
		createdAt: now,
		updatedAt: now,
	};
	rules = [created, ...rules];
	return { status: 201, body: created };
}

export function updateRuleOp(ruleId: string, body: UpdateRuleRequest): OperationResult<unknown> {
	const found = rules.find((rule) => rule.id === ruleId);
	if (!found) return notFound('No rule with that id.');
	if (found.version !== body.baseVersion) {
		return staleVersion('Someone else changed this rule since you loaded it.');
	}

	const now = new Date().toISOString();
	const updated: Rule = {
		...found,
		label: body.label,
		priority: body.priority,
		when: body.when ?? undefined,
		enabled: body.enabled,
		version: found.version + 1,
		updatedAt: now,
	};
	rules = rules.map((rule) => (rule.id === updated.id ? updated : rule));
	return { status: 200, body: updated };
}

export function deleteRuleOp(ruleId: string): OperationResult<unknown> {
	const found = rules.find((rule) => rule.id === ruleId);
	if (!found) return notFound('No rule with that id.');
	rules = rules.filter((rule) => rule.id !== ruleId);
	return { status: 204, body: undefined };
}

/** Plain lookup (not wrapped in an OperationResult) for other operations that need the live rule set, e.g. when creating a booking. */
export function listAllRules(): Rule[] {
	return rules;
}

/**
 * The fixed evaluation context rules condition against (docs/domain/rules.md):
 * booking, resource, user, user.groups, time, usage. Kept internal — the
 * public API surface only exposes the simplified RuleEvalContext used for
 * previewing one rule in isolation (see sampleToEvalContext below).
 */
export interface RuleEvalInput {
	booking: {
		resourceId?: string;
		resourceTypeId?: string;
		siteId?: string;
		durationMinutes: number;
		startHour: number;
		startsInMinutes: number;
	};
	user: { id?: string; groups: string[] };
	/**
	 * `activeBookingStarts`, not a flat count: each "Member's active bookings"
	 * condition clause carries its own `windowDays`, evaluated via the custom
	 * `activeBookingsCountInWindow` JSONLogic operation below — a single
	 * precomputed number couldn't serve two such clauses with different
	 * windows in the same evaluation.
	 */
	usage: { activeBookingStarts: string[] };
}

/** Builds the rich evaluation context for a real booking request. */
export function bookingToEvalContext(params: {
	resourceId?: string;
	resourceTypeId?: string;
	siteId?: string;
	start: string;
	end: string;
	memberId?: string;
	memberGroups?: string[];
	activeBookingStarts?: string[];
}): RuleEvalInput {
	const startDate = new Date(params.start);
	const durationMinutes = (new Date(params.end).getTime() - startDate.getTime()) / 60_000;
	const startsInMinutes = Math.round((startDate.getTime() - Date.now()) / 60_000);
	return {
		booking: {
			resourceId: params.resourceId,
			resourceTypeId: params.resourceTypeId,
			siteId: params.siteId,
			durationMinutes,
			// The wall-clock hour as the site wrote it (e.g. the "07" in
			// "...T07:00:00+07:00"), not a UTC conversion — a "no bookings
			// before 9am" rule means the site's local 9am.
			startHour: Number(params.start.slice(11, 13)),
			startsInMinutes,
		},
		user: { id: params.memberId, groups: params.memberGroups ?? [] },
		usage: { activeBookingStarts: params.activeBookingStarts ?? [] },
	};
}

/** Expands the rules-editor's simplified sample context into the same shape real bookings are evaluated against, so a preview and a real booking can never disagree. */
export function sampleToEvalContext(sample: {
	userGroups?: string[];
	durationMinutes?: number;
	startsInMinutes?: number;
	activeBookingsForMember?: number;
}): RuleEvalInput {
	const startsInMinutes = sample.startsInMinutes ?? 1440;
	const startHour = new Date(Date.now() + startsInMinutes * 60_000).getUTCHours();
	// The preview only takes a flat sample count (there's no real booking
	// list to draw from), so it's turned into that many synthetic bookings
	// starting tomorrow — safely inside any window a quota rule might check,
	// without the preview needing to know what that window is.
	const activeBookingStarts = Array.from({ length: sample.activeBookingsForMember ?? 0 }, () =>
		new Date(Date.now() + 24 * 60 * 60_000).toISOString(),
	);
	return {
		booking: {
			durationMinutes: sample.durationMinutes ?? 60,
			startHour,
			startsInMinutes,
		},
		user: { groups: sample.userGroups ?? [] },
		usage: { activeBookingStarts },
	};
}

function scopeSpecificity(scope: RuleScope): number {
	if (scope.resourceId) return 4;
	if (scope.resourceTypeId) return 3;
	if (scope.siteId) return 2;
	return 1;
}

function scopeMatches(scope: RuleScope, booking: RuleEvalInput['booking']): boolean {
	if (scope.resourceId) return scope.resourceId === booking.resourceId;
	if (scope.resourceTypeId) return scope.resourceTypeId === booking.resourceTypeId;
	if (scope.siteId) return scope.siteId === booking.siteId;
	return true;
}

function conditionMatches(when: Rule['when'], context: RuleEvalInput): boolean {
	if (!when) return true;
	return Boolean(jsonLogic.apply(when as object, context));
}

export interface RuleDecision {
	reasons: RuleReason[];
	requiresApproval: boolean;
}

/**
 * Every enabled rule with the given consequence whose scope and condition
 * match this booking, highest priority (then most specific scope) first
 * (docs/domain/rules.md).
 */
function matchingRules(consequence: RuleConsequence, context: RuleEvalInput): Rule[] {
	return rules
		.filter((rule) => rule.enabled && rule.consequence === consequence)
		.filter((rule) => scopeMatches(rule.scope, context.booking))
		.filter((rule) => conditionMatches(rule.when, context))
		.sort(
			(a, b) => b.priority - a.priority || scopeSpecificity(b.scope) - scopeSpecificity(a.scope),
		);
}

/** Runs every rule against a real booking request and returns the deny reasons (if any) and whether approval is required (docs/domain/booking.md's pipeline steps 3–5). */
export function evaluateBooking(context: RuleEvalInput): RuleDecision {
	const denyMatches = matchingRules('deny', context);
	const approvalMatches = matchingRules('require_approval', context);
	return {
		reasons: denyMatches.map((rule) => ({ ruleId: rule.id, message: rule.label })),
		requiresApproval: approvalMatches.length > 0,
	};
}

/** Previews one rule-in-progress (not yet saved) against a sample context — the same `conditionMatches` a real booking runs through, so this can never disagree with what publishing it would actually do. */
export function previewRuleOp(body: PreviewRuleRequest): OperationResult<RuleEvalResult> {
	const context = sampleToEvalContext(body.context);
	const matched = conditionMatches(body.when, context);
	if (!matched) {
		return { status: 200, body: { matched: false, decision: 'allow', reasons: [] } };
	}
	if (body.consequence === 'require_approval') {
		return { status: 200, body: { matched: true, decision: 'require_approval', reasons: [] } };
	}
	return {
		status: 200,
		body: {
			matched: true,
			decision: 'deny',
			reasons: [
				{ ruleId: 'preview', message: 'This sample booking would be blocked by this rule.' },
			],
		},
	};
}
