import { describe, expect, it } from 'vitest';
import { kindOf } from './rule-scope-fields';

describe('kindOf', () => {
	it('is "tenant" for an empty scope', () => {
		expect(kindOf({})).toBe('tenant');
	});

	it('is "site" when only siteId is set', () => {
		expect(kindOf({ siteId: 'site-1' })).toBe('site');
	});

	it('is "resourceType" when resourceTypeId is set, taking precedence over siteId', () => {
		expect(kindOf({ siteId: 'site-1', resourceTypeId: 'type-1' })).toBe('resourceType');
	});

	it('is "resource" when resourceId is set, taking precedence over everything else', () => {
		expect(kindOf({ siteId: 'site-1', resourceTypeId: 'type-1', resourceId: 'resource-1' })).toBe(
			'resource',
		);
	});
});
