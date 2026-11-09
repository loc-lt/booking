import {
	getGetResourceTypeQueryKey,
	getGetSiteQueryKey,
	getListBookingsQueryKey,
	useGetResourceType,
	useGetSite,
	useListBookings,
	useListResources,
} from '@booking-core/api-client';
import { keepPreviousData } from '@tanstack/react-query';
import { useMemo } from 'react';
import { getQueryRange, groupBookingsByDay } from './booking-calendar-range';
import { isBlockingBooking } from './booking-occupancy';
import type { CalendarViewMode } from './calendar-navigation';

const DEFAULT_SITE_OFFSET = '+00:00';

export function useBookingCalendarData(
	resourceId: string | undefined,
	referenceDate: string,
	viewMode: CalendarViewMode,
) {
	const resourcesQuery = useListResources();
	const resources = resourcesQuery.data?.data ?? [];
	const selectedResource = resources.find((resource) => resource.id === resourceId);

	const resourceTypeId = selectedResource?.resourceTypeId ?? '';
	const resourceTypeQuery = useGetResourceType(resourceTypeId, {
		query: { enabled: !!selectedResource, queryKey: getGetResourceTypeQueryKey(resourceTypeId) },
	});
	const fields = resourceTypeQuery.data?.fields ?? [];

	// Falls back to the first resource's site while nothing's selected yet, so
	// the grid can still resolve an offset before a resource is picked.
	const siteId = selectedResource?.siteId ?? resources[0]?.siteId ?? '';
	const siteQuery = useGetSite(siteId, {
		query: { enabled: !!siteId, queryKey: getGetSiteQueryKey(siteId) },
	});
	// Every booking/availability timestamp is written in the site's own real
	// offset (see site-time.ts) — fetched here, once, so console and member
	// always agree on it instead of each assuming a timezone of their own.
	// `currentOffset` is derived from the site's IANA `timezone`; it changes
	// across daylight saving boundaries, unlike the old fixed-offset field.
	const siteOffset = siteQuery.data?.currentOffset ?? DEFAULT_SITE_OFFSET;

	const { from, to } = getQueryRange(referenceDate, viewMode, siteOffset);
	const bookingsParams = { resourceId, from, to };
	const bookingsQuery = useListBookings(bookingsParams, {
		query: {
			enabled: !!resourceId,
			placeholderData: keepPreviousData,
			queryKey: getListBookingsQueryKey(bookingsParams),
		},
	});
	// Cancelled/rejected/expired/no-show bookings left their slot free — a new
	// booking can occupy the same range, so showing both would overlap on the
	// grid. Only bookings still holding their slot are worth rendering here.
	const bookingsByDay = useMemo(
		() => groupBookingsByDay((bookingsQuery.data?.data ?? []).filter(isBlockingBooking)),
		[bookingsQuery.data],
	);

	return {
		bookingsByDay,
		bookingsQuery,
		fields,
		isLoading: resourcesQuery.isPending || (!!resourceId && bookingsQuery.isPending),
		resources,
		resourcesQuery,
		selectedResource,
		siteOffset,
	};
}
