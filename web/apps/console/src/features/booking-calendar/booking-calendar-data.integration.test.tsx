import {
	bookingsScenarioHandlers,
	configureCoreClient,
	MEETING_ROOM_A_ID,
	MEETING_ROOM_TYPE_ID,
	resetBookingsScenario,
	resetResourceTypesScenario,
	resourceTypesScenarioHandlers,
} from '@booking-core/api-client';
import { BookingMonthGrid, useBookingCalendarNavigation } from '@booking-core/booking-ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, renderHook, screen, waitFor } from '@testing-library/react';
import { setupServer } from 'msw/node';
import { type PropsWithChildren, useEffect } from 'react';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const server = setupServer(...bookingsScenarioHandlers, ...resourceTypesScenarioHandlers);
let queryClient: QueryClient;

beforeAll(() => {
	configureCoreClient({
		baseUrl: 'http://localhost',
		getTenantId: () => 'test-tenant',
		getToken: () => null,
	});
	server.listen({ onUnhandledRequest: 'error' });
});
afterAll(() => {
	server.close();
	configureCoreClient({ baseUrl: '', getTenantId: () => null, getToken: () => null });
});
beforeEach(() => {
	resetBookingsScenario();
	resetResourceTypesScenario();
	queryClient = new QueryClient({
		defaultOptions: { queries: { retry: false } },
	});
});

function Wrapper({ children }: PropsWithChildren) {
	return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}

function MeetingRoomMonthHarness() {
	const calendar = useBookingCalendarNavigation({
		audience: 'console',
		resourceTypeId: MEETING_ROOM_TYPE_ID,
	});
	useEffect(() => calendar.setReferenceDate('2026-12-15'), [calendar.setReferenceDate]);
	if (calendar.isLoading || calendar.referenceDate !== '2026-12-15') return <p>Loading</p>;
	return (
		<BookingMonthGrid
			bookingsByDay={calendar.bookingsByDay}
			onNavigateMonth={() => {}}
			onSelectBooking={() => {}}
			referenceDate={calendar.referenceDate}
			siteOffset={calendar.siteOffset}
		/>
	);
}

describe('console booking calendar data', () => {
	it('loads the confirmed and pending Meeting Room A bookings for Dec 15', async () => {
		const { result } = renderHook(
			() =>
				useBookingCalendarNavigation({
					audience: 'console',
					resourceTypeId: MEETING_ROOM_TYPE_ID,
				}),
			{ wrapper: Wrapper },
		);

		await waitFor(() => expect(result.current.selectedResourceId).toBe(MEETING_ROOM_A_ID));
		result.current.setReferenceDate('2026-12-15');
		await waitFor(() => expect(result.current.isLoading).toBe(false));

		expect(
			result.current.bookingsByDay.get('2026-12-15')?.map((booking) => booking.status),
		).toEqual(['confirmed', 'pending_approval']);
	});

	it('renders both Dec 15 bookings in the console month grid', async () => {
		render(<MeetingRoomMonthHarness />, { wrapper: Wrapper });

		expect(
			await screen.findByRole('button', { name: /9:00/ }, { timeout: 5000 }),
		).toBeInTheDocument();
		expect(
			await screen.findByRole('button', { name: /2:00/ }, { timeout: 5000 }),
		).toBeInTheDocument();
	});
});
