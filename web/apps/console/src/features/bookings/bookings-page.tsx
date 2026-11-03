import {
	ApiError,
	type Booking,
	getListBookingsQueryKey,
	type ResourceType,
	useListBookings,
	useListResources,
	useListResourceTypes,
} from '@booking-core/api-client';
import { BookingStatusBadge, formatTimeRange } from '@booking-core/booking-ui';
import { DataTable, type DataTableColumn } from '@booking-core/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { BookingActionsCell } from './booking-actions-cell';
import { BookingDetailsModal } from './booking-details-modal';

export function BookingsPage() {
	const [viewingBookingId, setViewingBookingId] = useState<string>();
	const queryClient = useQueryClient();
	const bookingsQuery = useListBookings();
	const resourcesQuery = useListResources();
	const resourceTypesQuery = useListResourceTypes();

	const resourceLabelsById = new Map(
		(resourcesQuery.data?.data ?? []).map((resource) => [resource.id, resource.label]),
	);
	const resourceTypesById = new Map<string, ResourceType>(
		(resourceTypesQuery.data?.data ?? []).map((type) => [type.id, type]),
	);
	const viewingBooking = bookingsQuery.data?.data.find(
		(booking) => booking.id === viewingBookingId,
	);

	function handleChanged() {
		queryClient.invalidateQueries({ queryKey: getListBookingsQueryKey() });
	}

	const columns: DataTableColumn<Booking>[] = [
		{
			id: 'resource',
			header: 'Resource',
			cell: (booking) => resourceLabelsById.get(booking.resourceId) ?? 'Resource',
		},
		{
			id: 'type',
			header: 'Type',
			cell: (booking) => resourceTypesById.get(booking.resourceTypeId)?.label ?? '—',
		},
		{
			id: 'when',
			header: 'When',
			cell: (booking) => formatTimeRange(booking.start, booking.end),
		},
		{
			id: 'status',
			header: 'Status',
			cell: (booking) => <BookingStatusBadge status={booking.status} />,
		},
		{
			id: 'member',
			header: 'Member',
			cell: (booking) => (
				<span className='text-muted-foreground font-mono text-xs' title={booking.memberId}>
					{booking.memberId.slice(0, 8)}…
				</span>
			),
		},
		{
			id: 'actions',
			header: 'Actions',
			align: 'right',
			cell: (booking) => (
				<BookingActionsCell
					booking={booking}
					onChanged={handleChanged}
					onView={() => setViewingBookingId(booking.id)}
				/>
			),
		},
	];

	return (
		<div className='flex flex-col gap-4 p-6'>
			<h1 className='text-xl font-semibold'>Bookings</h1>

			{bookingsQuery.error && (
				<p className='text-destructive text-sm'>
					Couldn't load bookings (
					{bookingsQuery.error instanceof ApiError ? bookingsQuery.error.code : 'UNKNOWN_ERROR'}
					).
				</p>
			)}

			<DataTable
				columns={columns}
				data={bookingsQuery.data?.data ?? []}
				emptyLabel='No bookings yet.'
				getRowId={(booking) => booking.id}
				isLoading={bookingsQuery.isPending}
				rowHeight={52}
			/>

			{viewingBooking && (
				<BookingDetailsModal
					booking={viewingBooking}
					fields={resourceTypesById.get(viewingBooking.resourceTypeId)?.fields ?? []}
					onChanged={handleChanged}
					onOpenChange={(open) => !open && setViewingBookingId(undefined)}
					open
					resourceLabel={resourceLabelsById.get(viewingBooking.resourceId) ?? 'Resource'}
				/>
			)}
		</div>
	);
}
