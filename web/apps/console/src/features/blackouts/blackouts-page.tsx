import {
	ApiError,
	type AvailabilityException,
	type Booking,
	currentOffsetFor,
	DEMO_SITE_ID,
	getListAvailabilityExceptionsQueryKey,
	useCreateAvailabilityException,
	useDeleteAvailabilityException,
	useGetSite,
	useListAvailabilityExceptions,
	useListResources,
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
} from '@booking-core/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { BlackoutForm, type BlackoutFormValues } from './blackout-form';

// A site picker isn't built yet, so site-wide blackouts target this fixed demo site (same as rules-page.tsx).
const SITE_SCOPE = `site:${DEMO_SITE_ID}`;

/**
 * Manages `block` availability exceptions — blackouts — site-wide or per
 * resource, over a clock-time range (docs/domain/booking.md). Creating one
 * never cancels bookings: the API reports the bookings it overlaps and this
 * page shows them so an admin resolves each from the Bookings page.
 */
export function BlackoutsPage() {
	const queryClient = useQueryClient();
	const siteQuery = useGetSite(DEMO_SITE_ID);
	const resourcesQuery = useListResources();
	const exceptionsQuery = useListAvailabilityExceptions();
	const createException = useCreateAvailabilityException();
	const deleteException = useDeleteAvailabilityException();
	// BlackoutForm only applies its default values on mount, so a successful
	// create remounts it (via a changing key) to clear the fields.
	const [formKey, setFormKey] = useState(0);
	const [affectedBookings, setAffectedBookings] = useState<Booking[]>();
	const [deleting, setDeleting] = useState<AvailabilityException>();

	const resources = resourcesQuery.data?.data ?? [];
	const resourceLabelsById = new Map(resources.map((resource) => [resource.id, resource.label]));
	const scopeOptions = [
		{ value: SITE_SCOPE, label: `Whole site (${siteQuery.data?.label ?? 'Main site'})` },
		...resources.map((resource) => ({ value: `resource:${resource.id}`, label: resource.label })),
	];

	// Only `block` exceptions are managed here; `open` (extra openings) stays API-only for now.
	const blackouts = (exceptionsQuery.data?.data ?? []).filter(
		(exception) => exception.kind === 'block',
	);

	function invalidate() {
		queryClient.invalidateQueries({ queryKey: getListAvailabilityExceptionsQueryKey() });
	}

	function handleCreate(values: BlackoutFormValues) {
		const site = siteQuery.data;
		if (!site) return;
		const [scopeKind, scopeId] = values.scope.split(':');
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
					...(scopeKind === 'site' ? { siteId: scopeId } : { resourceId: scopeId }),
					kind: 'block',
					start: toIso(values.start),
					end: toIso(values.end),
					...(values.note ? { note: values.note } : {}),
				},
			},
			{
				onSuccess: (response) => {
					trackEvent('blackout_created', {
						scope: scopeKind,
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
					trackEvent('blackout_deleted', { scope: deleting.siteId ? 'site' : 'resource' });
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
				exception.siteId
					? 'Whole site'
					: (resourceLabelsById.get(exception.resourceId ?? '') ?? 'Resource'),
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
					{siteQuery.error ? (
						<p className='text-destructive text-sm'>
							Couldn't load the site (
							{siteQuery.error instanceof ApiError ? siteQuery.error.code : 'UNKNOWN_ERROR'}).
						</p>
					) : (
						<BlackoutForm
							key={formKey}
							defaultScope={SITE_SCOPE}
							isSubmitting={createException.isPending || siteQuery.isPending}
							onSubmit={handleCreate}
							scopeOptions={scopeOptions}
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
