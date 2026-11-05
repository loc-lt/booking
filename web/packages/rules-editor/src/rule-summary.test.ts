import { describe, expect, it } from 'vitest';
import { formatRuleCondition, formatRuleConsequence, formatRuleScope } from './rule-summary';

describe('formatRuleScope', () => {
	it('labels an empty scope as the whole tenant', () => {
		expect(formatRuleScope({})).toBe('Whole tenant');
	});

	it('uses the resource type label when scoped to one', () => {
		expect(
			formatRuleScope({ resourceTypeId: 'type-1' }, { resourceTypeLabel: 'Meeting room' }),
		).toBe('Resource type: Meeting room');
	});
});

describe('formatRuleCondition', () => {
	it('describes an absent condition as always applying', () => {
		expect(formatRuleCondition(null)).toBe('Always applies');
	});

	it("describes docs/examples/rule.json's condition in plain language", () => {
		expect(formatRuleCondition({ in: ['guest', { var: 'user.groups' }] })).toBe(
			'Member is in group: guest',
		);
	});

	it('describes an "is not" group condition', () => {
		expect(formatRuleCondition({ '!': { in: ['staff', { var: 'user.groups' }] } })).toBe(
			'Member is not in any of: staff',
		);
	});

	it('joins multiple clauses with "and"', () => {
		expect(
			formatRuleCondition({
				and: [
					{ in: ['guest', { var: 'user.groups' }] },
					{ '>': [{ var: 'booking.durationMinutes' }, 120] },
				],
			}),
		).toBe('Member is in group: guest and Booking duration (minutes) is more than 120');
	});
});

describe('formatRuleConsequence', () => {
	it('describes "deny"', () => {
		expect(formatRuleConsequence('deny')).toBe('Deny the booking');
	});

	it('describes "require_approval"', () => {
		expect(formatRuleConsequence('require_approval')).toBe('Require approval');
	});
});
