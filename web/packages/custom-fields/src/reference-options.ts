import type { FieldDefinition } from '@booking-core/api-client';
import type { ReferenceOption } from './custom-field-value-input';

/** Resolve all allowed target types without duplicating resource choices. */
export function referenceChoices(
	field: FieldDefinition,
	options?: Record<string, ReferenceOption[]>,
): ReferenceOption[] {
	const targets =
		field.type === 'multi_reference'
			? (field.validation?.targetResourceTypeIds ?? [])
			: field.validation?.targetResourceTypeId
				? [field.validation.targetResourceTypeId]
				: [];
	return [
		...new Map(
			targets.flatMap((typeId) => options?.[typeId] ?? []).map((option) => [option.value, option]),
		).values(),
	];
}
