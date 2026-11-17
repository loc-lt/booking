import {
	ApiError,
	type AvailabilityException,
	type Booking,
	currentOffsetFor,
	getListAvailabilityExceptionsQueryKey,
	useCreateAvailabilityException,
	useDeleteAvailabilityException,
	useListAvailabilityExceptions,
	useListResources,
	useListResourceTypes,
	useListSites,
} from '@booking-core/api-client';
import { trackEvent } from '@booking-core/app-kit';
import { BookingStatusBadge, formatTimeRange } from '@booking-core/booking-ui';
import {
	Card,
	CardContent,
	CardHeader,
	CardTitle,
	ConfirmationModal,
	DataTable,
	type DataTableColumn,
	IconButton,
	Modal,
	Skeleton,
} from '@booking-core/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { BlackoutForm, type BlackoutFormValues } from './blackout-form';

/**
 * Manages `block` availability exceptions — blackouts — for a site, one
 * resource type within a site, or one resource, over a clock-time range
 * (docs/domain/booking.md). Creating one never cancels bookings: the API
 * reports the bookings it overlaps and this page shows them so an admin
 * resolves each from the Bookings page.
 */
export function BlackoutsPage() {
	const queryClient = useQueryClient();
	const sitesQuery = useListSites({ limit: 100 });
	const resourceTypesQuery = useListResourceTypes({ limit: 100 });
	const resourcesQuery = useListResources({ limit: 100 });
	const exceptionsQuery = useListAvailabilityExceptions();
	const createException = useCreateAvailabilityException();
	const deleteException = useDeleteAvailabilityException();
	// BlackoutForm only applies its default values on mount, so a successful
	// create remounts it (via a changing key) to clear the fields.
	const [formKey, setFormKey] = useState(0);
	const [affectedBookings, setAffectedBookings] = useState<Booking[]>();
	const [deleting, setDeleting] = useState<AvailabilityException>();

	const resources = resourcesQuery.data?.data ?? [];
	const resourceTypes = resourceTypesQuery.data?.data ?? [];
	const sites = sitesQuery.data?.data ?? [];
	const activeSites = sites.filter((site) => site.status === 'active');
	const activeSiteIds = new Set(activeSites.map((site) => site.id));
	const sitesById = new Map(sites.map((site) => [site.id, site]));
	const siteLabelsById = new Map(sites.map((site) => [site.id, site.name]));
	const resourceLabelsById = new Map(resources.map((resource) => [resource.id, resource.label]));
	const resourceTypeLabelsById = new Map(
		resourceTypes.map((resourceType) => [resourceType.id, resourceType.label]),
	);
	const siteOptions = activeSites.map((site) => ({ value: site.id, label: site.name }));
	const resourceTypeOptions = resourceTypes.map((resourceType) => ({
		value: resourceType.id,
		label: resourceType.label,
	}));
	const resourceOptions = resources
		.filter((resource) => resource.status === 'active' && activeSiteIds.has(resource.siteId))
		.map((resource) => ({
			value: resource.id,
			label: `${siteLabelsById.get(resource.siteId) ?? 'Unknown site'} · ${resource.label}`,
		}));

	// Only `block` exceptions are managed here; `open` (extra openings) stays API-only for now.
	const blackouts = (exceptionsQuery.data?.data ?? []).filter(
		(exception) => exception.kind === 'block',
	);

	function invalidate() {
		queryClient.invalidateQueries({ queryKey: getListAvailabilityExceptionsQueryKey() });
	}

	function handleCreate(values: BlackoutFormValues) {
		const resource =
			values.scopeKind === 'resource'
				? resources.find((candidate) => candidate.id === values.resourceId)
				: undefined;
		const siteId = values.scopeKind === 'resource' ? resource?.siteId : values.siteId;
		const site = siteId ? sitesById.get(siteId) : undefined;
		if (!site) return;
		// shortcut: picks the site's UTC offset at roughly the chosen instant by
		// parsing the wall-clock string in the viewer's zone — only wrong within
		// the hour around a DST switch; upgrade to a real timezone library if a
		// site in a DST zone needs blackout edges that precise.
		const toIso = (local: string) => {
			const isoLocal = local.replace(' ', 'T');
			return `${isoLocal}${currentOffsetFor(site.timezone, new Date(isoLocal))}`;
		};
		createException.mutate(
			{
				data: {
					...(values.scopeKind === 'site'
						? { siteId: values.siteId }
						: values.scopeKind === 'site_resource_type'
							? { siteId: values.siteId, resourceTypeId: values.resourceTypeId }
							: { resourceId: values.resourceId }),
					kind: 'block',
					start: toIso(values.start),
					end: toIso(values.end),
					...(values.note ? { note: values.note } : {}),
				},
			},
			{
				onSuccess: (response) => {
					trackEvent('blackout_created', {
						scope: values.scopeKind,
						affectedBookingsCount: response.affectedBookings.length,
					});
					setFormKey((key) => key + 1);
					invalidate();
					if (response.affectedBookings.length > 0) {
						setAffectedBookings(response.affectedBookings);
					}
				},
			},
		);
	}

	function handleDelete() {
		if (!deleting) return;
		deleteException.mutate(
			{ exceptionId: deleting.id },
			{
				onSuccess: () => {
					trackEvent('blackout_deleted', {
						scope: deleting.resourceId
							? 'resource'
							: deleting.resourceTypeId
								? 'site_resource_type'
								: 'site',
					});
					setDeleting(undefined);
					invalidate();
				},
			},
		);
	}

	const columns: DataTableColumn<AvailabilityException>[] = [
		{
			id: 'scope',
			header: 'Applies to',
			cell: (exception) =>
				exception.resourceId
					? `Resource · ${resourceLabelsById.get(exception.resourceId) ?? 'Unknown resource'}`
					: exception.resourceTypeId
						? `Resource type · ${siteLabelsById.get(exception.siteId ?? '') ?? 'Unknown site'} · ${resourceTypeLabelsById.get(exception.resourceTypeId) ?? 'Unknown resource type'}`
						: `Whole site · ${siteLabelsById.get(exception.siteId ?? '') ?? 'Unknown site'}`,
		},
		{
			id: 'when',
			header: 'When',
			cell: (exception) => formatTimeRange(exception.start, exception.end),
		},
		{
			id: 'note',
			header: 'Note',
			cell: (exception) => exception.note ?? '—',
		},
		{
			id: 'actions',
			header: 'Actions',
			align: 'right',
			cell: (exception) => (
				<IconButton icon='Trash' label='Delete blackout' onClick={() => setDeleting(exception)} />
			),
		},
	];

	return (
		<div className='mx-auto flex max-w-3xl flex-col gap-6'>
			<h1 className='text-xl font-semibold'>Blackouts</h1>

			<Card>
				<CardHeader>
					<CardTitle>New blackout</CardTitle>
				</CardHeader>
				<CardContent>
					{sitesQuery.error || resourceTypesQuery.error || resourcesQuery.error ? (
						<p className='text-destructive text-sm'>
							Couldn't load blackout options (
							{sitesQuery.error instanceof ApiError
								? sitesQuery.error.code
								: resourceTypesQuery.error instanceof ApiError
									? resourceTypesQuery.error.code
									: resourcesQuery.error instanceof ApiError
										? resourcesQuery.error.code
										: 'UNKNOWN_ERROR'}
							).
						</p>
					) : sitesQuery.isPending || resourceTypesQuery.isPending || resourcesQuery.isPending ? (
						<Skeleton className='h-44 w-full' />
					) : (
						<BlackoutForm
							key={formKey}
							defaultSiteId={activeSites[0]?.id ?? ''}
							isSubmitting={createException.isPending}
							onSubmit={handleCreate}
							resourceOptions={resourceOptions}
							resourceTypeOptions={resourceTypeOptions}
							siteOptions={siteOptions}
							submitError={
								createException.error instanceof ApiError
									? `Couldn't create the blackout (${createException.error.code}).`
									: undefined
							}
						/>
					)}
				</CardContent>
			</Card>

			{exceptionsQuery.error && (
				<p className='text-destructive text-sm'>
					Couldn't load blackouts (
					{exceptionsQuery.error instanceof ApiError ? exceptionsQuery.error.code : 'UNKNOWN_ERROR'}
					).
				</p>
			)}

			<DataTable
				columns={columns}
				data={blackouts}
				emptyLabel='No blackouts yet.'
				getRowId={(exception) => exception.id}
				isLoading={exceptionsQuery.isPending}
				rowHeight={52}
			/>

			<Modal
				description='The blackout is saved, but these existing bookings overlap it. Nothing is cancelled automatically — handle each one from the Bookings page.'
				onOpenChange={(open) => !open && setAffectedBookings(undefined)}
				open={Boolean(affectedBookings)}
				title='Bookings inside this blackout'
			>
				<ul className='flex flex-col gap-2'>
					{(affectedBookings ?? []).map((booking) => (
						<li className='flex items-center justify-between gap-3 text-sm' key={booking.id}>
							<span>{resourceLabelsById.get(booking.resourceId) ?? 'Resource'}</span>
							<span className='text-muted-foreground'>
								{formatTimeRange(booking.start, booking.end)}
							</span>
							<BookingStatusBadge status={booking.status} />
						</li>
					))}
				</ul>
			</Modal>

			<ConfirmationModal
				cancelLabel='Keep blackout'
				confirmLabel='Delete'
				dangerous
				description="Time inside it becomes bookable again. Bookings made or denied while it was in effect aren't changed."
				isConfirming={deleteException.isPending}
				onConfirm={handleDelete}
				onOpenChange={(open) => !open && setDeleting(undefined)}
				open={Boolean(deleting)}
				title='Remove this blackout?'
			/>
		</div>
	);
}
