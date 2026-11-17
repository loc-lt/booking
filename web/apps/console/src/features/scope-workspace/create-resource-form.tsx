import {
	ApiError,
	type ResourceType,
	useCreateResource,
	useListSites,
} from '@booking-core/api-client';
import { trackEvent } from '@booking-core/app-kit';
import { CustomFieldValuesEditor, isResourceScoped } from '@booking-core/custom-fields';
import {
	Button,
	ClearableInput,
	Icon,
	Label,
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from '@booking-core/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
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
	const [siteId, setSiteId] = useState(index.site.status === 'active' ? index.site.id : '');
	const createResource = useCreateResource();
	const sitesQuery = useListSites({ limit: 100 });
	const sites = (sitesQuery.data?.data ?? []).filter((site) => site.status === 'active');

	useEffect(() => {
		if (sitesQuery.isPending || sites.some((site) => site.id === siteId)) return;
		setSiteId(sites[0]?.id ?? '');
	}, [siteId, sites, sitesQuery.isPending]);

	function handleCreate() {
		createResource.mutate(
			{
				data: {
					resourceTypeId: resourceType.id,
					siteId,
					label,
					customFieldValues: values,
				},
			},
			{
				onSuccess: () => {
					trackEvent('resource_created', { resourceTypeId: resourceType.id, siteId });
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

			<div className='space-y-1'>
				<Label htmlFor={`resource-site-${resourceType.id}`}>Site</Label>
				<Select onValueChange={(value) => value && setSiteId(value)} value={siteId}>
					<SelectTrigger className='w-full' id={`resource-site-${resourceType.id}`}>
						<SelectValue>
							{(selected: string) =>
								sites.find((site) => site.id === selected)?.name ?? index.site.name
							}
						</SelectValue>
					</SelectTrigger>
					<SelectContent>
						{sites.map((site) => (
							<SelectItem key={site.id} value={site.id}>
								{site.name}
							</SelectItem>
						))}
					</SelectContent>
				</Select>
				{sitesQuery.error && (
					<p className='text-destructive text-sm'>Couldn't load the available sites.</p>
				)}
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
				disabled={!label.trim() || !siteId || createResource.isPending || sitesQuery.isPending}
				onClick={handleCreate}
				type='button'
			>
				<Icon isLoading={createResource.isPending} name='Plus' />
				{createResource.isPending ? 'Creating…' : 'Create resource'}
			</Button>
		</div>
	);
}
