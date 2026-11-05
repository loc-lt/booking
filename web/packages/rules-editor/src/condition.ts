import type { RuleWhen } from '@booking-core/api-client';

/**
 * The one real member group this demo's evaluation context can ever produce
 * (bookingsOperations.ts's `DEMO_MEMBER_GROUPS` — there's no real
 * membership/group management screen yet), so the group clause's value
 * picker is constrained to this rather than free text: any other value can
 * never match. Revisit once a real membership/group system exists.
 */
export const KNOWN_MEMBER_GROUPS = ['guest'];

export type NumericOperator = '>' | '>=' | '<' | '<=' | '==';

export const NUMERIC_OPERATOR_LABELS: Record<NumericOperator, string> = {
	'>': 'is more than',
	'>=': 'is at least',
	'<': 'is less than',
	'<=': 'is at most',
	'==': 'is exactly',
};

const NUMERIC_OPERATORS = Object.keys(NUMERIC_OPERATOR_LABELS) as NumericOperator[];

export type NumericConditionField = 'booking.durationMinutes' | 'booking.startHour';

export const NUMERIC_FIELD_LABELS: Record<NumericConditionField, string> = {
	'booking.durationMinutes': 'Booking duration (minutes)',
	'booking.startHour': 'Booking start hour (0-23)',
};

const NUMERIC_FIELDS = Object.keys(NUMERIC_FIELD_LABELS) as NumericConditionField[];

export type TimeUnit = 'minutes' | 'days';

export const TIME_UNIT_LABELS: Record<TimeUnit, string> = {
	minutes: 'minutes',
	days: 'days',
};

export type GroupClauseMode = 'is' | 'is_not';

export const GROUP_CLAUSE_MODE_LABELS: Record<GroupClauseMode, string> = {
	is: 'is in',
	is_not: 'is not in',
};

export type StartsClauseMode = 'within' | 'after';

export const STARTS_CLAUSE_MODE_LABELS: Record<StartsClauseMode, string> = {
	within: 'within',
	after: 'at least',
};

/** "Member is in group" — `allowed_groups`'s old "must be in at least one of" is `mode: 'is_not'`, since a condition that MATCHES now always denies (on `eligibility`/`limits`): matching "is not in any of [the allowed groups]" denies exactly the members `allowed_groups` used to. */
export interface GroupClause {
	kind: 'group';
	mode: GroupClauseMode;
	groups: string[];
}

export interface NumericClause {
	kind: 'numeric';
	field: NumericConditionField;
	operator: NumericOperator;
	value: string;
}

/** Replaces the old `advance_window` effect — one bound per clause instance; a rule wanting both a minimum and a maximum notice period adds two of these (see docs/domain/rules.md). */
export interface StartsClause {
	kind: 'starts';
	/** 'within' = starts no later than this (soon); 'after' = starts no sooner than this. */
	mode: StartsClauseMode;
	amount: string;
	unit: TimeUnit;
}

/**
 * Replaces the old `quota` effect — a cap on how many active bookings the
 * member may already hold starting in the next `windowDays`. `maxCount` is
 * the cap itself (e.g. 2 means "at most 2 upcoming at once"); matching this
 * clause means the member is already AT the cap, i.e. their existing count
 * is `>= maxCount` (adding one more would exceed it).
 */
export interface ActiveBookingsClause {
	kind: 'active_bookings';
	maxCount: string;
	windowDays: string;
}

export type RuleConditionClause = GroupClause | NumericClause | StartsClause | ActiveBookingsClause;

/** One concrete, nameable choice in the clause-type picker — finer-grained than `RuleConditionClause['kind']` alone, since the two numeric fields get their own named entries rather than a second "which field" picker. */
export type ClauseTypeId = 'active_bookings' | 'duration' | 'group' | 'start_hour' | 'starts';

export const CLAUSE_TYPE_LABELS: Record<ClauseTypeId, string> = {
	group: 'Member is in group',
	duration: 'Booking duration (minutes)',
	start_hour: 'Booking start hour (0-23)',
	starts: 'Booking starts within/after',
	active_bookings: 'Max active bookings',
};

export function clauseTypeIdFor(clause: RuleConditionClause): ClauseTypeId {
	if (clause.kind === 'numeric') {
		return clause.field === 'booking.durationMinutes' ? 'duration' : 'start_hour';
	}
	return clause.kind;
}

export function defaultClauseFor(typeId: ClauseTypeId): RuleConditionClause {
	switch (typeId) {
		case 'group':
			return { kind: 'group', mode: 'is', groups: [] };
		case 'duration':
			return { kind: 'numeric', field: 'booking.durationMinutes', operator: '>', value: '' };
		case 'start_hour':
			return { kind: 'numeric', field: 'booking.startHour', operator: '<', value: '' };
		case 'starts':
			return { kind: 'starts', mode: 'within', amount: '', unit: 'minutes' };
		case 'active_bookings':
			return { kind: 'active_bookings', maxCount: '', windowDays: '' };
		default:
			return { kind: 'group', mode: 'is', groups: [] };
	}
}

const GROUPS_VAR = 'user.groups';
const STARTS_IN_MINUTES_VAR = 'booking.startsInMinutes';
const ACTIVE_BOOKING_STARTS_VAR = 'usage.activeBookingStarts';
/** The custom JSONLogic operation `compileActiveBookingsClause` compiles into and `rulesOperations.ts` registers — counts `usage.activeBookingStarts` falling within the next N days of whenever the rule actually runs. */
export const ACTIVE_BOOKINGS_IN_WINDOW_OP = 'activeBookingsCountInWindow';

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null;
}

function isVarRef(fragment: unknown, name: string): boolean {
	return isRecord(fragment) && fragment.var === name;
}

/** `{in: [group, {var: user.groups}]}` for one group, or an `or` of those for several — the shape `parseMembership` decompiles back. */
function membershipExpr(groups: string[]): Record<string, unknown> | null {
	const clean = [...new Set(groups.map((group) => group.trim()).filter(Boolean))];
	if (clean.length === 0) return null;
	if (clean.length === 1) return { in: [clean[0], { var: GROUPS_VAR }] };
	return { or: clean.map((group) => ({ in: [group, { var: GROUPS_VAR }] })) };
}

function compileGroupClause(clause: GroupClause): Record<string, unknown> | null {
	const membership = membershipExpr(clause.groups);
	if (!membership) return null;
	return clause.mode === 'is' ? membership : { '!': membership };
}

function compileNumericClause(clause: NumericClause): Record<string, unknown> | null {
	const value = Number(clause.value);
	if (clause.value.trim() === '' || Number.isNaN(value)) return null;
	return { [clause.operator]: [{ var: clause.field }, value] };
}

function compileStartsClause(clause: StartsClause): Record<string, unknown> | null {
	const amount = Number(clause.amount);
	if (clause.amount.trim() === '' || Number.isNaN(amount) || amount < 0) return null;
	const thresholdMinutes = clause.unit === 'days' ? amount * 24 * 60 : amount;
	const operator = clause.mode === 'within' ? '<=' : '>=';
	return { [operator]: [{ var: STARTS_IN_MINUTES_VAR }, thresholdMinutes] };
}

function compileActiveBookingsClause(clause: ActiveBookingsClause): Record<string, unknown> | null {
	const maxCount = Number(clause.maxCount);
	const windowDays = Number(clause.windowDays);
	if (
		clause.maxCount.trim() === '' ||
		clause.windowDays.trim() === '' ||
		Number.isNaN(maxCount) ||
		Number.isNaN(windowDays)
	) {
		return null;
	}
	return {
		'>=': [
			{ [ACTIVE_BOOKINGS_IN_WINDOW_OP]: [{ var: ACTIVE_BOOKING_STARTS_VAR }, windowDays] },
			maxCount,
		],
	};
}

function compileClause(clause: RuleConditionClause): Record<string, unknown> | null {
	switch (clause.kind) {
		case 'group':
			return compileGroupClause(clause);
		case 'numeric':
			return compileNumericClause(clause);
		case 'starts':
			return compileStartsClause(clause);
		case 'active_bookings':
			return compileActiveBookingsClause(clause);
		default:
			return null;
	}
}

/** Compiles a list of clauses (combined with AND) into the JSONLogic `when` a rule stores. */
export function compileCondition(clauses: RuleConditionClause[]): RuleWhen {
	const compiled = clauses
		.map(compileClause)
		.filter((c): c is Record<string, unknown> => c !== null);
	if (compiled.length === 0) return null;
	if (compiled.length === 1) {
		const [only] = compiled;
		return only ?? null;
	}
	return { and: compiled };
}

/** Recognises `membershipExpr`'s two shapes — a single `in`, or an `or` of them — and returns the groups either names. */
function parseMembership(fragment: unknown): string[] | null {
	if (!isRecord(fragment)) return null;

	if ('in' in fragment) {
		const args = fragment.in;
		if (
			Array.isArray(args) &&
			args.length === 2 &&
			typeof args[0] === 'string' &&
			isVarRef(args[1], GROUPS_VAR)
		) {
			return [args[0]];
		}
		return null;
	}

	if ('or' in fragment && Array.isArray(fragment.or)) {
		const groups: string[] = [];
		for (const item of fragment.or) {
			const single = parseMembership(item);
			if (single?.length !== 1) return null;
			groups.push(...single);
		}
		return groups.length > 0 ? groups : null;
	}

	return null;
}

function parseGroupClause(fragment: unknown): GroupClause | null {
	if (isRecord(fragment) && '!' in fragment) {
		const groups = parseMembership(fragment['!']);
		return groups ? { kind: 'group', mode: 'is_not', groups } : null;
	}
	const groups = parseMembership(fragment);
	return groups ? { kind: 'group', mode: 'is', groups } : null;
}

function singleOperatorEntry(fragment: unknown): [string, unknown[]] | null {
	if (!isRecord(fragment)) return null;
	const entries = Object.entries(fragment);
	if (entries.length !== 1) return null;
	const [op, args] = entries[0] as [string, unknown];
	return Array.isArray(args) && args.length === 2 ? [op, args] : null;
}

function parseNumericClause(fragment: unknown): NumericClause | null {
	const entry = singleOperatorEntry(fragment);
	if (!entry) return null;
	const [op, [varRef, value]] = entry;
	if (!NUMERIC_OPERATORS.includes(op as NumericOperator) || typeof value !== 'number') return null;
	const field = NUMERIC_FIELDS.find((candidate) => isVarRef(varRef, candidate));
	return field
		? { kind: 'numeric', field, operator: op as NumericOperator, value: String(value) }
		: null;
}

function parseStartsClause(fragment: unknown): StartsClause | null {
	const entry = singleOperatorEntry(fragment);
	if (!entry) return null;
	const [op, [varRef, value]] = entry;
	if (
		(op !== '<=' && op !== '>=') ||
		typeof value !== 'number' ||
		!isVarRef(varRef, STARTS_IN_MINUTES_VAR)
	) {
		return null;
	}
	const mode: StartsClauseMode = op === '<=' ? 'within' : 'after';
	if (value > 0 && value % (24 * 60) === 0) {
		return { kind: 'starts', mode, amount: String(value / (24 * 60)), unit: 'days' };
	}
	return { kind: 'starts', mode, amount: String(value), unit: 'minutes' };
}

function parseActiveBookingsClause(fragment: unknown): ActiveBookingsClause | null {
	const entry = singleOperatorEntry(fragment);
	if (!entry) return null;
	const [op, [countExpr, maxCount]] = entry;
	if (op !== '>=' || typeof maxCount !== 'number' || !isRecord(countExpr)) return null;

	const innerArgs = countExpr[ACTIVE_BOOKINGS_IN_WINDOW_OP];
	if (!Array.isArray(innerArgs) || innerArgs.length !== 2) return null;
	const [starts, windowDays] = innerArgs;
	if (!isVarRef(starts, ACTIVE_BOOKING_STARTS_VAR) || typeof windowDays !== 'number') return null;

	return { kind: 'active_bookings', maxCount: String(maxCount), windowDays: String(windowDays) };
}

function parseClause(fragment: unknown): RuleConditionClause | null {
	return (
		parseActiveBookingsClause(fragment) ??
		parseStartsClause(fragment) ??
		parseNumericClause(fragment) ??
		parseGroupClause(fragment)
	);
}

/** Decompiles a rule's `when` back into clauses this builder can edit. Unrecognised JSONLogic (hand-authored, or from a future extension) parses to an empty list rather than guessing. */
export function parseCondition(when: RuleWhen | undefined): RuleConditionClause[] {
	if (!when) return [];
	if (isRecord(when) && 'and' in when && Array.isArray(when.and)) {
		return when.and
			.map(parseClause)
			.filter((clause): clause is RuleConditionClause => clause !== null);
	}
	const single = parseClause(when);
	return single ? [single] : [];
}
