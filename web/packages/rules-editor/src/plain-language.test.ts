import { describe, expect, it } from 'vitest';
import { parsePlainLanguageRule } from './plain-language';

describe('parsePlainLanguageRule', () => {
	it('returns null for empty input', () => {
		expect(parsePlainLanguageRule('')).toBeNull();
		expect(parsePlainLanguageRule('   ')).toBeNull();
	});

	it('returns null for unrecognisable text, rather than guessing', () => {
		expect(parsePlainLanguageRule('The sky is blue today')).toBeNull();
	});

	it('parses the demo script\'s "guests max 2 hours" into a deny rule with a group and duration condition', () => {
		const draft = parsePlainLanguageRule('Guests book at most 2 hours');
		expect(draft).toMatchObject({
			consequence: 'deny',
			conditionClauses: [
				{ kind: 'group', mode: 'is', groups: ['guest'] },
				{ kind: 'numeric', field: 'booking.durationMinutes', operator: '>', value: '120' },
			],
		});
	});

	it('parses the demo script\'s "over 4 hours needs approval" into a require_approval rule with a duration condition', () => {
		const draft = parsePlainLanguageRule('Bookings over 4 hours need approval');
		expect(draft).toMatchObject({
			consequence: 'require_approval',
			conditionClauses: [
				{ kind: 'numeric', field: 'booking.durationMinutes', operator: '>', value: '240' },
			],
		});
	});

	it('parses a plain deny with no condition', () => {
		const draft = parsePlainLanguageRule('Phone booths closed for maintenance');
		expect(draft).toMatchObject({
			consequence: 'deny',
			conditionClauses: [],
		});
	});

	it('parses a deny scoped to a group', () => {
		const draft = parsePlainLanguageRule('Guests are not allowed to book');
		expect(draft).toMatchObject({
			consequence: 'deny',
			conditionClauses: [{ kind: 'group', mode: 'is', groups: ['guest'] }],
		});
	});

	it('parses "only staff can book" as denying everyone not in that group', () => {
		const draft = parsePlainLanguageRule('Only staff can book meeting rooms');
		expect(draft).toMatchObject({
			consequence: 'deny',
			conditionClauses: [{ kind: 'group', mode: 'is_not', groups: ['staff'] }],
		});
	});

	it('parses a require_approval with no duration or group condition', () => {
		const draft = parsePlainLanguageRule('Meeting rooms need approval');
		expect(draft).toMatchObject({
			consequence: 'require_approval',
			conditionClauses: [],
		});
	});

	it('sums an hour part and a minute part in one duration', () => {
		const draft = parsePlainLanguageRule('Members book at most 1 hour 30 minutes');
		expect(draft?.conditionClauses).toContainEqual({
			kind: 'numeric',
			field: 'booking.durationMinutes',
			operator: '>',
			value: '90',
		});
	});

	it('uses the original text as the rule label', () => {
		const draft = parsePlainLanguageRule('  Guests book at most 2 hours  ');
		expect(draft?.label).toBe('Guests book at most 2 hours');
	});

	it('records which phrases it matched, for the admin to see before publishing', () => {
		const draft = parsePlainLanguageRule('Guests book at most 2 hours');
		expect(draft?.matchedPhrases.length).toBeGreaterThan(0);
	});
});
