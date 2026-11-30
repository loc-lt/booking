import type { FieldDefinition } from '@booking-core/api-client';
import {
	Checkbox,
	ClearableInput,
	DatePicker,
	DateTimePicker,
	formatCalendarDate,
	IconButton,
	Input,
	Label,
	padNumber,
	parseCalendarDateTime,
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from '@booking-core/ui';
import { createMockFileId, mockFileName } from './mock-file-id';
import { referenceChoices } from './reference-options';

export interface ReferenceOption {
	value: string;
	label: string;
}

export interface CustomFieldValueInputProps {
	field: FieldDefinition;
	value: unknown;
	onChange: (value: unknown) => void;
	id: string;
	/** Candidate resources for `reference` fields, keyed by target resource type id. */
	referenceOptions?: Record<string, ReferenceOption[]>;
}

/** `datetime` fields store a full ISO string (docs/domain/configuration.md); `DateTimePicker` works in `"YYYY-MM-DD HH:MM:SS"`. */
export function isoToDateTimePickerValue(value: string): string {
	const date = new Date(value);

	if (Number.isNaN(date.getTime())) {
		return '';
	}

	const time = [date.getHours(), date.getMinutes(), date.getSeconds()].map(padNumber).join(':');
	return `${formatCalendarDate(date)} ${time}`;
}

export function dateTimePickerValueToIso(value: string): string | undefined {
	return parseCalendarDateTime(value)?.toISOString();
}

/**
 * Renders the right input for one custom field's value, given its
 * definition. This is a plain-input v1: it doesn't yet validate against the
 * field's compiled JSON Schema the way docs/frontend.md's Ajv step will —
 * see FieldDefinitionsEditor for where that validation belongs next.
 */
export function CustomFieldValueInput({
	field,
	value,
	onChange,
	id,
	referenceOptions,
}: CustomFieldValueInputProps) {
	switch (field.type) {
		case 'boolean':
			return (
				<Checkbox
					id={id}
					checked={Boolean(value)}
					onCheckedChange={(checked) => onChange(checked)}
				/>
			);

		case 'integer':
		case 'number':
			return (
				<Input
					id={id}
					type='number'
					value={typeof value === 'number' ? value : ''}
					onChange={(e) => onChange(e.target.value === '' ? undefined : Number(e.target.value))}
				/>
			);

		case 'date':
			return (
				<DatePicker
					id={id}
					clearLabel='Clear'
					onValueChange={(next) => onChange(next || undefined)}
					placeholder='Pick a date'
					submitLabel='Apply'
					value={typeof value === 'string' ? value : ''}
				/>
			);

		case 'datetime':
			return (
				<DateTimePicker
					id={id}
					clearLabel='Clear'
					onValueChange={(next) => onChange(next ? dateTimePickerValueToIso(next) : undefined)}
					placeholder='Pick a date and time'
					submitLabel='Apply'
					value={typeof value === 'string' ? isoToDateTimePickerValue(value) : ''}
				/>
			);

		case 'select':
			return (
				<Select
					items={field.options ?? []}
					value={typeof value === 'string' ? value : ''}
					onValueChange={(next) => onChange(next ?? undefined)}
				>
					<SelectTrigger id={id} className='w-full'>
						<SelectValue placeholder='Select…' />
					</SelectTrigger>
					<SelectContent>
						{(field.options ?? []).map((option) => (
							<SelectItem key={option.value} value={option.value}>
								{option.label}
							</SelectItem>
						))}
					</SelectContent>
				</Select>
			);

		case 'email':
		case 'url':
		case 'phone':
		case 'text':
		case 'long_text':
			return (
				<ClearableInput
					id={id}
					clearLabel='Clear'
					onChange={(e) => onChange(e.target.value || undefined)}
					onClear={() => onChange(undefined)}
					value={typeof value === 'string' ? value : ''}
				/>
			);

		case 'multi_reference': {
			const selected = Array.isArray(value) ? value.map(String) : [];
			const choices = referenceChoices(field, referenceOptions);
			const options = [
				...choices,
				...selected
					.filter((item) => !choices.some((option) => option.value === item))
					.map((item) => ({ value: item, label: `Unavailable resource (${item})` })),
			];
			const limit = Math.min(100, field.validation?.maxItems ?? 100);
			return (
				<Select
					multiple
					items={options}
					value={selected}
					onValueChange={(next) => onChange(next?.length ? next : undefined)}
				>
					<SelectTrigger id={id} className='w-full'>
						<SelectValue
							placeholder={options.length ? 'Select resources…' : 'No resources available'}
						/>
					</SelectTrigger>
					<SelectContent>
						{options.map((option) => (
							<SelectItem
								key={option.value}
								value={option.value}
								disabled={!selected.includes(option.value) && selected.length >= limit}
							>
								{option.label}
							</SelectItem>
						))}
					</SelectContent>
				</Select>
			);
		}

		case 'reference': {
			const targetId = field.validation?.targetResourceTypeId;
			const options = (targetId ? referenceOptions?.[targetId] : undefined) ?? [];
			return (
				<Select
					items={options}
					value={typeof value === 'string' ? value : ''}
					onValueChange={(next) => onChange(next ?? undefined)}
				>
					<SelectTrigger id={id} className='w-full'>
						<SelectValue placeholder={options.length ? 'Select…' : 'No resources available'} />
					</SelectTrigger>
					<SelectContent>
						{options.map((option) => (
							<SelectItem key={option.value} value={option.value}>
								{option.label}
							</SelectItem>
						))}
					</SelectContent>
				</Select>
			);
		}

		case 'multi_select': {
			const selected = Array.isArray(value) ? value.map(String) : [];
			function toggle(optionValue: string, checked: boolean) {
				const next = checked
					? [...selected, optionValue]
					: selected.filter((item) => item !== optionValue);
				onChange(next.length > 0 ? next : undefined);
			}
			return (
				<div className='flex flex-col gap-1.5'>
					{(field.options ?? []).map((option) => {
						const optionId = `${id}-${option.value}`;
						return (
							<div className='flex items-center gap-2 text-sm' key={option.value}>
								<Checkbox
									checked={selected.includes(option.value)}
									id={optionId}
									onCheckedChange={(checked) => toggle(option.value, Boolean(checked))}
								/>
								<Label htmlFor={optionId}>{option.label}</Label>
							</div>
						);
					})}
				</div>
			);
		}

		case 'file': {
			const fileName = typeof value === 'string' ? mockFileName(value) : undefined;
			return (
				<div className='flex items-center gap-2'>
					<input
						className='text-sm'
						id={id}
						onChange={(e) => {
							const picked = e.target.files?.[0];
							onChange(picked ? createMockFileId(picked.name) : undefined);
						}}
						type='file'
					/>
					{fileName && <span className='text-muted-foreground text-xs'>{fileName}</span>}
				</div>
			);
		}

		case 'multi_file': {
			const fileIds = Array.isArray(value) ? value.map(String) : [];
			function removeFile(fileId: string) {
				const next = fileIds.filter((id) => id !== fileId);
				onChange(next.length > 0 ? next : undefined);
			}
			return (
				<div className='flex flex-col gap-2'>
					<input
						className='text-sm'
						id={id}
						multiple
						onChange={(e) => {
							const picked = Array.from(e.target.files ?? []);
							if (picked.length === 0) return;
							onChange([...fileIds, ...picked.map((picked) => createMockFileId(picked.name))]);
							e.target.value = '';
						}}
						type='file'
					/>
					{fileIds.length > 0 && (
						<ul className='flex flex-col gap-1'>
							{fileIds.map((fileId) => (
								<li className='flex items-center gap-2 text-xs' key={fileId}>
									<span>{mockFileName(fileId)}</span>
									<IconButton
										icon='X'
										label='Remove file'
										onClick={() => removeFile(fileId)}
										variant='ghost'
									/>
								</li>
							))}
						</ul>
					)}
				</div>
			);
		}

		default:
			return field.type satisfies never;
	}
}
