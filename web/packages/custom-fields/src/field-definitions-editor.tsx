import type { FieldDefinition, FieldOption, FieldScope, FieldType } from '@booking-core/api-client';
import {
	Button,
	Checkbox,
	ClearableInput,
	Icon,
	Label,
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from '@booking-core/ui';
import { useState } from 'react';
import { fieldOptionError, renameFieldOption } from './field-options';
import { DEFAULT_FIELD_SCOPE, FIELD_SCOPE_OPTIONS, fieldScope } from './field-scopes';
import {
	FIELD_TYPE_LABELS,
	FIELD_TYPE_OPTIONS,
	fieldAfterTypeChange,
	fieldTypeNeedsOptions,
} from './field-types';
import { FieldValidationFields } from './field-validation-fields';
import { nameToKey } from './name-to-key';

export interface ResourceTypeOption {
	value: string;
	label: string;
}

export interface FieldDefinitionsEditorProps {
	value: FieldDefinition[];
	/** Saved definitions whose identity and storage shape must stay stable. */
	persistedKeys?: readonly string[];
	/** Saved options retain their values when renamed, including after saving a draft. */
	persistedFields?: readonly FieldDefinition[];
	fixedScope?: FieldScope;
	reorderable?: boolean;
	/** Compact summaries with one expanded question and optional validation settings. */
	collapsible?: boolean;
	onChange: (next: FieldDefinition[]) => void;
	/** Per-field error message, keyed by the field's position in `value`. */
	errors?: Record<number, string>;
	/** Resource types a `reference` field can target. */
	resourceTypeOptions?: ResourceTypeOption[];
}

function emptyField(): FieldDefinition {
	return { key: '', label: '', type: 'text', scope: DEFAULT_FIELD_SCOPE, required: false };
}

/**
 * Lets an admin author new custom fields with keys generated from their names.
 * Saved field keys never change when their names do.
 * Controlled, framework-agnostic — the console wires it into its form.
 */
export function FieldDefinitionsEditor({
	value,
	onChange,
	errors,
	resourceTypeOptions = [],
	persistedKeys = [],
	persistedFields,
	fixedScope,
	reorderable = false,
	collapsible = false,
}: FieldDefinitionsEditorProps) {
	const [expanded, setExpanded] = useState(0);
	const [initialPersistedFields] = useState(() =>
		value.filter((field) => persistedKeys.includes(field.key)),
	);
	const savedFields = persistedFields ?? initialPersistedFields;
	const typeOptions =
		fixedScope === 'booking'
			? FIELD_TYPE_OPTIONS.filter((option) => !['file', 'multi_file'].includes(option.value))
			: FIELD_TYPE_OPTIONS;
	function updateField(index: number, patch: Partial<FieldDefinition>) {
		onChange(value.map((field, i) => (i === index ? { ...field, ...patch } : field)));
	}

	function removeField(index: number) {
		onChange(value.filter((_, i) => i !== index));
		setExpanded(Math.max(0, index - 1));
	}

	function changeFieldType(index: number, type: FieldType) {
		onChange(value.map((field, i) => (i === index ? fieldAfterTypeChange(field, type) : field)));
	}

	function addField() {
		setExpanded(value.length);
		onChange([...value, { ...emptyField(), scope: fixedScope ?? DEFAULT_FIELD_SCOPE }]);
	}

	return (
		<div className='flex flex-col gap-3'>
			{value.length === 0 && (
				<p className='text-muted-foreground text-sm'>
					{fixedScope === 'booking'
						? 'Start with a question. You can add more and change their order anytime.'
						: 'No custom fields yet.'}
				</p>
			)}
			{value.map((field, index) => (
				<div
					// biome-ignore lint/suspicious/noArrayIndexKey: fields have no stable id while being edited
					key={index}
					className='space-y-3 rounded-lg border p-3'
				>
					{collapsible && (
						<button
							type='button'
							className='flex w-full items-center gap-3 text-left'
							aria-label={`Question ${index + 1}: ${field.label || 'Untitled question'}, ${FIELD_TYPE_LABELS[field.type]}, ${field.required ? 'required' : 'optional'}`}
							aria-expanded={expanded === index}
							onClick={() => setExpanded(expanded === index ? -1 : index)}
						>
							<span className='bg-muted text-muted-foreground flex size-7 shrink-0 items-center justify-center rounded-md text-xs font-medium'>
								{index + 1}
							</span>
							<span className='min-w-0 flex-1'>
								<span className='block truncate font-medium'>
									{field.label || 'Untitled question'}
								</span>
								<span className='text-muted-foreground text-xs'>
									{FIELD_TYPE_LABELS[field.type]} · {field.required ? 'Required' : 'Optional'}
									{errors?.[index] ? ' · Needs attention' : ''}
								</span>
							</span>
							<Icon name={expanded === index ? 'ChevronUp' : 'ChevronDown'} />
						</button>
					)}
					{(!collapsible || expanded === index) && (
						<>
							<div className='flex items-start justify-between gap-3'>
								<div className='min-w-0 flex-1'>
									<div className='min-w-0 space-y-1'>
										<Label htmlFor={`field-${index}-label`}>Name</Label>
										<ClearableInput
											id={`field-${index}-label`}
											aria-invalid={errors?.[index] ? true : undefined}
											clearLabel='Clear'
											onChange={(e) =>
												updateField(index, {
													label: e.target.value,
													key: persistedKeys.includes(field.key)
														? field.key
														: nameToKey(e.target.value),
												})
											}
											onClear={() =>
												updateField(index, {
													label: '',
													key: persistedKeys.includes(field.key) ? field.key : '',
												})
											}
											placeholder={
												fixedScope === 'booking' ? 'e.g. How many people are attending?' : 'Floor'
											}
											value={field.label}
										/>
									</div>
								</div>
								<Button
									className='mt-5'
									type='button'
									variant='ghost'
									onClick={() => removeField(index)}
								>
									<Icon name='Trash' />
									{persistedKeys.includes(field.key) ? 'Archive' : 'Remove'}
								</Button>
							</div>

							{reorderable && (
								<div className='flex gap-2'>
									<Button
										type='button'
										size='sm'
										variant='outline'
										disabled={index === 0}
										onClick={() => {
											const next = [...value];
											const previous = next[index - 1];
											if (!previous) return;
											[next[index - 1], next[index]] = [field, previous];
											onChange(next);
											setExpanded(index - 1);
										}}
									>
										<Icon name='ArrowUp' />
										Move up
									</Button>
									<Button
										type='button'
										size='sm'
										variant='outline'
										disabled={index === value.length - 1}
										onClick={() => {
											const next = [...value];
											const following = next[index + 1];
											if (!following) return;
											[next[index], next[index + 1]] = [following, field];
											onChange(next);
											setExpanded(index + 1);
										}}
									>
										<Icon name='ArrowDown' />
										Move down
									</Button>
								</div>
							)}
							<div className='grid grid-cols-2 gap-3'>
								<div className='min-w-0 space-y-1'>
									<Label htmlFor={`field-${index}-type`}>Type</Label>
									<Select
										disabled={persistedKeys.includes(field.key)}
										items={typeOptions}
										value={field.type}
										onValueChange={(next) => changeFieldType(index, next as FieldType)}
									>
										<SelectTrigger className='w-full' id={`field-${index}-type`}>
											<SelectValue />
										</SelectTrigger>
										<SelectContent>
											{typeOptions.map((option) => (
												<SelectItem key={option.value} value={option.value}>
													{option.label}
												</SelectItem>
											))}
										</SelectContent>
									</Select>
								</div>
								{!fixedScope && (
									<div className='min-w-0 space-y-1'>
										<Label htmlFor={`field-${index}-scope`}>Collected from</Label>
										<Select
											disabled={persistedKeys.includes(field.key)}
											items={FIELD_SCOPE_OPTIONS}
											value={fieldScope(field)}
											onValueChange={(next) => updateField(index, { scope: next as FieldScope })}
										>
											<SelectTrigger className='w-full' id={`field-${index}-scope`}>
												<SelectValue />
											</SelectTrigger>
											<SelectContent>
												{FIELD_SCOPE_OPTIONS.map((option) => (
													<SelectItem key={option.value} value={option.value}>
														{option.label}
													</SelectItem>
												))}
											</SelectContent>
										</Select>
									</div>
								)}
							</div>

							<div className='flex items-center gap-2 text-sm'>
								<Checkbox
									id={`field-${index}-required`}
									checked={field.required ?? false}
									onCheckedChange={(checked) => updateField(index, { required: checked })}
								/>
								<Label htmlFor={`field-${index}-required`}>Required</Label>
							</div>

							{fieldTypeNeedsOptions(field.type) && (
								<FieldOptionsEditor
									idPrefix={`field-${index}`}
									savedValues={
										savedFields
											.find((saved) => saved.key === field.key)
											?.options?.map((option) => option.value) ?? []
									}
									options={field.options ?? []}
									onChange={(options) => updateField(index, { options })}
								/>
							)}

							{field.type === 'multi_reference' && (
								<div className='flex flex-col gap-1'>
									<Label htmlFor={`field-${index}-targets`}>Allowed resource types</Label>
									<Select
										multiple
										items={resourceTypeOptions}
										disabled={persistedKeys.includes(field.key)}
										value={field.validation?.targetResourceTypeIds ?? []}
										onValueChange={(next) =>
											updateField(index, {
												validation: { ...field.validation, targetResourceTypeIds: next ?? [] },
											})
										}
									>
										<SelectTrigger id={`field-${index}-targets`} className='w-full'>
											<SelectValue placeholder='Choose one or more resource types' />
										</SelectTrigger>
										<SelectContent>
											{resourceTypeOptions.map((option) => (
												<SelectItem key={option.value} value={option.value}>
													{option.label}
												</SelectItem>
											))}
										</SelectContent>
									</Select>
									<p className='text-muted-foreground text-xs'>
										Select actual resources of these types. These links do not reserve equipment.
									</p>
									{resourceTypeOptions.length === 0 && (
										<p className='text-muted-foreground text-sm'>
											Create the resource types you want to reference first.
										</p>
									)}
								</div>
							)}

							{field.type === 'reference' && (
								<ReferenceTargetEditor
									disabled={persistedKeys.includes(field.key)}
									idPrefix={`field-${index}-target`}
									resourceTypeOptions={resourceTypeOptions}
									value={field.validation?.targetResourceTypeId}
									onChange={(targetResourceTypeId) =>
										updateField(index, {
											validation: { ...field.validation, targetResourceTypeId },
										})
									}
								/>
							)}

							<div className='flex flex-col gap-1'>
								<Label htmlFor={`field-${index}-help`}>Help text</Label>
								<ClearableInput
									id={`field-${index}-help`}
									value={field.help ?? ''}
									onChange={(event) => updateField(index, { help: event.target.value })}
									onClear={() => updateField(index, { help: '' })}
									clearLabel='Clear help text'
								/>
							</div>
							{collapsible ? (
								<details className='rounded-md border p-3'>
									<summary className='cursor-pointer text-sm font-medium'>
										Validation rules{' '}
										<span className='text-muted-foreground font-normal'>(optional)</span>
									</summary>
									<div className='pt-3'>
										{' '}
										<FieldValidationFields
											idPrefix={`field-${index}-validation`}
											type={field.type}
											value={field.validation}
											onChange={(validation) => updateField(index, { validation })}
										/>
									</div>
								</details>
							) : (
								<FieldValidationFields
									idPrefix={`field-${index}-validation`}
									type={field.type}
									value={field.validation}
									onChange={(validation) => updateField(index, { validation })}
								/>
							)}

							{errors?.[index] && <p className='text-destructive text-sm'>{errors[index]}</p>}
						</>
					)}
				</div>
			))}

			<Button type='button' variant='outline' disabled={value.length >= 100} onClick={addField}>
				<Icon name='Plus' />
				{fixedScope === 'booking' ? 'Add question' : 'Add custom field'}
			</Button>
		</div>
	);
}

function ReferenceTargetEditor({
	disabled = false,
	idPrefix,
	resourceTypeOptions,
	value,
	onChange,
}: {
	disabled?: boolean;
	idPrefix: string;
	resourceTypeOptions: ResourceTypeOption[];
	value: string | undefined;
	onChange: (next: string | undefined) => void;
}) {
	if (resourceTypeOptions.length === 0) {
		return (
			<p className='text-muted-foreground text-sm'>
				Create another resource type first — a reference field needs one to point at.
			</p>
		);
	}

	return (
		<div className='min-w-0 space-y-1'>
			<Label htmlFor={idPrefix}>References</Label>
			<Select
				disabled={disabled}
				items={resourceTypeOptions}
				value={value ?? ''}
				onValueChange={(next) => onChange(next ?? undefined)}
			>
				<SelectTrigger className='w-full' id={idPrefix}>
					<SelectValue placeholder='Choose a resource type…' />
				</SelectTrigger>
				<SelectContent>
					{resourceTypeOptions.map((option) => (
						<SelectItem key={option.value} value={option.value}>
							{option.label}
						</SelectItem>
					))}
				</SelectContent>
			</Select>
		</div>
	);
}

function FieldOptionsEditor({
	idPrefix,
	savedValues,
	options,
	onChange,
}: {
	idPrefix: string;
	options: FieldOption[];
	savedValues: readonly string[];
	onChange: (next: FieldOption[]) => void;
}) {
	function renameOption(index: number, label: string) {
		onChange(renameFieldOption(options, index, label, savedValues));
	}

	function removeOption(index: number) {
		onChange(options.filter((_, i) => i !== index));
	}

	function addOption() {
		onChange([...options, { value: '', label: '' }]);
	}

	return (
		<div className='space-y-2 rounded-lg border p-3'>
			<p className='text-sm font-medium'>Options</p>
			{options.map((option, index) => (
				<div
					// biome-ignore lint/suspicious/noArrayIndexKey: options have no stable id while being edited
					key={index}
					className='grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2'
				>
					<div className='min-w-0 space-y-1'>
						<ClearableInput
							clearLabel='Clear'
							onChange={(e) => renameOption(index, e.target.value)}
							onClear={() => renameOption(index, '')}
							aria-label={`Option ${index + 1}`}
							placeholder='Option name'
							aria-invalid={!!fieldOptionError(option, index, options)}
							aria-describedby={
								fieldOptionError(option, index, options)
									? `option-error-${idPrefix}-${index}`
									: undefined
							}
							value={option.label}
						/>
						{fieldOptionError(option, index, options) && (
							<p id={`option-error-${idPrefix}-${index}`} className='text-destructive text-xs'>
								{fieldOptionError(option, index, options)}
							</p>
						)}
					</div>
					<Button type='button' variant='ghost' size='sm' onClick={() => removeOption(index)}>
						<Icon name='Trash' />
						Remove
					</Button>
				</div>
			))}
			<Button type='button' variant='outline' size='sm' onClick={addOption}>
				<Icon name='Plus' />
				Add option
			</Button>
		</div>
	);
}
