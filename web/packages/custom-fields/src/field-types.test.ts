import type { FieldDefinition, FieldType } from '@booking-core/api-client';
import { describe, expect, it } from 'vitest';
import {
	fieldAfterTypeChange,
	fieldTypeNeedsOptions,
	fieldTypeValidationKind,
} from './field-types';

describe('fieldTypeNeedsOptions', () => {
	it('is true only for select and multi_select', () => {
		expect(fieldTypeNeedsOptions('select')).toBe(true);
		expect(fieldTypeNeedsOptions('multi_select')).toBe(true);
	});

	it('is false for every other field type', () => {
		const others: FieldType[] = [
			'text',
			'long_text',
			'integer',
			'number',
			'boolean',
			'date',
			'datetime',
			'email',
			'url',
			'phone',
			'reference',
			'multi_reference',
			'file',
			'multi_file',
		];
		for (const type of others) {
			expect(fieldTypeNeedsOptions(type)).toBe(false);
		}
	});
});

describe('fieldTypeValidationKind', () => {
	it('is "text" for the string-ish types', () => {
		for (const type of ['text', 'long_text', 'email', 'url', 'phone'] as const) {
			expect(fieldTypeValidationKind(type)).toBe('text');
		}
	});

	it('is "numeric" for integer and number', () => {
		expect(fieldTypeValidationKind('integer')).toBe('numeric');
		expect(fieldTypeValidationKind('number')).toBe('numeric');
	});

	it('is "array" for multi_select', () => {
		expect(fieldTypeValidationKind('multi_select')).toBe('array');
	});

	it('is "none" for date and datetime — the contract has no date bounds yet', () => {
		expect(fieldTypeValidationKind('date')).toBe('none');
		expect(fieldTypeValidationKind('datetime')).toBe('none');
	});

	it('is "none" for boolean and select', () => {
		for (const type of ['boolean', 'select'] as const) {
			expect(fieldTypeValidationKind(type)).toBe('none');
		}
	});

	it('is "file" for file and multi_file — max size and allowed MIME types', () => {
		expect(fieldTypeValidationKind('file')).toBe('file');
		expect(fieldTypeValidationKind('multi_file')).toBe('file');
	});

	it('is "reference" for reference fields, so switching away clears the target type', () => {
		expect(fieldTypeValidationKind('reference')).toBe('reference');
	});
});

describe('fieldAfterTypeChange', () => {
	function field(overrides: Partial<FieldDefinition> = {}): FieldDefinition {
		return { key: 'k', label: 'K', type: 'select', scope: 'resource', ...overrides };
	}

	it('clears incompatible validation when switching to or from multiple references', () => {
		for (const type of ['reference', 'multi_select', 'multi_file'] as const) {
			const multiple = field({
				type: 'multi_reference',
				validation: { targetResourceTypeIds: ['tv'], maxItems: 2 },
			});
			expect(fieldAfterTypeChange(multiple, type).validation).toBeUndefined();
			expect(
				fieldAfterTypeChange(field({ type, validation: { maxItems: 2 } }), 'multi_reference')
					.validation,
			).toBeUndefined();
		}
	});

	it('clears options when the new type no longer needs them', () => {
		const result = fieldAfterTypeChange(field({ options: [{ value: 'a', label: 'A' }] }), 'text');
		expect(result.options).toBeUndefined();
	});

	it('keeps options when switching between option-needing types', () => {
		const result = fieldAfterTypeChange(
			field({ options: [{ value: 'a', label: 'A' }] }),
			'multi_select',
		);
		expect(result.options).toEqual([{ value: 'a', label: 'A' }]);
	});

	it('clears validation when the validation kind changes', () => {
		const result = fieldAfterTypeChange(
			field({ type: 'text', validation: { minLength: 2 } }),
			'integer',
		);
		expect(result.validation).toBeUndefined();
	});

	it('keeps validation when the validation kind is unchanged', () => {
		const result = fieldAfterTypeChange(
			field({ type: 'text', validation: { minLength: 2 } }),
			'email',
		);
		expect(result.validation).toEqual({ minLength: 2 });
	});
});
