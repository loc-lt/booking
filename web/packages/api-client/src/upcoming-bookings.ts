import { useQuery } from '@tanstack/react-query';
import { apiFetch } from './client';

export interface ResourceUpcomingBookingSummary {
	resourceId: string;
	upcomingBookingCount: number;
	nextBookingStart: string;
}

export interface UpcomingBookingSummary {
	resources: ResourceUpcomingBookingSummary[];
}

/**
 * Temporary hand-written client for the mocked summary endpoint. Replace this
 * with the generated contract client when the backend endpoint is available.
 */
export function getUpcomingBookingSummary(signal?: AbortSignal) {
	return apiFetch<UpcomingBookingSummary>({
		method: 'GET',
		signal,
		url: '/bookings/upcoming-summary',
	});
}

export const UPCOMING_BOOKING_SUMMARY_QUERY_KEY = ['/bookings/upcoming-summary'] as const;

export function useUpcomingBookingSummary() {
	return useQuery({
		queryFn: ({ signal }) => getUpcomingBookingSummary(signal),
		queryKey: UPCOMING_BOOKING_SUMMARY_QUERY_KEY,
	});
}
