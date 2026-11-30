import type { FieldDefinition, FieldOption } from '@booking-core/api-client';
import { fieldTypeNeedsOptions } from './field-types';
import { nameToKey } from './name-to-key';

/** Existing values are identities; only new choices derive a value from their name. */
export function renameFieldOption(
	options: FieldOption[],
	index: number,
	label: string,
	savedValues: readonly string[],
): FieldOption[] {
	return options.map((option, i) => {
		if (i !== index) return option;
		if (savedValues.includes(option.value)) return { ...option, label };
		const generated = nameToKey(label);
		// Keep invalid drafts empty so a collision cannot be mistaken for a saved choice.
		const taken =
			savedValues.includes(generated) ||
			options.some((other, j) => j !== index && other.value === generated);
		return { label, value: taken ? '' : generated };
	});
}

export function fieldOptionError(
	option: FieldOption,
	index: number,
	options: FieldOption[],
): string | undefined {
	if (!option.label.trim()) return 'Enter an option name.';
	if (!option.value)
		return nameToKey(option.label)
			? 'This name produces a value already used by another option. Choose a different name.'
			: 'Include at least one Latin letter in the option name.';
	if (options.some((other, i) => i !== index && other.value === option.value))
		return 'This name produces a value already used by another option. Choose a different name.';
	return undefined;
}

export function fieldOptionsAreValid(field: FieldDefinition): boolean {
	if (!fieldTypeNeedsOptions(field.type)) return true;
	const options = field.options ?? [];
	return (
		options.length > 0 &&
		options.every((option, index) => !fieldOptionError(option, index, options))
	);
}
