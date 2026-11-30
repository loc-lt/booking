import type { FieldDefinition, FieldType } from '@booking-core/api-client';

export interface FieldTypeOption {
	value: FieldType;
	label: string;
}

/** Human labels for FieldType, see docs/domain/configuration.md's field types table. */
export const FIELD_TYPE_OPTIONS: FieldTypeOption[] = [
	{ value: 'text', label: 'Text' },
	{ value: 'long_text', label: 'Long text' },
	{ value: 'integer', label: 'Integer' },
	{ value: 'number', label: 'Number' },
	{ value: 'boolean', label: 'Yes / no' },
	{ value: 'date', label: 'Date' },
	{ value: 'datetime', label: 'Date & time' },
	{ value: 'select', label: 'Select' },
	{ value: 'multi_select', label: 'Multi-select' },
	{ value: 'email', label: 'Email' },
	{ value: 'url', label: 'URL' },
	{ value: 'phone', label: 'Phone' },
	{ value: 'reference', label: 'Reference' },
	{ value: 'multi_reference', label: 'Multiple resource references' },
	{ value: 'file', label: 'File' },
	{ value: 'multi_file', label: 'Multiple files' },
];

export const FIELD_TYPE_LABELS: Record<FieldType, string> = Object.fromEntries(
	FIELD_TYPE_OPTIONS.map((option) => [option.value, option.label]),
) as Record<FieldType, string>;

/** select and multi_select need an option list; see FieldDefinition.options in the contract. */
export function fieldTypeNeedsOptions(type: FieldType): boolean {
	return type === 'select' || type === 'multi_select';
}

export type FieldValidationKind =
	| 'text'
	| 'numeric'
	| 'array'
	| 'reference'
	| 'multi_reference'
	| 'file'
	| 'none';

const TEXT_TYPES: FieldType[] = ['text', 'long_text', 'email', 'url', 'phone'];
const NUMERIC_TYPES: FieldType[] = ['integer', 'number'];
const FILE_TYPES: FieldType[] = ['file', 'multi_file'];

/** Which validation inputs a field type takes, per docs/domain/configuration.md's field types table. */
export function fieldTypeValidationKind(type: FieldType): FieldValidationKind {
	if (TEXT_TYPES.includes(type)) return 'text';
	if (NUMERIC_TYPES.includes(type)) return 'numeric';
	if (type === 'multi_select') return 'array';
	if (type === 'reference') return 'reference';
	if (type === 'multi_reference') return 'multi_reference';
	if (FILE_TYPES.includes(type)) return 'file';
	return 'none';
}

/**
 * A field's definition after switching it to a new type: clears `options`
 * and `validation` that no longer apply, so a stale pattern or option list
 * doesn't ride along silently (see FieldDefinitionsEditor.changeFieldType).
 */
export function fieldAfterTypeChange(field: FieldDefinition, type: FieldType): FieldDefinition {
	const kindChanged = fieldTypeValidationKind(field.type) !== fieldTypeValidationKind(type);
	return {
		...field,
		type,
		options: fieldTypeNeedsOptions(type) ? field.options : undefined,
		validation: kindChanged ? undefined : field.validation,
	};
}
