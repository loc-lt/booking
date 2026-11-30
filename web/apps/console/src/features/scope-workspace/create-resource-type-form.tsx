import {
	ApiError,
	getListResourceTypesQueryKey,
	schemas,
	useCreateResourceType,
	useListResourceTypes,
} from '@booking-core/api-client';
import { trackEvent } from '@booking-core/app-kit';
import {
	FieldDefinitionsEditor,
	fieldOptionsAreValid,
	nameToKey,
} from '@booking-core/custom-fields';
import { Button, ClearableInput, Icon, Label } from '@booking-core/ui';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { CollapsibleSection } from '../../components/collapsible-section';
import {
	AvailabilityConfigFields,
	DEFAULT_AVAILABILITY_CONFIG,
} from './availability-config-fields';
import { availabilitySummary, fieldsSummary, flowSummary } from './config-summaries';
import { DEFAULT_FLOW_CONFIG, FlowConfigFields } from './flow-config-fields';

const nameSchema = z
	.string()
	.trim()
	.min(1, 'Name is required')
	.max(200)
	.refine((name) => nameToKey(name).length > 0, 'Include at least one Latin letter in the name');

const formSchema = schemas.createResourceTypeBody
	.omit({ key: true })
	.extend({
		label: nameSchema,
		fields: z
			.array(
				schemas.createResourceTypeBody.shape.fields.removeDefault().element.extend({
					label: nameSchema,
					key: z.string().regex(/^[a-z][a-z_]{0,62}$/, 'Choose a name containing Latin letters'),
				}),
			)
			.default([]),
	})
	.superRefine((values, context) => {
		const keys = new Set<string>();
		values.fields.forEach((field, index) => {
			if (!fieldOptionsAreValid(field))
				context.addIssue({
					code: z.ZodIssueCode.custom,
					path: ['fields', index, 'label'],
					message: 'Give each option a name with letters and a distinct generated value.',
				});
			if (keys.has(field.key)) {
				context.addIssue({
					code: z.ZodIssueCode.custom,
					path: ['fields', index, 'label'],
					message: 'This name produces the same key as another field. Try a different name.',
				});
			}
			keys.add(field.key);
		});
	})
	.transform((values) => ({ ...values, key: nameToKey(values.label) }));

type FormInput = z.input<typeof formSchema>;
type FormOutput = z.output<typeof formSchema>;

const defaultValues: FormInput = {
	label: '',
	fields: [],
	flowConfig: DEFAULT_FLOW_CONFIG,
	availabilityConfig: DEFAULT_AVAILABILITY_CONFIG,
};

export function CreateResourceTypeForm({
	onCreated,
}: {
	onCreated?: (resourceTypeId: string) => void;
}) {
	const queryClient = useQueryClient();
	const {
		control,
		register,
		handleSubmit,
		reset,
		setError,
		setValue,
		formState: { errors, isSubmitting },
	} = useForm<FormInput, unknown, FormOutput>({
		resolver: zodResolver(formSchema),
		defaultValues,
	});
	// `register()` reads the DOM directly rather than passing a `value` prop,
	// so the clear button's visibility needs its own reactive subscription.
	const label = useWatch({ control, name: 'label' });
	const fields = useWatch({ control, name: 'fields' }) ?? [];
	const availabilityConfig =
		useWatch({ control, name: 'availabilityConfig' }) ?? DEFAULT_AVAILABILITY_CONFIG;
	const flowConfig = useWatch({ control, name: 'flowConfig' }) ?? DEFAULT_FLOW_CONFIG;
	const createResourceType = useCreateResourceType();
	const resourceTypesQuery = useListResourceTypes();
	const resourceTypeOptions = (resourceTypesQuery.data?.data ?? []).map((type) => ({
		value: type.id,
		label: type.label,
	}));

	const onSubmit = handleSubmit((values) => {
		createResourceType.mutate(
			{ data: values },
			{
				onSuccess: (created) => {
					trackEvent('resource_type_created', { fieldCount: values.fields.length });
					reset(defaultValues);
					queryClient.invalidateQueries({ queryKey: getListResourceTypesQueryKey() });
					onCreated?.(created.id);
				},
				onError: (error) => {
					if (error instanceof ApiError && error.code === 'VALIDATION_FAILED') {
						const body = error.body as { errors?: { field: string; message: string }[] };
						for (const fieldError of body.errors ?? []) {
							const fieldMatch = /^fields\[(\d+)\]\.(key|label)$/.exec(fieldError.field);
							if (fieldMatch) {
								setError(`fields.${Number(fieldMatch[1])}.label`, {
									message:
										fieldMatch[2] === 'key'
											? 'This field name produces an unavailable key. Try a different name.'
											: fieldError.message,
								});
							}
							if (fieldError.field === 'key' || fieldError.field === 'label') {
								setError('label', {
									message:
										fieldError.field === 'key'
											? 'This name produces an unavailable key. Try a different name.'
											: fieldError.message,
								});
							}
						}
					}
				},
			},
		);
	});

	const topLevelError =
		createResourceType.error instanceof ApiError &&
		createResourceType.error.code !== 'VALIDATION_FAILED'
			? createResourceType.error.code
			: null;

	return (
		<form onSubmit={onSubmit} className='flex flex-col gap-4'>
			<div className='space-y-1'>
				<Label htmlFor='label'>Name</Label>
				<ClearableInput
					id='label'
					clearLabel='Clear'
					onClear={() => setValue('label', '', { shouldDirty: true, shouldValidate: true })}
					placeholder='Phone booth'
					value={label}
					{...register('label')}
				/>
				{errors.label && <p className='text-destructive text-sm'>{errors.label.message}</p>}
			</div>

			<CollapsibleSection summary={fieldsSummary(fields.length)} title='Custom fields'>
				<Controller
					control={control}
					name='fields'
					render={({ field }) => (
						<FieldDefinitionsEditor
							fixedScope='resource'
							errors={Object.fromEntries(
								(field.value ?? []).flatMap((_, index) => {
									const message =
										errors.fields?.[index]?.label?.message ?? errors.fields?.[index]?.key?.message;
									return message ? [[index, message]] : [];
								}),
							)}
							value={field.value ?? []}
							onChange={field.onChange}
							resourceTypeOptions={resourceTypeOptions}
						/>
					)}
				/>
			</CollapsibleSection>

			<CollapsibleSection summary={availabilitySummary(availabilityConfig)} title='Availability'>
				<Controller
					control={control}
					name='availabilityConfig'
					render={({ field }) => (
						<AvailabilityConfigFields
							idPrefix='create-resource-type'
							value={field.value ?? DEFAULT_AVAILABILITY_CONFIG}
							onChange={field.onChange}
						/>
					)}
				/>
			</CollapsibleSection>

			<CollapsibleSection summary={flowSummary(flowConfig)} title='Flow config'>
				<Controller
					control={control}
					name='flowConfig'
					render={({ field }) => (
						<FlowConfigFields
							idPrefix='create-resource-type'
							value={field.value ?? DEFAULT_FLOW_CONFIG}
							onChange={field.onChange}
						/>
					)}
				/>
			</CollapsibleSection>

			{topLevelError && (
				<p className='text-destructive text-sm'>
					Couldn't create the resource type ({topLevelError}). Try again.
				</p>
			)}

			<Button type='submit' disabled={isSubmitting || createResourceType.isPending}>
				<Icon isLoading={createResourceType.isPending} name='Plus' />
				{createResourceType.isPending ? 'Creating…' : 'Create resource type'}
			</Button>
		</form>
	);
}
