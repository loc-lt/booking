import {
	type Booking,
	getGetResourceHoursQueryKey,
	getGetUpcomingBookingSummaryQueryKey,
	getListAvailabilityExceptionsQueryOptions,
	getListBookingsQueryKey,
	useApproveBooking,
	useCancelBooking,
	useCheckInBooking,
	useGetResourceHours,
	useGetUpcomingBookingSummary,
	useListResourceTypes,
	useListSites,
	useRejectBooking,
} from '@booking-core/api-client';
import { trackEvent } from '@booking-core/app-kit';
import {
	availabilityExceptionsForResource,
	BookingDetailsPanel,
	BookingMonthGrid,
	BookingTimeGrid,
	CalendarToolbar,
	getErrorCode,
	toDateKey,
	toLocalDate,
	useBookingCalendarNavigation,
} from '@booking-core/booking-ui';
import {
	Calendar,
	Card,
	CardContent,
	CardHeader,
	Icon,
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
	Skeleton,
	useIsMobile,
} from '@booking-core/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ResourceTreeSidebar } from '@/components/resources/resource-tree-sidebar';
import { useAllPages } from '@/features/scope-workspace';
import {
	buildUpcomingBookingBadges,
	closestUpcomingBookingSelection,
} from './upcoming-booking-selection';

/** Matches the page's `lg:` breakpoint, so the stacked layout and the Day-only
 * view restriction always switch together. */
const MOBILE_BREAKPOINT = 1024;
const NO_BADGES = new Map<string, number>();

/** Operator calendar — pick a resource type, then a resource, and browse its bookings by Day/Week/Month; view-only, with cancel, check-in, approve and reject from a booking's details. */
export function BookingCalendarPage() {
	const [selectedBooking, setSelectedBooking] = useState<Booking>();
	const [initialScrollStart, setInitialScrollStart] = useState<string>();

	const resourceTypesQuery = useListResourceTypes();
	const resourceTypes = resourceTypesQuery.data?.data ?? [];
	const availabilityExceptionsQuery = useAllPages((cursor) =>
		getListAvailabilityExceptionsQueryOptions({ limit: 100, cursor }),
	);
	const upcomingSummaryQuery = useGetUpcomingBookingSummary();
	const sitesQuery = useListSites({ limit: 100 });
	const activeSites = (sitesQuery.data?.data ?? []).filter((site) => site.status === 'active');
	const [requestedSiteId, setRequestedSiteId] = useState<string>();
	const selectedSiteId = activeSites.some((site) => site.id === requestedSiteId)
		? requestedSiteId
		: activeSites[0]?.id;

	const {
		bookingsByDay,
		fields,
		isLoading,
		resources,
		resourcesQuery,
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
		audience: 'console',
		autoSelectFirstResource: false,
		onNavigate: () => setSelectedBooking(undefined),
		siteId: selectedSiteId ?? '',
	});

	const hoursQuery = useGetResourceHours(selectedResourceId ?? '', {
		query: {
			enabled: !!selectedResourceId,
			// Site edits can change inherited hours without touching the resource cache.
			refetchOnMount: 'always',
			queryKey: getGetResourceHoursQueryKey(selectedResourceId ?? ''),
		},
	});
	const siteTimezone = activeSites.find((site) => site.id === selectedSiteId)?.timezone;
	const isMobile = useIsMobile(MOBILE_BREAKPOINT);
	const blackoutDates = availabilityExceptionsForResource(
		[...availabilityExceptionsQuery.items],
		selectedResource,
	);

	// Week needs more width than a phone has, and Month's day cells are too
	// cramped to read on a small screen — mobile sticks to Day only.
	useEffect(() => {
		if (isMobile && viewMode !== 'day') {
			handleViewModeChange('day');
		}
	}, [isMobile, viewMode, handleViewModeChange]);

	const resourcesByTypeId = useMemo(() => {
		const groups = new Map<string, typeof resources>();
		for (const resourceType of resourceTypes) groups.set(resourceType.id, []);
		for (const resource of resources) {
			const group = groups.get(resource.resourceTypeId);
			if (group) group.push(resource);
		}
		return groups;
	}, [resourceTypes, resources]);
	const upcomingBadges = useMemo(
		() => buildUpcomingBookingBadges(resourceTypes, resources, upcomingSummaryQuery.data),
		[resourceTypes, resources, upcomingSummaryQuery.data],
	);
	const didChooseInitialResource = useRef(false);
	const initialResourceSiteId = useRef(selectedSiteId);
	useEffect(() => {
		if (initialResourceSiteId.current === selectedSiteId) return;
		initialResourceSiteId.current = selectedSiteId;
		didChooseInitialResource.current = false;
		setSelectedBooking(undefined);
		setInitialScrollStart(undefined);
	}, [selectedSiteId]);
	useEffect(() => {
		if (
			didChooseInitialResource.current ||
			upcomingSummaryQuery.isPending ||
			upcomingSummaryQuery.isError ||
			resources.length === 0
		) {
			return;
		}
		didChooseInitialResource.current = true;
		const selection = closestUpcomingBookingSelection(resources, upcomingSummaryQuery.data);
		if (selection) {
			handleResourceChange(selection.resourceId);
			setReferenceDate(selection.referenceDate);
			setInitialScrollStart(selection.bookingStart);
		}
	}, [
		handleResourceChange,
		resources,
		setReferenceDate,
		upcomingSummaryQuery.data,
		upcomingSummaryQuery.isError,
		upcomingSummaryQuery.isPending,
	]);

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
		queryClient.invalidateQueries({ queryKey: getGetUpcomingBookingSummaryQueryKey() });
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
			<ResourceTreeSidebar
				badgeLabel={(count) => `${count} upcoming ${count === 1 ? 'booking' : 'bookings'}`}
				className='shrink-0 lg:h-full lg:w-80'
				errorMessage={
					resourceTypesQuery.error
						? `Couldn't load resource types (${getErrorCode(resourceTypesQuery.error)}).`
						: resourcesQuery.error
							? `Couldn't load resources (${getErrorCode(resourcesQuery.error)}).`
							: undefined
				}
				isLoading={
					sitesQuery.isPending ||
					resourceTypesQuery.isPending ||
					resourcesQuery.isPending ||
					upcomingSummaryQuery.isPending
				}
				onSelectResource={(_resourceTypeId, resourceId) => handleResourceChange(resourceId)}
				resourceBadges={upcomingSummaryQuery.isError ? NO_BADGES : upcomingBadges.resources}
				resourceTypeBadges={upcomingSummaryQuery.isError ? NO_BADGES : upcomingBadges.resourceTypes}
				resourceTypes={resourceTypes}
				resourcesByTypeId={resourcesByTypeId}
				selectedResourceId={selectedResourceId}
				siteSelector={
					<Select
						disabled={sitesQuery.isPending || activeSites.length === 0}
						onValueChange={(value) => {
							if (!value || value === selectedSiteId) return;
							setRequestedSiteId(value);
							trackEvent('site_context_selected', { siteId: value, screen: 'booking_calendar' });
						}}
						value={selectedSiteId ?? ''}
					>
						<SelectTrigger aria-label='Site' className='w-full'>
							<SelectValue placeholder='No active sites' />
						</SelectTrigger>
						<SelectContent>
							{activeSites.map((site) => (
								<SelectItem key={site.id} value={site.id}>
									{site.name}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
				}
				warningMessage={
					upcomingSummaryQuery.error
						? `Couldn't load upcoming booking totals (${getErrorCode(upcomingSummaryQuery.error)}).`
						: undefined
				}
			/>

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
						{isLoading ||
						(upcomingSummaryQuery.isPending && !selectedResource) ||
						(selectedResource &&
							(availabilityExceptionsQuery.isPending || hoursQuery.isPending)) ? (
							<Skeleton className='h-full w-full' />
						) : activeSites.length === 0 ? (
							<div className='flex h-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed text-center'>
								<Icon className='text-muted-foreground size-8' name='MapPinOff' />
								<p className='font-medium'>No active sites</p>
								<p className='text-muted-foreground text-sm'>Reopen a site to view its calendar.</p>
							</div>
						) : resources.length === 0 ? (
							<div className='flex h-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed text-center'>
								<Icon className='text-muted-foreground size-8' name='DoorClosed' />
								<p className='font-medium'>No resources yet</p>
								<p className='text-muted-foreground text-sm'>
									Add a resource under Resource types to start booking it.
								</p>
							</div>
						) : !selectedResource ? (
							<div className='flex h-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed text-center'>
								<Icon className='text-muted-foreground size-8' name='CalendarSearch' />
								<p className='font-medium'>Select a resource</p>
								<p className='text-muted-foreground text-sm'>
									Choose a resource from the hierarchy to view its bookings.
								</p>
							</div>
						) : availabilityExceptionsQuery.errorCode ||
							!availabilityExceptionsQuery.isComplete ||
							hoursQuery.error ? (
							<div className='flex h-full items-center justify-center rounded-xl border border-dashed p-6 text-center'>
								<p className='text-destructive text-sm'>
									Couldn't load the complete opening schedule (
									{availabilityExceptionsQuery.errorCode ??
										(hoursQuery.error ? getErrorCode(hoursQuery.error) : 'TOO_MANY_EXCEPTIONS')}
									).
								</p>
							</div>
						) : viewMode === 'month' ? (
							<BookingMonthGrid
								blackoutDates={blackoutDates}
								weeklyHours={hoursQuery.data?.weekly}
								siteTimezone={siteTimezone}
								bookingsByDay={bookingsByDay}
								onNavigateMonth={handleNavigate}
								onSelectBooking={handleSelectBooking}
								onSelectDay={handleSelectDay}
								referenceDate={referenceDate}
								siteOffset={siteOffset}
							/>
						) : (
							<BookingTimeGrid
								weeklyHours={hoursQuery.data?.weekly}
								siteTimezone={siteTimezone}
								blackoutDates={blackoutDates}
								bookingsByDay={bookingsByDay}
								days={visibleDays}
								onScrollToTime={() => setInitialScrollStart(undefined)}
								onSelectBooking={handleSelectBooking}
								onSelectRange={() => {}}
								readOnly
								scrollToTime={initialScrollStart}
								scrollToTimeOffsetMinutes={60}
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
