import {
	type Booking,
	getListBookingsQueryKey,
	useApproveBooking,
	useCancelBooking,
	useCheckInBooking,
	useListResourceTypes,
	useRejectBooking,
} from '@booking-core/api-client';
import {
	BookingDetailsPanel,
	BookingMonthGrid,
	BookingTimeGrid,
	CalendarToolbar,
	getErrorCode,
	ResourceCardList,
	ResourceTypeCardList,
	toDateKey,
	toLocalDate,
	useBookingCalendarNavigation,
} from '@booking-core/booking-ui';
import { isResourceScoped } from '@booking-core/custom-fields';
import {
	Calendar,
	Card,
	CardContent,
	CardHeader,
	CardTitle,
	Icon,
	Skeleton,
	useIsMobile,
} from '@booking-core/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useState } from 'react';

/** Matches the page's `lg:` breakpoint, so the stacked layout and the Day-only
 * view restriction always switch together. */
const MOBILE_BREAKPOINT = 1024;

/** Operator calendar — pick a resource type, then a resource, and browse its bookings by Day/Week/Month; view-only, with cancel, check-in, approve and reject from a booking's details. */
export function BookingCalendarPage() {
	const [selectedBooking, setSelectedBooking] = useState<Booking>();

	const resourceTypesQuery = useListResourceTypes();
	const resourceTypes = resourceTypesQuery.data?.data ?? [];
	const [selectedResourceTypeId, setSelectedResourceTypeId] = useState<string>();

	// Pick the first resource type once the list loads, if nothing's selected yet —
	// same reasoning as the resource auto-select in useBookingCalendarNavigation.
	useEffect(() => {
		if (!selectedResourceTypeId && resourceTypes.length > 0) {
			setSelectedResourceTypeId(resourceTypes[0]?.id);
		}
	}, [resourceTypes, selectedResourceTypeId]);

	const {
		bookingsByDay,
		fields,
		isLoading,
		resources,
		selectedResource,
		selectedResourceId,
		siteOffset,
		viewMode,
		referenceDate,
		setReferenceDate,
		visibleDays,
		toolbarTitle,
		handleResourceChange,
		handleViewModeChange,
		handleSelectDay,
		handleNavigate,
		handleToday,
	} = useBookingCalendarNavigation({
		onNavigate: () => setSelectedBooking(undefined),
		resourceTypeId: selectedResourceTypeId,
	});

	const isMobile = useIsMobile(MOBILE_BREAKPOINT);

	// Week needs more width than a phone has, and Month's day cells are too
	// cramped to read on a small screen — mobile sticks to Day only.
	useEffect(() => {
		if (isMobile && viewMode !== 'day') {
			handleViewModeChange('day');
		}
	}, [isMobile, viewMode, handleViewModeChange]);

	const resourcesOfSelectedType = resources.filter(
		(resource) => resource.resourceTypeId === selectedResourceTypeId,
	);
	const selectedResourceType = resourceTypes.find((type) => type.id === selectedResourceTypeId);
	const resourceScopedFields = selectedResourceType?.fields.filter(isResourceScoped) ?? [];

	// Resolves `reference`-type custom field values regardless of which type is selected.
	const referenceOptions: Record<string, { value: string; label: string }[]> = {};
	for (const resource of resources) {
		const existing = referenceOptions[resource.resourceTypeId] ?? [];
		existing.push({ value: resource.id, label: resource.label });
		referenceOptions[resource.resourceTypeId] = existing;
	}

	const queryClient = useQueryClient();
	const cancelBooking = useCancelBooking();
	const checkInBooking = useCheckInBooking();
	const approveBooking = useApproveBooking();
	const rejectBooking = useRejectBooking();

	// Invalidates every cached bookings list, not just the one backing the
	// current view — Day/Week and Month each query a different date range
	// (see bookingCalendarRange.ts), so a plain refetch of the active query
	// would leave the others' cached pages stale until their own staleTime
	// (app-kit's queryClient.ts) elapses or the page is reloaded.
	const invalidateBookings = useCallback(() => {
		queryClient.invalidateQueries({ queryKey: getListBookingsQueryKey() });
	}, [queryClient]);

	const handleSelectBooking = (booking: Booking) => {
		setSelectedBooking(booking);
	};

	const handleCheckIn = (booking: Booking) => {
		checkInBooking.mutate(
			{ bookingId: booking.id },
			{
				onSuccess: (updated) => {
					setSelectedBooking(updated);
					invalidateBookings();
				},
			},
		);
	};

	const handleCancel = (booking: Booking) => {
		cancelBooking.mutate(
			{ bookingId: booking.id },
			{
				onSuccess: (updated) => {
					setSelectedBooking(updated);
					invalidateBookings();
				},
			},
		);
	};

	const handleApprove = (booking: Booking) => {
		approveBooking.mutate(
			{ bookingId: booking.id },
			{
				onSuccess: (updated) => {
					setSelectedBooking(updated);
					invalidateBookings();
				},
			},
		);
	};

	const handleReject = (booking: Booking, reason: string) => {
		rejectBooking.mutate(
			{ bookingId: booking.id, data: { reason } },
			{
				onSuccess: (updated) => {
					setSelectedBooking(updated);
					invalidateBookings();
				},
			},
		);
	};

	const detailsError =
		cancelBooking.error || checkInBooking.error || approveBooking.error || rejectBooking.error ? (
			<p className='text-destructive text-sm'>
				Couldn't update the booking (
				{getErrorCode(
					cancelBooking.error ??
						checkInBooking.error ??
						approveBooking.error ??
						rejectBooking.error,
				)}
				).
			</p>
		) : undefined;

	const gridTitle = selectedResource ? (
		<>
			{selectedResource.label}
			<span className='text-muted-foreground ml-2 text-base font-normal'>{toolbarTitle}</span>
		</>
	) : (
		toolbarTitle
	);

	return (
		<div className='flex w-full flex-col gap-4 lg:h-[calc(100svh-6rem)] lg:flex-row lg:overflow-hidden'>
			<div className='flex w-full shrink-0 flex-col gap-4 lg:h-full lg:min-h-0 lg:w-72 lg:overflow-y-auto'>
				<Card className='shrink-0 lg:h-[30%]'>
					<CardHeader className='shrink-0'>
						<CardTitle>Resource type</CardTitle>
					</CardHeader>
					<CardContent className='lg:min-h-0 lg:flex-1 lg:overflow-y-auto'>
						{resourceTypesQuery.isPending ? (
							<Skeleton className='h-24 w-full' />
						) : resourceTypesQuery.error ? (
							<p className='text-destructive text-sm'>
								Couldn't load resource types ({getErrorCode(resourceTypesQuery.error)}).
							</p>
						) : (
							<ResourceTypeCardList
								onValueChange={setSelectedResourceTypeId}
								resourceTypes={resourceTypes}
								resources={resources}
								value={selectedResourceTypeId}
							/>
						)}
					</CardContent>
				</Card>

				<Card className='shrink-0 lg:min-h-0 lg:flex-1'>
					<CardHeader className='shrink-0'>
						<CardTitle>Resource</CardTitle>
					</CardHeader>
					<CardContent className='lg:min-h-0 lg:flex-1 lg:overflow-y-auto'>
						<ResourceCardList
							disabled={resourcesOfSelectedType.length === 0}
							fields={resourceScopedFields}
							onValueChange={handleResourceChange}
							referenceOptions={referenceOptions}
							resources={resourcesOfSelectedType}
							value={selectedResourceId}
						/>
					</CardContent>
				</Card>
			</div>

			<div className='order-3 flex min-h-0 min-w-0 flex-1 flex-col lg:order-none'>
				<Card className='min-h-0 flex-1'>
					<CardHeader className='shrink-0'>
						<CalendarToolbar
							availableViewModes={isMobile ? ['day'] : undefined}
							onNext={() => handleNavigate(1)}
							onPrevious={() => handleNavigate(-1)}
							onToday={handleToday}
							onViewModeChange={handleViewModeChange}
							title={gridTitle}
							viewMode={viewMode}
						/>
					</CardHeader>
					<CardContent className='flex min-h-0 flex-1 flex-col'>
						{isLoading ? (
							<Skeleton className='h-full w-full' />
						) : resources.length === 0 ? (
							<div className='flex h-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed text-center'>
								<Icon className='text-muted-foreground size-8' name='DoorClosed' />
								<p className='font-medium'>No resources yet</p>
								<p className='text-muted-foreground text-sm'>
									Add a resource under Resource types to start booking it.
								</p>
							</div>
						) : viewMode === 'month' ? (
							<BookingMonthGrid
								bookingsByDay={bookingsByDay}
								onNavigateMonth={handleNavigate}
								onSelectBooking={handleSelectBooking}
								onSelectDay={handleSelectDay}
								referenceDate={referenceDate}
								siteOffset={siteOffset}
							/>
						) : (
							<BookingTimeGrid
								bookingsByDay={bookingsByDay}
								days={visibleDays}
								onSelectBooking={handleSelectBooking}
								onSelectRange={() => {}}
								readOnly
								selectedBookingId={selectedBooking?.id}
								siteOffset={siteOffset}
							/>
						)}
					</CardContent>
				</Card>
			</div>

			<div className='contents lg:flex lg:h-full lg:w-80 lg:shrink-0 lg:flex-col lg:gap-4 lg:overflow-y-auto'>
				<Card className='order-2 shrink-0 lg:order-none'>
					<CardContent className='px-2'>
						<Calendar
							fullWidth
							highlightCurrentWeek
							mode='single'
							month={toLocalDate(referenceDate)}
							onMonthChange={(date) => setReferenceDate(toDateKey(date))}
							onSelect={(date) => date && setReferenceDate(toDateKey(date))}
							selected={toLocalDate(referenceDate)}
						/>
					</CardContent>
				</Card>

				<Card className='order-4 shrink-0 lg:order-none'>
					<CardContent>
						{selectedBooking ? (
							<BookingDetailsPanel
								booking={selectedBooking}
								error={detailsError}
								fields={fields}
								isApproving={approveBooking.isPending}
								isCancelling={cancelBooking.isPending}
								isCheckingIn={checkInBooking.isPending}
								isRejecting={rejectBooking.isPending}
								onApprove={() => handleApprove(selectedBooking)}
								onCancel={() => handleCancel(selectedBooking)}
								onCheckIn={() => handleCheckIn(selectedBooking)}
								onReject={(reason) => handleReject(selectedBooking, reason)}
								resourceLabel={selectedResource?.label}
							/>
						) : (
							<div className='flex flex-col items-center gap-2 rounded-xl border border-dashed px-6 py-16 text-center'>
								<Icon className='text-muted-foreground size-8' name='CalendarPlus' />
								<p className='text-muted-foreground text-sm'>
									Click an existing booking to see its details.
								</p>
							</div>
						)}
					</CardContent>
				</Card>
			</div>
		</div>
	);
}
