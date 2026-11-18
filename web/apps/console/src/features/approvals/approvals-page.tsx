import {
	ApiError,
	getListBookingsQueryKey,
	type ResourceType,
	useListBookings,
	useListResources,
	useListResourceTypes,
	useListSites,
} from '@booking-core/api-client';
import { Badge, Card, CardContent, CardHeader, CardTitle, Icon, Skeleton } from '@booking-core/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { BookingDetailsModal } from '../bookings';
import { ApprovalQueueRow } from './approval-queue-row';
import { groupBookingsBySite } from './group-pending-bookings';

export function ApprovalsPage() {
	const [viewingBookingId, setViewingBookingId] = useState<string>();
	const queryClient = useQueryClient();
	const bookingsQuery = useListBookings({ status: 'pending_approval' });
	const resourcesQuery = useListResources();
	const resourceTypesQuery = useListResourceTypes();
	const sitesQuery = useListSites({ limit: 100 });
	const now = new Date();

	const resourceLabelsById = new Map(
		(resourcesQuery.data?.data ?? []).map((resource) => [resource.id, resource.label]),
	);
	const resourceTypesById = new Map<string, ResourceType>(
		(resourceTypesQuery.data?.data ?? []).map((type) => [type.id, type]),
	);
	const siteLabelsById = new Map((sitesQuery.data?.data ?? []).map((site) => [site.id, site.name]));

	const pendingBookings = bookingsQuery.data?.data ?? [];
	const siteGroups = groupBookingsBySite(pendingBookings, siteLabelsById, resourceTypesById);

	function handleChanged() {
		queryClient.invalidateQueries({
			queryKey: getListBookingsQueryKey({ status: 'pending_approval' }),
		});
	}

	return (
		<div className='flex flex-col gap-6'>
			<div className='flex items-center gap-3'>
				<h1 className='text-xl font-semibold'>Approvals</h1>
				{bookingsQuery.data && <Badge variant='secondary'>{pendingBookings.length} pending</Badge>}
			</div>

			{(bookingsQuery.error || sitesQuery.error) && (
				<p className='text-destructive text-sm'>
					Couldn't load approvals (
					{bookingsQuery.error instanceof ApiError ? bookingsQuery.error.code : 'UNKNOWN_ERROR'}
					).
				</p>
			)}

			{(bookingsQuery.isPending || sitesQuery.isPending) && (
				<div className='flex flex-col gap-2'>
					<Skeleton className='h-16 w-full' />
					<Skeleton className='h-16 w-full' />
				</div>
			)}

			{bookingsQuery.data && pendingBookings.length === 0 && (
				<div className='text-muted-foreground flex flex-col items-center gap-2 rounded-lg border border-dashed py-16 text-center'>
					<Icon className='size-8' name='ClipboardCheck' />
					<p className='text-sm'>Nothing waiting on approval.</p>
				</div>
			)}

			{siteGroups.map((siteGroup) => (
				<Card key={siteGroup.siteId}>
					<CardHeader>
						<CardTitle className='flex items-center gap-2'>
							<Icon className='text-muted-foreground' name='MapPin' />
							{siteGroup.label}
						</CardTitle>
					</CardHeader>

					<CardContent className='flex flex-col gap-4'>
						{siteGroup.resourceTypes.map((group) => (
							<div className='flex flex-col gap-2' key={group.resourceTypeId}>
								<div className='flex items-center gap-2 px-1'>
									<p className='text-muted-foreground text-xs font-semibold tracking-wide uppercase'>
										{group.label}
									</p>
									<Badge variant='secondary'>{group.bookings.length}</Badge>
								</div>
								<div className='divide-y rounded-lg border'>
									{group.bookings.map((booking) => (
										<ApprovalQueueRow
											booking={booking}
											key={booking.id}
											now={now}
											onChanged={handleChanged}
											onView={() => setViewingBookingId(booking.id)}
											resourceLabel={resourceLabelsById.get(booking.resourceId) ?? 'Resource'}
										/>
									))}
								</div>
							</div>
						))}
					</CardContent>
				</Card>
			))}

			{viewingBookingId && (
				<BookingDetailsModal
					bookingId={viewingBookingId}
					onChanged={handleChanged}
					onOpenChange={(open) => !open && setViewingBookingId(undefined)}
					open
				/>
			)}
		</div>
	);
}
