import {
	ApiError,
	type Booking,
	type BookingPreview,
	createBookingWithIdempotencyKey,
	type ExtraSelection,
	getGetResourceBookingFormQueryKey,
	getGetResourceHoursQueryKey,
	getListAvailabilityExceptionsQueryKey,
	getListAvailabilityExceptionsQueryOptions,
	getListBookingsQueryKey,
	getListExtrasQueryOptions,
	useAllPages,
	useCancelBooking,
	useCreateBooking,
	useGetResourceBookingForm,
	useGetResourceHours,
	useListResourceTypes,
	usePreviewBooking,
} from '@booking-core/api-client';
import { trackEvent } from '@booking-core/app-kit';
import {
	availabilityExceptionsForResource,
	BookingCreatePanel,
	BookingDetailsPanel,
	BookingExtrasPicker,
	BookingExtrasSummary,
	BookingMonthGrid,
	BookingTimeGrid,
	CalendarToolbar,
	formatBookingMoney,
	getErrorCode,
	getErrorDetail,
	ResourceCardList,
	ResourceTypeCardList,
	type TimeRange,
	toDateKey,
	toLocalDate,
	useBookingCalendarNavigation,
} from '@booking-core/booking-ui';
import { isResourceScoped } from '@booking-core/custom-fields';
import {
	Button,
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
import { useCallback, useEffect, useRef, useState } from 'react';
import { auth } from '@/auth';
import { isOwnBooking } from './is-own-booking';

/** Matches the page's `lg:` breakpoint, so the stacked layout and the Day-only
 * view restriction always switch together. */
const MOBILE_BREAKPOINT = 1024;

type Panel = { mode: 'create'; range: TimeRange } | { mode: 'details'; booking: Booking } | null;

/** Member calendar — pick a resource type then a resource, see every booking on it by Day/Week/Month, book a free slot by dragging on the grid, and cancel a booking of your own. */
export function BookingCalendarPage() {
	const [panel, setPanel] = useState<Panel>(null);
	// The grid's highlight tracks this separately from `panel.range` (which only
	// seeds the create panel once, on a fresh drag) so adjusting the date/time
	// fields there updates the highlight live without resetting the panel.
	const [highlightRange, setHighlightRange] = useState<TimeRange | null>(null);
	const [selectedExtras, setSelectedExtras] = useState<ExtraSelection[]>([]);
	const [review, setReview] = useState<{ hash: string; quote: BookingPreview }>();
	const preview = usePreviewBooking();
	const extrasQuery = useAllPages((cursor) => getListExtrasQueryOptions({ limit: 100, cursor }));
	const previousRequest = useRef('');
	const [createValues, setCreateValues] = useState<Record<string, unknown>>({});
	// Minted once per submit attempt, not per render — reused across retries
	// of the same attempt (so the server's replay path actually applies) and
	// cleared whenever a new one starts (handleSelectRange, handleClearPanel).
	const idempotencyKeyRef = useRef<string | undefined>(undefined);

	// Navigating away (resource/view-mode/day change) only drops the open
	// panel and highlight — unlike a successful submit, it leaves any
	// in-progress custom-field values alone in case the drag was accidental.
	const clearSelection = useCallback(() => {
		setPanel(null);
		setSelectedExtras([]);
		setReview(undefined);
		setHighlightRange(null);
	}, []);

	const handleClearPanel = useCallback(() => {
		clearSelection();
		setCreateValues({});
		idempotencyKeyRef.current = undefined;
	}, [clearSelection]);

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
		siteTimezone,
		siteQuery,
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
		audience: 'member',
		onNavigate: clearSelection,
		resourceTypeId: selectedResourceTypeId,
	});

	const isMobile = useIsMobile(MOBILE_BREAKPOINT);
	// Browser-local, matching `referenceDate`/`handleToday` below rather than
	// the grid's own site-time "today" — the sidebar picker already navigates
	// in the viewer's local calendar days.
	const todayDateKey = toDateKey(new Date());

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
	// The create panel collects values from the member, so it only ever asks
	// for booking-scoped fields — a resource-scoped field (e.g. "has phone
	// charger") is fixed once on the resource itself and must never be asked
	// again at booking time (docs/domain/configuration.md's field scope table).
	const formQuery = useGetResourceBookingForm(selectedResourceId ?? '', {
		query: {
			queryKey: getGetResourceBookingFormQueryKey(selectedResourceId ?? ''),
			enabled: !!selectedResourceId,
			refetchOnMount: 'always',
		},
	});
	const bookingScopedFields = formQuery.data?.fields ?? [];
	// biome-ignore lint/correctness/useExhaustiveDependencies: answers belong to this resource and published form version
	useEffect(() => {
		setCreateValues({});
		setReview(undefined);
	}, [formQuery.data?.versionId, selectedResourceId]);
	const formReady = !!formQuery.data && !formQuery.isFetching && !formQuery.isError;
	// Falls back to the grid/panel's own default (15) until the resource type loads.
	const slotMinutes = selectedResourceType?.availabilityConfig.slotMinutes;
	const bufferMinutes = selectedResourceType?.availabilityConfig.bufferMinutes;
	const availabilityExceptionsQuery = useAllPages((cursor) =>
		getListAvailabilityExceptionsQueryOptions(
			{ limit: 100, cursor },
			{
				query: {
					queryKey: getListAvailabilityExceptionsQueryKey({ limit: 100, cursor }),
					refetchOnMount: 'always',
					refetchOnWindowFocus: 'always',
				},
			},
		),
	);
	const hoursQuery = useGetResourceHours(selectedResourceId ?? '', {
		query: {
			enabled: !!selectedResourceId,
			queryKey: getGetResourceHoursQueryKey(selectedResourceId ?? ''),
			refetchOnMount: 'always',
			refetchOnWindowFocus: 'always',
		},
	});
	const schedulePending =
		availabilityExceptionsQuery.isPending ||
		(!!selectedResource && (hoursQuery.isPending || siteQuery.isPending));
	const scheduleError =
		availabilityExceptionsQuery.errorCode ??
		(hoursQuery.error
			? getErrorCode(hoursQuery.error)
			: siteQuery.error
				? getErrorCode(siteQuery.error)
				: !schedulePending && !availabilityExceptionsQuery.isComplete
					? 'TOO_MANY_EXCEPTIONS'
					: undefined);
	const scheduleReady = !!selectedResource && !schedulePending && !scheduleError;

	const blackoutDates = availabilityExceptionsForResource(
		[...availabilityExceptionsQuery.items],
		selectedResource,
	);

	// Resolves `reference`-type custom field values regardless of which type is selected.
	const referenceOptions: Record<string, { value: string; label: string }[]> = {};
	for (const resource of resources) {
		const existing = referenceOptions[resource.resourceTypeId] ?? [];
		existing.push({ value: resource.id, label: resource.label });
		referenceOptions[resource.resourceTypeId] = existing;
	}

	const queryClient = useQueryClient();
	const createBooking = useCreateBooking({
		mutation: {
			mutationFn: ({ data }) => {
				if (!idempotencyKeyRef.current || previousRequest.current !== JSON.stringify(data)) {
					previousRequest.current = JSON.stringify(data);
					idempotencyKeyRef.current = crypto.randomUUID();
				}
				return createBookingWithIdempotencyKey(data, idempotencyKeyRef.current);
			},
		},
	});
	const cancelBooking = useCancelBooking();
	const bookingError: unknown = createBooking.error ?? preview.error;
	const formFieldErrors = Object.fromEntries(
		(bookingError instanceof ApiError
			? ((bookingError.body as { errors?: { field: string; message: string }[] }).errors ?? [])
			: []
		)
			.filter((error) => error.field.startsWith('customFieldValues.'))
			.map((error) => [error.field.slice('customFieldValues.'.length), error.message]),
	);

	useEffect(() => {
		trackEvent('booking_calendar_viewed');
	}, []);

	// Invalidates every cached bookings list, not just the one backing the
	// current view — Day/Week and Month each query a different date range, so
	// a plain refetch of the active query would leave the others' cached pages
	// stale until their own staleTime (app-kit's queryClient.ts) elapses.
	const invalidateBookings = useCallback(() => {
		queryClient.invalidateQueries({ queryKey: getListBookingsQueryKey() });
	}, [queryClient]);

	const handleSelectRange = (range: TimeRange) => {
		setPanel({ mode: 'create', range });
		setHighlightRange(range);
		idempotencyKeyRef.current = undefined;
	};

	const handleSelectBooking = (booking: Booking) => {
		setPanel({ mode: 'details', booking });
		setHighlightRange(null);
	};

	const handleRangeChange = useCallback((range: TimeRange) => {
		setHighlightRange(range);
	}, []);

	const offeredExtras = extrasQuery.items.filter(
		(extra) => extra.active && selectedResource?.extraIds?.includes(extra.id),
	);
	const bookingRequest = (range: TimeRange) => ({
		resourceId: selectedResourceId ?? '',
		start: range.start,
		end: range.end,
		customFieldValues: createValues,
		expectedFormVersionId: formQuery.data?.versionId ?? null,
		extras: selectedExtras,
	});
	const reviewCurrent =
		review && highlightRange && review.hash === JSON.stringify(bookingRequest(highlightRange));
	const handleCreateSubmit = (range: TimeRange) => {
		if (
			!selectedResourceId ||
			!formReady ||
			!scheduleReady ||
			extrasQuery.isPending ||
			!extrasQuery.isComplete
		)
			return;
		const request = bookingRequest(range);
		const hash = JSON.stringify(request);
		if (review?.hash !== hash || !review.quote.allowed) {
			preview.mutate({ data: request }, { onSuccess: (quote) => setReview({ hash, quote }) });
			return;
		}

		createBooking.mutate(
			{
				data: { ...request, expectedTotalMinor: review.quote.price.amountMinor },
			},
			{
				onError: () => setReview(undefined),
				onSuccess: () => {
					const durationMinutes =
						(new Date(range.end).getTime() - new Date(range.start).getTime()) / 60_000;
					trackEvent('booking_submitted', {
						resourceTypeId: selectedResource?.resourceTypeId,
						durationMinutes,
					});
					handleClearPanel();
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
					trackEvent('booking_cancelled', { resourceTypeId: updated.resourceTypeId });
					setPanel({ mode: 'details', booking: updated });
					invalidateBookings();
				},
			},
		);
	};

	const detailsError = cancelBooking.error ? (
		<p className='text-destructive text-sm'>
			Couldn't update the booking ({getErrorCode(cancelBooking.error)}).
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
		<div className='flex w-full flex-col gap-4 p-6 lg:h-[calc(100svh-6rem)] lg:flex-row lg:overflow-hidden'>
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
						{isLoading || schedulePending ? (
							<Skeleton className='h-full w-full' />
						) : !selectedResource ? (
							<div className='flex h-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed text-center'>
								<Icon className='text-muted-foreground size-8' name='DoorClosed' />
								<p className='font-medium'>No resources available</p>
								<p className='text-muted-foreground text-sm'>Check back once one's set up.</p>
							</div>
						) : scheduleError ? (
							<div className='flex h-full items-center justify-center rounded-xl border border-dashed p-6 text-center'>
								<p className='text-destructive text-sm'>
									Couldn't load the complete opening schedule ({scheduleError}).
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
								bufferMinutes={bufferMinutes}
								days={visibleDays}
								minSelectionMinutes={slotMinutes}
								onSelectBooking={handleSelectBooking}
								onSelectRange={handleSelectRange}
								selectedBookingId={panel?.mode === 'details' ? panel.booking.id : undefined}
								selectedRange={highlightRange}
								siteOffset={siteOffset}
								snapMinutes={slotMinutes}
							/>
						)}
					</CardContent>
				</Card>
			</div>

			<div className='contents lg:flex lg:h-full lg:w-80 lg:shrink-0 lg:flex-col lg:gap-4 lg:overflow-y-auto'>
				<Card className='order-2 shrink-0 lg:order-none'>
					<CardContent className='px-2'>
						<Calendar
							disabled={(date) => toDateKey(date) < todayDateKey}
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
						{panel?.mode === 'create' && !scheduleReady ? (
							<p
								className={
									scheduleError ? 'text-destructive text-sm' : 'text-muted-foreground text-sm'
								}
							>
								{scheduleError
									? `Couldn't load the complete opening schedule (${scheduleError}).`
									: 'Loading opening schedule…'}
							</p>
						) : panel?.mode === 'create' ? (
							<BookingCreatePanel
								weeklyHours={hoursQuery.data?.weekly}
								siteTimezone={siteTimezone}
								blackoutDates={blackoutDates}
								bookingsByDay={bookingsByDay}
								error={
									createBooking.error ? (
										<p className='text-destructive text-sm'>
											{getErrorDetail(createBooking.error) ??
												`Couldn't book this slot (${getErrorCode(createBooking.error)}).`}
										</p>
									) : undefined
								}
								fields={bookingScopedFields}
								questionTitle={formQuery.data?.name}
								questionDescription={formQuery.data?.description}
								fieldErrors={formFieldErrors}
								referenceOptions={referenceOptions}
								initialRange={panel.range}
								isSubmitting={createBooking.isPending || preview.isPending}
								submitDisabled={
									!formReady ||
									extrasQuery.isPending ||
									!!extrasQuery.errorCode ||
									!extrasQuery.isComplete
								}
								submitLabel={
									reviewCurrent && review.quote.allowed ? 'Confirm booking' : 'Review booking'
								}
								onRangeChange={handleRangeChange}
								onSubmit={handleCreateSubmit}
								onValuesChange={setCreateValues}
								siteOffset={siteOffset}
								stepMinutes={slotMinutes}
								values={createValues}
							>
								{!formReady && (
									<p role='status'>
										{' '}
										{formQuery.isError
											? 'Could not load booking questions.'
											: 'Loading booking questions…'}{' '}
									</p>
								)}{' '}
								{(formQuery.isError ||
									getErrorCode(preview.error) === 'STALE_VERSION' ||
									getErrorCode(createBooking.error) === 'STALE_VERSION') && (
									<Button
										variant='outline'
										onClick={() => {
											void formQuery.refetch();
											preview.reset();
											createBooking.reset();
										}}
									>
										Reload booking questions
									</Button>
								)}
								<BookingExtrasPicker
									extras={offeredExtras}
									value={selectedExtras}
									onChange={setSelectedExtras}
								/>
								{extrasQuery.isPending && <p>Loading extras…</p>}
								{(extrasQuery.errorCode || (!extrasQuery.isPending && !extrasQuery.isComplete)) && (
									<p className='text-destructive'>
										Could not load available extras. Please try again.
									</p>
								)}
								{preview.error && (
									<p className='text-destructive'>
										{getErrorDetail(preview.error) ??
											'Could not review this booking. An extra may be unavailable.'}
									</p>
								)}
								{reviewCurrent && (
									<div className='space-y-2 rounded border p-3'>
										<BookingExtrasSummary extras={review.quote.extras ?? []} />
										<p className='font-semibold'>
											Total:{' '}
											{formatBookingMoney(
												review.quote.price.amountMinor,
												review.quote.price.currency,
											)}
										</p>
										{!review.quote.allowed && (
											<p className='text-destructive'>
												{review.quote.reasons?.map((reason) => reason.message).join(' ') ||
													'The selected time or equipment is unavailable.'}
											</p>
										)}
									</div>
								)}
							</BookingCreatePanel>
						) : panel?.mode === 'details' ? (
							<BookingDetailsPanel
								booking={panel.booking}
								error={detailsError}
								fields={fields}
								isCancelling={cancelBooking.isPending}
								onCancel={
									isOwnBooking(panel.booking, auth.currentMemberId())
										? () => handleCancel(panel.booking)
										: undefined
								}
								resourceLabel={selectedResource?.label}
							/>
						) : (
							<div className='flex flex-col items-center gap-2 rounded-xl border border-dashed px-6 py-16 text-center'>
								<Icon className='text-muted-foreground size-8' name='CalendarPlus' />
								<p className='text-muted-foreground text-sm'>
									Drag on the calendar to book a time, or click a booking to see its details.
								</p>
							</div>
						)}
					</CardContent>
				</Card>
			</div>
		</div>
	);
}
