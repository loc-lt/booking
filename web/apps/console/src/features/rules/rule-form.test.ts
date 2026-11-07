import type { Rule } from '@booking-core/api-client';
import type { ParsedRuleDraft } from '@booking-core/rules-editor';
import { describe, expect, it } from 'vitest';
import { defaultValuesFor } from './rule-form';

function makeRule(overrides: Partial<Rule> = {}): Rule {
	return {
		id: 'rule-1',
		label: 'Existing rule',
		scope: { siteId: 'site-1' },
		consequence: 'deny',
		priority: 5,
		enabled: false,
		version: 1,
		createdAt: '2026-01-01T00:00:00Z',
		updatedAt: '2026-01-01T00:00:00Z',
		...overrides,
	};
}

function makeDraft(overrides: Partial<ParsedRuleDraft> = {}): ParsedRuleDraft {
	return {
		label: 'Guests book at most 2 hours',
		consequence: 'require_approval',
		conditionClauses: [],
		matchedPhrases: ['guests'],
		...overrides,
	};
}

describe('defaultValuesFor', () => {
	it('is blank for a brand-new rule with no draft', () => {
		expect(defaultValuesFor()).toEqual({
			label: '',
			scope: {},
			consequence: 'deny',
			priority: 0,
			enabled: true,
		});
	});

	it("prefers the AI draft's label and consequence when creating from one", () => {
		const values = defaultValuesFor(undefined, makeDraft());
		expect(values.label).toBe('Guests book at most 2 hours');
		expect(values.consequence).toBe('require_approval');
	});

	it("falls back to the existing rule's label and consequence when editing with no draft", () => {
		const values = defaultValuesFor(makeRule());
		expect(values.label).toBe('Existing rule');
		expect(values.consequence).toBe('deny');
	});

	it('always takes scope, priority and enabled from the existing rule, never the draft', () => {
		const values = defaultValuesFor(makeRule({ scope: { resourceTypeId: 'type-1' } }), makeDraft());
		expect(values.scope).toEqual({ resourceTypeId: 'type-1' });
		expect(values.priority).toBe(5);
		expect(values.enabled).toBe(false);
	});
});
