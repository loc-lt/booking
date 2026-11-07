import { describe, expect, it } from 'vitest';
import {
	type ClauseTypeId,
	clauseTypeIdFor,
	compileCondition,
	defaultClauseFor,
	parseCondition,
	type RuleConditionClause,
} from './condition';

describe('compileCondition', () => {
	it('compiles no clauses to null (the rule always applies)', () => {
		expect(compileCondition([])).toBeNull();
	});

	it('compiles a single "is" group clause to an "in" check against user.groups', () => {
		const clauses: RuleConditionClause[] = [{ kind: 'group', mode: 'is', groups: ['guest'] }];
		expect(compileCondition(clauses)).toEqual({ in: ['guest', { var: 'user.groups' }] });
	});

	it('compiles a multi-group "is" clause to an "or" of "in" checks', () => {
		const clauses: RuleConditionClause[] = [
			{ kind: 'group', mode: 'is', groups: ['guest', 'vip'] },
		];
		expect(compileCondition(clauses)).toEqual({
			or: [{ in: ['guest', { var: 'user.groups' }] }, { in: ['vip', { var: 'user.groups' }] }],
		});
	});

	it('compiles an "is not" group clause to a negated membership check — allowed_groups\'s replacement', () => {
		const clauses: RuleConditionClause[] = [
			{ kind: 'group', mode: 'is_not', groups: ['staff', 'vip'] },
		];
		expect(compileCondition(clauses)).toEqual({
			'!': {
				or: [{ in: ['staff', { var: 'user.groups' }] }, { in: ['vip', { var: 'user.groups' }] }],
			},
		});
	});

	it('drops a group clause with no groups instead of compiling garbage', () => {
		expect(compileCondition([{ kind: 'group', mode: 'is', groups: [] }])).toBeNull();
	});

	it('compiles a single numeric clause to the matching comparison operator', () => {
		const clauses: RuleConditionClause[] = [
			{ kind: 'numeric', field: 'booking.durationMinutes', operator: '>', value: '120' },
		];
		expect(compileCondition(clauses)).toEqual({
			'>': [{ var: 'booking.durationMinutes' }, 120],
		});
	});

	it('drops a numeric clause with a non-numeric value instead of compiling garbage', () => {
		const clauses: RuleConditionClause[] = [
			{ kind: 'numeric', field: 'booking.durationMinutes', operator: '>', value: 'not a number' },
		];
		expect(compileCondition(clauses)).toBeNull();
	});

	it('compiles a "within" starts clause in minutes to a <=', () => {
		const clauses: RuleConditionClause[] = [
			{ kind: 'starts', mode: 'within', amount: '60', unit: 'minutes' },
		];
		expect(compileCondition(clauses)).toEqual({ '<=': [{ var: 'booking.startsInMinutes' }, 60] });
	});

	it('compiles an "after" starts clause in days to a >=, converted to minutes', () => {
		const clauses: RuleConditionClause[] = [
			{ kind: 'starts', mode: 'after', amount: '7', unit: 'days' },
		];
		expect(compileCondition(clauses)).toEqual({
			'>=': [{ var: 'booking.startsInMinutes' }, 7 * 24 * 60],
		});
	});

	it('compiles an active-bookings clause to the windowed-count custom operation', () => {
		const clauses: RuleConditionClause[] = [
			{ kind: 'active_bookings', maxCount: '3', windowDays: '7' },
		];
		expect(compileCondition(clauses)).toEqual({
			'>=': [{ activeBookingsCountInWindow: [{ var: 'usage.activeBookingStarts' }, 7] }, 3],
		});
	});

	it('combines multiple clauses with "and"', () => {
		const clauses: RuleConditionClause[] = [
			{ kind: 'group', mode: 'is', groups: ['guest'] },
			{ kind: 'numeric', field: 'booking.durationMinutes', operator: '>', value: '240' },
		];
		expect(compileCondition(clauses)).toEqual({
			and: [
				{ in: ['guest', { var: 'user.groups' }] },
				{ '>': [{ var: 'booking.durationMinutes' }, 240] },
			],
		});
	});
});

describe('parseCondition', () => {
	it('parses null/absent back to no clauses', () => {
		expect(parseCondition(null)).toEqual([]);
		expect(parseCondition(undefined)).toEqual([]);
	});

	it('round-trips the seeded "no early bookings" condition', () => {
		const when = { '<': [{ var: 'booking.startHour' }, 9] };
		const clauses = parseCondition(when);
		expect(clauses).toEqual([
			{ kind: 'numeric', field: 'booking.startHour', operator: '<', value: '9' },
		]);
		expect(compileCondition(clauses)).toEqual(when);
	});

	it('round-trips a single-group "is" condition', () => {
		const when = { in: ['guest', { var: 'user.groups' }] };
		const clauses = parseCondition(when);
		expect(clauses).toEqual([{ kind: 'group', mode: 'is', groups: ['guest'] }]);
		expect(compileCondition(clauses)).toEqual(when);
	});

	it('round-trips a multi-group "is" condition', () => {
		const when = {
			or: [{ in: ['guest', { var: 'user.groups' }] }, { in: ['vip', { var: 'user.groups' }] }],
		};
		const clauses = parseCondition(when);
		expect(clauses).toEqual([{ kind: 'group', mode: 'is', groups: ['guest', 'vip'] }]);
		expect(compileCondition(clauses)).toEqual(when);
	});

	it('round-trips an "is not" group condition', () => {
		const when = { '!': { in: ['staff', { var: 'user.groups' }] } };
		const clauses = parseCondition(when);
		expect(clauses).toEqual([{ kind: 'group', mode: 'is_not', groups: ['staff'] }]);
		expect(compileCondition(clauses)).toEqual(when);
	});

	it('round-trips a "within" starts condition, inferring minutes when not a whole number of days', () => {
		const when = { '<=': [{ var: 'booking.startsInMinutes' }, 90] };
		const clauses = parseCondition(when);
		expect(clauses).toEqual([{ kind: 'starts', mode: 'within', amount: '90', unit: 'minutes' }]);
		expect(compileCondition(clauses)).toEqual(when);
	});

	it('round-trips an "after" starts condition, inferring days when the value is a whole number of them', () => {
		const when = { '>=': [{ var: 'booking.startsInMinutes' }, 3 * 24 * 60] };
		const clauses = parseCondition(when);
		expect(clauses).toEqual([{ kind: 'starts', mode: 'after', amount: '3', unit: 'days' }]);
		expect(compileCondition(clauses)).toEqual(when);
	});

	it('round-trips an active-bookings condition', () => {
		const when = {
			'>=': [{ activeBookingsCountInWindow: [{ var: 'usage.activeBookingStarts' }, 7] }, 3],
		};
		const clauses = parseCondition(when);
		expect(clauses).toEqual([{ kind: 'active_bookings', maxCount: '3', windowDays: '7' }]);
		expect(compileCondition(clauses)).toEqual(when);
	});

	it('round-trips an "and" of multiple clauses', () => {
		const when = {
			and: [
				{ in: ['guest', { var: 'user.groups' }] },
				{ '>': [{ var: 'booking.durationMinutes' }, 240] },
			],
		};
		expect(parseCondition(when)).toEqual([
			{ kind: 'group', mode: 'is', groups: ['guest'] },
			{ kind: 'numeric', field: 'booking.durationMinutes', operator: '>', value: '240' },
		]);
	});

	it('ignores unrecognised JSONLogic rather than guessing', () => {
		expect(parseCondition({ or: [{ '==': [1, 1] }] })).toEqual([]);
	});
});

describe('clauseTypeIdFor', () => {
	it('maps a numeric clause to "duration" or "start_hour" by its field', () => {
		expect(
			clauseTypeIdFor({
				kind: 'numeric',
				field: 'booking.durationMinutes',
				operator: '>',
				value: '',
			}),
		).toBe('duration');
		expect(
			clauseTypeIdFor({ kind: 'numeric', field: 'booking.startHour', operator: '<', value: '' }),
		).toBe('start_hour');
	});

	it('maps group, starts and active_bookings clauses to their own kind', () => {
		expect(clauseTypeIdFor({ kind: 'group', mode: 'is', groups: [] })).toBe('group');
		expect(clauseTypeIdFor({ kind: 'starts', mode: 'within', amount: '', unit: 'minutes' })).toBe(
			'starts',
		);
		expect(clauseTypeIdFor({ kind: 'active_bookings', maxCount: '', windowDays: '' })).toBe(
			'active_bookings',
		);
	});
});

describe('defaultClauseFor', () => {
	it('returns a blank clause matching the shape of its type', () => {
		expect(defaultClauseFor('group')).toEqual({ kind: 'group', mode: 'is', groups: [] });
		expect(defaultClauseFor('duration')).toEqual({
			kind: 'numeric',
			field: 'booking.durationMinutes',
			operator: '>',
			value: '',
		});
		expect(defaultClauseFor('start_hour')).toEqual({
			kind: 'numeric',
			field: 'booking.startHour',
			operator: '<',
			value: '',
		});
		expect(defaultClauseFor('starts')).toEqual({
			kind: 'starts',
			mode: 'within',
			amount: '',
			unit: 'minutes',
		});
		expect(defaultClauseFor('active_bookings')).toEqual({
			kind: 'active_bookings',
			maxCount: '',
			windowDays: '',
		});
	});

	it('falls back to a blank group clause for an unrecognised type id', () => {
		expect(defaultClauseFor('bogus' as ClauseTypeId)).toEqual({
			kind: 'group',
			mode: 'is',
			groups: [],
		});
	});
});
