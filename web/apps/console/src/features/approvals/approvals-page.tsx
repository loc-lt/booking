import {
	ApiError,
	getListBookingsQueryKey,
	type ResourceType,
	useListBookings,
	useListResources,
	useListResourceTypes,
	useListSites,
} from '@booking-core/api-client';
import { Card, CardContent, Icon, Skeleton } from '@booking-core/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ApprovalDetailPanel } from './approval-detail-panel';
import { ApprovalResourceGroup } from './approval-resource-group';
import { groupBookingsBySite, resolveSelectedBooking } from './group-pending-bookings';

export function ApprovalsPage() {
	const [selectedBookingId, setSelectedBookingId] = useState<string>();
	const queryClient = useQueryClient();
	const bookingsQuery = useListBookings({ status: 'pending_approval' });
	const resourcesQuery = useListResources();
	const resourceTypesQuery = useListResourceTypes();
	const sitesQuery = useListSites({ limit: 100 });

	const resourceLabelsById = new Map(
		(resourcesQuery.data?.data ?? []).map((resource) => [resource.id, resource.label]),
	);
	const resourceTypesById = new Map<string, ResourceType>(
		(resourceTypesQuery.data?.data ?? []).map((type) => [type.id, type]),
	);
	const siteLabelsById = new Map((sitesQuery.data?.data ?? []).map((site) => [site.id, site.name]));

	const pendingBookings = bookingsQuery.data?.data ?? [];
	const selectedBooking = resolveSelectedBooking(pendingBookings, selectedBookingId);
	const siteGroups = groupBookingsBySite(pendingBookings, siteLabelsById, resourceTypesById);

	function handleChanged() {
		queryClient.invalidateQueries({
			queryKey: getListBookingsQueryKey({ status: 'pending_approval' }),
		});
	}

	return (
		<div className='flex flex-col gap-4 lg:h-[calc(100svh-6rem)] lg:flex-row'>
			<div className='flex w-full shrink-0 flex-col gap-4 lg:w-96'>
				<h1 className='px-1 text-xl font-semibold'>Approvals</h1>

				{(bookingsQuery.error || sitesQuery.error) && (
					<p className='text-destructive px-1 text-sm'>
						Couldn't load approvals (
						{bookingsQuery.error instanceof ApiError ? bookingsQuery.error.code : 'UNKNOWN_ERROR'}
						).
					</p>
				)}

				<Card className='min-h-0 flex-1 overflow-y-auto'>
					<CardContent className='flex flex-col gap-4'>
						{(bookingsQuery.isPending || sitesQuery.isPending) && (
							<div className='flex flex-col gap-2'>
								<Skeleton className='h-16 w-full' />
								<Skeleton className='h-16 w-full' />
							</div>
						)}

						{bookingsQuery.data && pendingBookings.length === 0 && (
							<p className='text-muted-foreground text-sm'>Nothing waiting on approval.</p>
						)}

						{siteGroups.map((siteGroup) => (
							<section className='flex flex-col gap-3' key={siteGroup.siteId}>
								<div className='flex items-center gap-2 border-b pb-2'>
									<Icon className='text-muted-foreground' name='MapPin' />
									<h2 className='text-sm font-semibold'>{siteGroup.label}</h2>
								</div>
								{siteGroup.resourceTypes.map((group) => (
									<ApprovalResourceGroup
										bookings={group.bookings}
										key={group.resourceTypeId}
										label={group.label}
										onSelect={setSelectedBookingId}
										resourceLabelsById={resourceLabelsById}
										selectedBookingId={selectedBooking?.id}
									/>
								))}
							</section>
						))}
					</CardContent>
				</Card>
			</div>

			<div className='min-h-0 min-w-0 flex-1'>
				<Card className='h-full'>
					<CardContent className='h-full overflow-y-auto'>
						{selectedBooking ? (
							<ApprovalDetailPanel
								booking={selectedBooking}
								fields={resourceTypesById.get(selectedBooking.resourceTypeId)?.fields ?? []}
								onChanged={handleChanged}
								resourceLabel={resourceLabelsById.get(selectedBooking.resourceId) ?? 'Resource'}
							/>
						) : (
							<div className='flex h-full flex-col items-center justify-center gap-2 text-center'>
								<Icon className='text-muted-foreground size-8' name='ClipboardCheck' />
								<p className='text-muted-foreground text-sm'>
									Select a booking on the left to review it.
								</p>
							</div>
						)}
					</CardContent>
				</Card>
			</div>
		</div>
	);
}
