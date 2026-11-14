import { ApiError, type ResourceType, useCreateResource } from '@booking-core/api-client';
import { trackEvent } from '@booking-core/app-kit';
import { CustomFieldValuesEditor, isResourceScoped } from '@booking-core/custom-fields';
import { Button, ClearableInput, Icon, Label } from '@booking-core/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { referenceOptionsFrom, type ScopeIndex } from './scope-model';
import { SCOPE_WORKSPACE_KEYS } from './use-scope-workspace-data';

export function CreateResourceForm({
	resourceType,
	index,
	onCreated,
}: {
	resourceType: ResourceType;
	index: ScopeIndex;
	onCreated: () => void;
}) {
	const queryClient = useQueryClient();
	const [label, setLabel] = useState('');
	const [values, setValues] = useState<Record<string, unknown>>({});
	const createResource = useCreateResource();

	function handleCreate() {
		createResource.mutate(
			{
				data: {
					resourceTypeId: resourceType.id,
					siteId: index.site.id,
					label,
					customFieldValues: values,
				},
			},
			{
				onSuccess: () => {
					trackEvent('resource_created', { resourceTypeId: resourceType.id });
					queryClient.invalidateQueries({ queryKey: SCOPE_WORKSPACE_KEYS.resources });
					onCreated();
				},
			},
		);
	}

	return (
		<div className='flex flex-col gap-3'>
			<div className='space-y-1'>
				<Label htmlFor={`resource-label-${resourceType.id}`}>Label</Label>
				<ClearableInput
					id={`resource-label-${resourceType.id}`}
					clearLabel='Clear'
					onChange={(e) => setLabel(e.target.value)}
					onClear={() => setLabel('')}
					placeholder='Phone Booth 4'
					value={label}
				/>
			</div>

			<CustomFieldValuesEditor
				fields={resourceType.fields.filter(isResourceScoped)}
				onChange={setValues}
				referenceOptions={referenceOptionsFrom(index)}
				values={values}
			/>

			{createResource.error && (
				<p className='text-destructive text-sm'>
					Couldn't create the resource (
					{createResource.error instanceof ApiError ? createResource.error.code : 'UNKNOWN_ERROR'}
					).
				</p>
			)}

			<Button
				disabled={!label.trim() || createResource.isPending}
				onClick={handleCreate}
				type='button'
			>
				<Icon isLoading={createResource.isPending} name='Plus' />
				{createResource.isPending ? 'Creating…' : 'Create resource'}
			</Button>
		</div>
	);
}
