import {
	ApiError,
	getGetResourceTypeQueryKey,
	type ResourceType,
	useUpdateResourceType,
} from '@booking-core/api-client';
import { trackEvent } from '@booking-core/app-kit';
import { FieldDefinitionsEditor, fieldOptionsAreValid } from '@booking-core/custom-fields';
import { Button, Icon, Input, Label } from '@booking-core/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import type { ScopeIndex } from './scope-model';
import { SCOPE_WORKSPACE_KEYS } from './use-scope-workspace-data';

export function EditResourceTypeForm({
	resourceType,
	index,
	onSaved,
}: {
	resourceType: ResourceType;
	index: ScopeIndex;
	onSaved: () => void;
}) {
	const queryClient = useQueryClient();
	const [original] = useState(resourceType);
	const [label, setLabel] = useState(resourceType.label);
	const [fields, setFields] = useState(resourceType.fields);
	const update = useUpdateResourceType();
	const errors =
		update.error instanceof ApiError
			? ((update.error.body as { errors?: { field: string; message: string }[] }).errors ?? [])
			: [];
	const fieldErrors = Object.fromEntries(
		errors.flatMap((error) => {
			const match = /^fields\[(\d+)\]/.exec(error.field);
			return match ? [[Number(match[1]), error.message]] : [];
		}),
	);
	const save = () =>
		update.mutate(
			{
				resourceTypeId: original.id,
				data: { label, fields, baseVersion: original.version, baseUpdatedAt: original.updatedAt },
			},
			{
				onError: async (error) => {
					if (error instanceof ApiError && error.code === 'STALE_VERSION') {
						await queryClient.invalidateQueries({ queryKey: SCOPE_WORKSPACE_KEYS.resourceTypes });
					}
				},
				onSuccess: async () => {
					trackEvent('resource_type_details_updated', {
						resourceTypeId: original.id,
						fieldCount: fields.length,
					});
					onSaved();
					await Promise.all([
						queryClient.invalidateQueries({ queryKey: SCOPE_WORKSPACE_KEYS.resourceTypes }),
						queryClient.invalidateQueries({ queryKey: getGetResourceTypeQueryKey(original.id) }),
					]);
				},
			},
		);
	return (
		<div className='flex flex-col gap-3'>
			<Label htmlFor='edit-type-name'>Name</Label>
			<Input id='edit-type-name' value={label} onChange={(event) => setLabel(event.target.value)} />
			<p className='text-muted-foreground text-sm'>
				Edit field names, options, help and validation. Saved keys, types, scopes and reference
				targets stay fixed. Archive a field and add a new one to change its type; stored values and
				existing booking snapshots are preserved.
			</p>
			<FieldDefinitionsEditor
				fixedScope='resource'
				value={fields}
				onChange={setFields}
				persistedKeys={original.fields.map((field) => field.key)}
				persistedFields={original.fields}
				resourceTypeOptions={[...index.resourceTypesById.values()].map((type) => ({
					value: type.id,
					label: type.label,
				}))}
				errors={fieldErrors}
			/>
			{update.error && (
				<div role='alert' className='text-destructive text-sm'>
					{update.error instanceof ApiError && update.error.code === 'STALE_VERSION'
						? 'This resource type changed. Close and reopen the editor to load the latest details.'
						: errors.length
							? errors.map((error) => <p key={error.field}>{error.message}</p>)
							: 'Could not save the resource type. Please try again.'}
				</div>
			)}
			<Button
				type='button'
				disabled={
					!label.trim() ||
					fields.some(
						(field) => !field.label.trim() || !field.key || !fieldOptionsAreValid(field),
					) ||
					update.isPending
				}
				onClick={save}
			>
				<Icon name='Check' isLoading={update.isPending} />
				Save resource type
			</Button>
		</div>
	);
}
