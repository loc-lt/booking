import type { FieldDefinition } from '@booking-core/api-client';
import { describe, expect, it } from 'vitest';
import { fieldScope, isBookingScoped, isResourceScoped } from './field-scopes';

function field(overrides: Partial<FieldDefinition> = {}): FieldDefinition {
	return { key: 'k', label: 'K', type: 'text', ...overrides };
}

describe('fieldScope', () => {
	it('defaults to "resource" when scope is unset', () => {
		expect(fieldScope(field({ scope: undefined }))).toBe('resource');
	});

	it('returns the explicit scope when set', () => {
		expect(fieldScope(field({ scope: 'booking' }))).toBe('booking');
	});
});

describe('isResourceScoped / isBookingScoped', () => {
	it('reflect the effective (defaulted) scope', () => {
		expect(isResourceScoped(field({ scope: undefined }))).toBe(true);
		expect(isBookingScoped(field({ scope: undefined }))).toBe(false);

		expect(isResourceScoped(field({ scope: 'booking' }))).toBe(false);
		expect(isBookingScoped(field({ scope: 'booking' }))).toBe(true);
	});
});
