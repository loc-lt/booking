import {
	type BookingForm,
	type Feed,
	getListSitesQueryOptions,
	type Resource,
	type ResourceType,
	useAllPages,
	useBulkResourceAction,
	useUpdateResourceType,
} from '@booking-core/api-client';
import { trackEvent } from '@booking-core/app-kit';
import {
	Badge,
	Button,
	Card,
	CardContent,
	Icon,
	Label,
	Search,
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from '@booking-core/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { type AssignmentResult, assignFormTargets } from './assign-form-targets';

export function FormTargetsCard({
	form,
	types,
	resources,
	disabled,
	onBusyChange,
	onPendingChange,
}: {
	form?: BookingForm;
	types: Feed<ResourceType>;
	resources: Feed<Resource>;
	disabled: boolean;
	onBusyChange: (busy: boolean) => void;
	onPendingChange: (pending: boolean) => void;
}) {
	const client = useQueryClient();
	const sites = useAllPages((cursor) => getListSitesQueryOptions({ limit: 100, cursor }));
	const updateType = useUpdateResourceType();
	const bulk = useBulkResourceAction();
	const [typeIds, setTypeIds] = useState<string[]>([]);
	const [resourceIds, setResourceIds] = useState<string[]>([]);
	const [search, setSearch] = useState('');
	const [busy, setBusy] = useState(false);
	const [progress, setProgress] = useState(0);
	const [total, setTotal] = useState(0);
	const [results, setResults] = useState<AssignmentResult[]>([]);
	const count = typeIds.length + resourceIds.length;
	useEffect(() => onPendingChange(count > 0), [count, onPendingChange]);
	const feeds = [types, resources, sites];
	const loading = feeds.some((feed) => feed.isPending);
	const loadError = feeds.some((feed) => feed.errorCode);
	const incomplete = !loading && feeds.some((feed) => !feed.isComplete);
	const locked =
		disabled || busy || !form?.publishedVersion || loading || !!loadError || incomplete;
	const typeOptions = types.items.map((type) => ({
		value: type.id,
		label: type.label,
		assigned: !!form && type.bookingFormId === form.id,
	}));
	const resourceOptions = resources.items.map((resource) => ({
		value: resource.id,
		label: `${resource.label} · ${sites.items.find((site) => site.id === resource.siteId)?.name ?? 'Unknown site'} · ${types.items.find((type) => type.id === resource.resourceTypeId)?.label ?? 'Unknown type'}`,
		assigned: !!form && resource.bookingFormMode === 'form' && resource.bookingFormId === form.id,
	}));
	const failures = results.filter((result) => result.error);
	const assignedTypes = typeOptions.filter((option) => option.assigned).length;
	const assignedResources = resourceOptions.filter((option) => option.assigned).length;
	async function assign() {
		if (locked || !form || !count) return;
		setBusy(true);
		onBusyChange(true);
		setProgress(0);
		setTotal(count);
		setResults([]);
		try {
			// Keep deleted targets visible as failures instead of silently dropping them.
			const missing: AssignmentResult[] = typeIds
				.filter((id) => !types.items.some((type) => type.id === id))
				.map((id) => ({ kind: 'type', id, error: 'This resource type is no longer available.' }));
			const outcome = [
				...missing,
				...(await assignFormTargets({
					formId: form.id,
					types: types.items.filter((type) => typeIds.includes(type.id)),
					resourceIds,
					updateType: (args) => updateType.mutateAsync(args),
					updateResources: (data) => bulk.mutateAsync({ data }),
					onProgress: (completed) => setProgress(completed + missing.length),
				})),
			];
			setResults(outcome);
			setTypeIds(outcome.filter((r) => r.kind === 'type' && r.error).map((r) => r.id));
			setResourceIds(outcome.filter((r) => r.kind === 'resource' && r.error).map((r) => r.id));
			trackEvent('booking_form_targets_assigned', {
				formId: form.id,
				typeCount: typeIds.length,
				resourceCount: resourceIds.length,
				failedCount: outcome.filter((r) => r.error).length,
			});
			await client.invalidateQueries();
		} finally {
			setBusy(false);
			onBusyChange(false);
		}
	}
	return (
		<Card className='mt-5'>
			<CardContent className='space-y-4 pt-5'>
				<div className='flex flex-wrap items-center justify-between gap-2'>
					<h2 className='flex items-center gap-2 font-medium'>
						<Icon name='Link' />
						Assign form
					</h2>
					<Badge variant='outline'>Optional</Badge>
				</div>
				<p className='text-muted-foreground text-sm'>
					Choose where to use this form. You can assign it to multiple resource types or individual
					resources.
				</p>
				{!form?.publishedVersion ? (
					<p className='text-muted-foreground rounded-lg border border-dashed p-3 text-sm'>
						Publish this form to enable assignments.
					</p>
				) : (
					<p className='text-muted-foreground text-xs'>
						Assignments use the published form. Draft edits only go live when published.
					</p>
				)}
				{loading && (
					<p role='status' className='text-sm'>
						Loading assignment options…
					</p>
				)}
				{(loadError || incomplete) && (
					<div role='alert' className='space-y-2 text-sm'>
						<p>
							{loadError
								? 'Could not load assignment options.'
								: 'The full list could not be loaded. Assign forms from resource or resource-type details instead.'}
						</p>
						<Button
							variant='outline'
							size='sm'
							disabled={disabled || busy}
							onClick={() => void client.invalidateQueries()}
						>
							<Icon name='RefreshCw' />
							Refresh options
						</Button>
					</div>
				)}
				{!loading && !loadError && !incomplete && form?.publishedVersion && (
					<p className='text-muted-foreground text-xs'>
						Currently assigned: {assignedTypes} type defaults · {assignedResources} individual
						resources
					</p>
				)}
				<div className='flex flex-col gap-1.5'>
					<Label htmlFor='assignment-search'>Filter assignment options</Label>
					<Search
						id='assignment-search'
						placeholder='Filter by name, site or type'
						value={search}
						onValueChange={setSearch}
						disabled={locked}
					/>
				</div>
				<TargetSelect
					label='Resource types'
					options={typeOptions}
					value={typeIds}
					onChange={setTypeIds}
					search={search}
					disabled={locked}
				/>
				<p className='text-muted-foreground text-xs'>
					Sets the default across all sites. Individual resource overrides stay unchanged.
				</p>
				<TargetSelect
					label='Individual resources'
					options={resourceOptions}
					value={resourceIds}
					onChange={setResourceIds}
					search={search}
					disabled={locked}
				/>
				<p className='text-muted-foreground text-xs'>
					Selected resources use this form directly, overriding their type default.
				</p>
				{count > 0 && (
					<p className='text-sm'>
						Assign to {typeIds.length} resource types and {resourceIds.length} resources. Existing
						form assignments on these selections will be replaced.
					</p>
				)}
				{results.length > 0 && (
					<div role='status' className='space-y-2 text-sm'>
						<p>
							{results.length - failures.length} assigned
							{failures.length
								? `; ${failures.length} could not be assigned. Failed selections are kept for retry.`
								: '.'}
						</p>
						{failures.length > 0 && (
							<ul className='text-destructive max-h-40 space-y-2 overflow-y-auto'>
								{failures.map((result) => (
									<li key={`${result.kind}-${result.id}`}>
										{(result.kind === 'type' ? typeOptions : resourceOptions).find(
											(o) => o.value === result.id,
										)?.label ?? 'Unavailable selection'}
										: {result.error}
									</li>
								))}
							</ul>
						)}
					</div>
				)}
				<div className='flex flex-wrap gap-2'>
					<Button variant='outline' disabled={locked || !count} onClick={() => void assign()}>
						<Icon name='Check' isLoading={busy} />
						{busy ? `Assigning ${progress} of ${total}…` : 'Assign form'}
					</Button>
					{count > 0 && (
						<Button
							variant='ghost'
							disabled={disabled || busy}
							onClick={() => {
								setTypeIds([]);
								setResourceIds([]);
								setResults([]);
							}}
						>
							<Icon name='X' />
							Clear selection
						</Button>
					)}
				</div>
				<p className='text-muted-foreground text-xs'>
					Clearing selections does not remove existing assignments.
				</p>
			</CardContent>
		</Card>
	);
}

function TargetSelect({
	label,
	options,
	value,
	onChange,
	search,
	disabled,
}: {
	label: string;
	options: { value: string; label: string; assigned: boolean }[];
	value: string[];
	onChange: (value: string[]) => void;
	search: string;
	disabled: boolean;
}) {
	const visible = options.filter(
		(option) =>
			value.includes(option.value) ||
			option.label.toLowerCase().includes(search.trim().toLowerCase()),
	);
	return (
		<div className='space-y-1.5'>
			<Label>{label}</Label>
			<Select multiple items={options} value={value} onValueChange={onChange} disabled={disabled}>
				<SelectTrigger className='w-full' aria-label={label}>
					<SelectValue>{value.length ? `${value.length} selected` : 'Select…'}</SelectValue>
				</SelectTrigger>
				<SelectContent alignItemWithTrigger={false}>
					{visible.map((option) => (
						<SelectItem
							key={option.value}
							value={option.value}
							disabled={option.assigned && !value.includes(option.value)}
						>
							<span className='break-words whitespace-normal'>
								{option.label}
								{option.assigned ? ' (already assigned)' : ''}
							</span>
						</SelectItem>
					))}
					{!visible.length && (
						<p className='text-muted-foreground p-3 text-sm'>No matching options.</p>
					)}
				</SelectContent>
			</Select>
			{value.length > 0 && (
				<ul className='text-muted-foreground max-h-24 overflow-y-auto text-xs'>
					{value.map((id) => (
						<li key={id}>
							{options.find((option) => option.value === id)?.label ?? 'Unavailable selection'}
						</li>
					))}
				</ul>
			)}
		</div>
	);
}
