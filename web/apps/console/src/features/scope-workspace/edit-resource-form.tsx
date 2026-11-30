import {
	ApiError,
	getGetResourceQueryKey,
	getListResourcesQueryOptions,
	getListSitesQueryOptions,
	type Resource,
	type ResourceType,
	useAllPages,
	useUpdateResource,
} from '@booking-core/api-client';
import { trackEvent } from '@booking-core/app-kit';
import { CustomFieldValuesEditor, isResourceScoped } from '@booking-core/custom-fields';
import {
	Button,
	Icon,
	Input,
	Label,
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from '@booking-core/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import type { ScopeIndex } from './scope-model';
import { SCOPE_WORKSPACE_KEYS } from './use-scope-workspace-data';

export function EditResourceForm({
	resource,
	resourceType,
	index,
	onSaved,
}: {
	resource: Resource;
	resourceType: ResourceType;
	index: ScopeIndex;
	onSaved: () => void;
}) {
	const queryClient = useQueryClient();
	const [original] = useState(resource);
	const [label, setLabel] = useState(resource.label);
	const [siteId, setSiteId] = useState(resource.siteId);
	const [capacity, setCapacity] = useState(resource.capacity ?? 1);
	const fields = resourceType.fields.filter(isResourceScoped);
	const [values, setValues] = useState<Record<string, unknown>>(
		Object.fromEntries(
			fields
				.filter((field) => field.key in resource.customFieldValues)
				.map((field) => [field.key, resource.customFieldValues[field.key]]),
		),
	);
	const sites = useAllPages((cursor) => getListSitesQueryOptions({ limit: 100, cursor }));
	const resources = useAllPages((cursor) => getListResourcesQueryOptions({ limit: 100, cursor }));
	const update = useUpdateResource();
	const options = sites.items
		.filter((site) => site.status === 'active' || site.id === original.siteId)
		.map((site) => ({ value: site.id, label: site.name }));
	const referenceOptions = Object.fromEntries(
		[...index.resourceTypesById.keys()].map((id) => [
			id,
			resources.items
				.filter((row) => row.resourceTypeId === id)
				.map((row) => ({ value: row.id, label: row.label })),
		]),
	);
	const errors =
		update.error instanceof ApiError
			? ((update.error.body as { errors?: { field: string; message: string }[] }).errors ?? [])
			: [];
	const save = () =>
		update.mutate(
			{
				resourceId: original.id,
				data: {
					label,
					siteId,
					capacity,
					customFieldValues: values,
					baseUpdatedAt: original.updatedAt,
				},
			},
			{
				onError: async (error) => {
					if (error instanceof ApiError && error.code === 'STALE_VERSION') {
						await queryClient.invalidateQueries({ queryKey: SCOPE_WORKSPACE_KEYS.resources });
					}
				},
				onSuccess: async () => {
					trackEvent('resource_updated', {
						resourceId: original.id,
						siteId,
						siteChanged: siteId !== original.siteId,
					});
					onSaved();
					await Promise.all([
						queryClient.invalidateQueries({ queryKey: SCOPE_WORKSPACE_KEYS.resources }),
						queryClient.invalidateQueries({ queryKey: getGetResourceQueryKey(original.id) }),
					]);
				},
			},
		);
	return (
		<div className='flex flex-col gap-3'>
			<Label htmlFor='edit-resource-name'>Name</Label>
			<Input
				id='edit-resource-name'
				value={label}
				onChange={(event) => setLabel(event.target.value)}
			/>
			<Label htmlFor='edit-resource-site'>Site</Label>
			<Select
				items={options}
				value={siteId}
				onValueChange={(value) => value && setSiteId(value)}
				disabled={sites.isPending || !!sites.errorCode}
			>
				<SelectTrigger id='edit-resource-site' className='w-full'>
					<SelectValue />
				</SelectTrigger>
				<SelectContent>
					{options.map((option) => (
						<SelectItem key={option.value} value={option.value}>
							{option.label}
						</SelectItem>
					))}
				</SelectContent>
			</Select>
			{siteId !== original.siteId && (
				<p className='text-muted-foreground text-sm'>
					Moving clears service additions and exclusions and applies the destination site's
					defaults. Custom opening hours remain in the destination's local time. Settle upcoming or
					running bookings and reassign equipment services before moving.
				</p>
			)}
			<Label htmlFor='edit-resource-capacity'>Capacity</Label>
			<Input
				id='edit-resource-capacity'
				type='number'
				min={1}
				max={10000}
				value={capacity}
				onChange={(event) => setCapacity(Number(event.target.value))}
			/>
			<CustomFieldValuesEditor
				fields={fields}
				values={values}
				onChange={setValues}
				referenceOptions={referenceOptions}
				errors={Object.fromEntries(
					errors
						.filter((error) => error.field.startsWith('customFieldValues.'))
						.map((error) => [error.field.slice('customFieldValues.'.length), error.message]),
				)}
			/>
			{(sites.errorCode ||
				resources.errorCode ||
				(!sites.isPending && !sites.isComplete) ||
				(!resources.isPending && !resources.isComplete)) && (
				<p role='alert'>Could not load sites or reference choices. Reopen the editor to retry.</p>
			)}
			{update.error && (
				<div role='alert' className='text-destructive text-sm'>
					{update.error instanceof ApiError && update.error.code === 'STALE_VERSION'
						? 'This resource changed. Close and reopen the editor to load the latest details.'
						: errors.length
							? errors.map((error) => <p key={error.field}>{error.message}</p>)
							: 'Could not save the resource. Please try again.'}
				</div>
			)}
			<Button
				type='button'
				disabled={
					!label.trim() ||
					!Number.isInteger(capacity) ||
					capacity < 1 ||
					capacity > 10000 ||
					update.isPending ||
					!sites.isComplete ||
					!resources.isComplete ||
					!!sites.errorCode ||
					!!resources.errorCode
				}
				onClick={save}
			>
				<Icon name='Check' isLoading={update.isPending} />
				Save resource
			</Button>
		</div>
	);
}
