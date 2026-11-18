import {
	getGetResourceTypeQueryKey,
	getGetSiteQueryKey,
	getListBookingsQueryKey,
	getListResourcesQueryKey,
	useGetResourceType,
	useGetSite,
	useListBookings,
	useListResources,
} from '@booking-core/api-client';
import { keepPreviousData } from '@tanstack/react-query';
import { useMemo } from 'react';
import { getQueryRange, groupBookingsByDay } from './booking-calendar-range';
import { isConsoleCalendarBooking, isMemberCalendarBooking } from './booking-calendar-visibility';
import type { CalendarViewMode } from './calendar-navigation';

const DEFAULT_SITE_OFFSET = '+00:00';

export interface UseBookingCalendarDataOptions {
	/** Controls both retrieval of terminal outcomes and the statuses visible in the grid. */
	audience?: 'console' | 'member';
	/** Limits the resource hierarchy to one site; resource types remain tenant-wide. */
	siteId?: string;
}

export function useBookingCalendarData(
	resourceId: string | undefined,
	referenceDate: string,
	viewMode: CalendarViewMode,
	options: UseBookingCalendarDataOptions = {},
) {
	const { audience = 'member', siteId: resourceSiteId } = options;
	const isConsole = audience === 'console';
	const resourcesParams = resourceSiteId ? { siteId: resourceSiteId } : undefined;
	const resourcesQuery = useListResources(resourcesParams, {
		query: {
			enabled: resourceSiteId !== '',
			queryKey: getListResourcesQueryKey(resourcesParams),
		},
	});
	const resources = resourceSiteId === '' ? [] : (resourcesQuery.data?.data ?? []);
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
	// The operator calendar needs historical usage as well as the default
	// upcoming/in-progress feed. Query completed records explicitly so this
	// remains reliable even when the backend omits terminal statuses by default.
	const completedBookingsParams = { ...bookingsParams, status: 'completed' as const };
	const completedBookingsQuery = useListBookings(completedBookingsParams, {
		query: {
			enabled: isConsole && !!resourceId,
			placeholderData: keepPreviousData,
			queryKey: getListBookingsQueryKey(completedBookingsParams),
		},
	});
	const noShowBookingsParams = { ...bookingsParams, status: 'no_show' as const };
	const noShowBookingsQuery = useListBookings(noShowBookingsParams, {
		query: {
			enabled: isConsole && !!resourceId,
			placeholderData: keepPreviousData,
			queryKey: getListBookingsQueryKey(noShowBookingsParams),
		},
	});
	const isVisible = isConsole ? isConsoleCalendarBooking : isMemberCalendarBooking;
	const bookingsByDay = useMemo(
		() =>
			groupBookingsByDay(
				mergeCalendarBookings(
					bookingsQuery.data?.data ?? [],
					isConsole ? (completedBookingsQuery.data?.data ?? []) : [],
					isConsole ? (noShowBookingsQuery.data?.data ?? []) : [],
				).filter(isVisible),
			),
		[
			bookingsQuery.data,
			completedBookingsQuery.data,
			isConsole,
			isVisible,
			noShowBookingsQuery.data,
		],
	);

	return {
		bookingsByDay,
		bookingsQuery,
		completedBookingsQuery,
		noShowBookingsQuery,
		fields,
		isLoading:
			(resourceSiteId !== '' && resourcesQuery.isPending) ||
			(!!resourceId && bookingsQuery.isPending) ||
			(isConsole && !!resourceId && completedBookingsQuery.isPending) ||
			(isConsole && !!resourceId && noShowBookingsQuery.isPending),
		resources,
		resourcesQuery,
		selectedResource,
		siteOffset,
		siteTimezone: siteQuery.data?.timezone,
		siteQuery,
	};
}

/** Keeps the normal feed authoritative while adding records returned by the completed-only feed. */
export function mergeCalendarBookings<T extends { id: string }>(
	...feeds: readonly (readonly T[])[]
): T[] {
	const byId = new Map<string, T>();
	for (const feed of feeds) {
		for (const booking of feed) {
			if (!byId.has(booking.id)) byId.set(booking.id, booking);
		}
	}
	return [...byId.values()];
}
