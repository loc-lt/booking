import {
	ApiError,
	getListResourceTypesQueryKey,
	schemas,
	useCreateResourceType,
	useListResourceTypes,
} from '@booking-core/api-client';
import { trackEvent } from '@booking-core/app-kit';
import { FieldDefinitionsEditor } from '@booking-core/custom-fields';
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

const formSchema = schemas.createResourceTypeBody.extend({
	key: z
		.string()
		.min(1, 'Key is required')
		.regex(
			/^[a-z][a-z0-9_]*$/,
			'Use lowercase letters, numbers and underscores, starting with a letter',
		),
	label: z.string().min(1, 'Label is required'),
});

type FormInput = z.input<typeof formSchema>;
type FormOutput = z.output<typeof formSchema>;

const defaultValues: FormInput = {
	key: '',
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
	const key = useWatch({ control, name: 'key' });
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
							if (fieldError.field === 'key' || fieldError.field === 'label') {
								setError(fieldError.field, { message: fieldError.message });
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
			<div className='grid grid-cols-2 gap-4'>
				<div className='space-y-1'>
					<Label htmlFor='label'>Label</Label>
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
				<div className='space-y-1'>
					<Label htmlFor='key'>Key</Label>
					<ClearableInput
						id='key'
						clearLabel='Clear'
						onClear={() => setValue('key', '', { shouldDirty: true, shouldValidate: true })}
						placeholder='phone_booth'
						value={key}
						{...register('key')}
					/>
					{errors.key && <p className='text-destructive text-sm'>{errors.key.message}</p>}
				</div>
			</div>

			<CollapsibleSection summary={fieldsSummary(fields.length)} title='Custom fields'>
				<Controller
					control={control}
					name='fields'
					render={({ field }) => (
						<FieldDefinitionsEditor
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
