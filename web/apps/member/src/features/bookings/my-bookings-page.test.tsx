// Renders the real page because the behavior under test — only one booking
// expanded at a time, toggling off on a second click of the same one — is an
// interaction sequence across multiple rows' shared state, not a pure
// computation. The api-client hooks are mocked, same pattern as
// booking-details-modal.test.tsx, so this only exercises this page's own
// expand/collapse wiring, not the network layer.
import {
	type Booking,
	useCancelBooking,
	useCheckInBooking,
	useListBookings,
	useListResources,
} from '@booking-core/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MyBookingsPage } from './my-bookings-page';
import '@testing-library/jest-dom/vitest';

vi.mock('@booking-core/api-client', async (importOriginal) => {
	const actual = await importOriginal<typeof import('@booking-core/api-client')>();
	return {
		...actual,
		useCancelBooking: vi.fn(),
		useCheckInBooking: vi.fn(),
		useListBookings: vi.fn(),
		useListResources: vi.fn(),
	};
});

function makeBooking(overrides: Partial<Booking> = {}): Booking {
	return {
		id: 'booking-1',
		resourceId: 'resource-1',
		resourceTypeId: 'type-1',
		siteId: 'site-1',
		memberId: 'member-1',
		start: '2026-12-15T09:00:00Z',
		end: '2026-12-15T09:30:00Z',
		status: 'confirmed',
		customFieldValues: {},
		appliedConfig: {
			flowConfigVersion: 1,
			ruleSetVersion: 1,
			confirmation: 'instant',
			checkIn: { required: false, opensMinutesBefore: 0, noShowAfterMinutes: 0 },
			cancellation: { allowedUntilMinutesBefore: 0 },
		},
		history: [],
		createdAt: '2026-12-15T08:00:00Z',
		updatedAt: '2026-12-15T08:00:00Z',
		...overrides,
	};
}

function renderPage(bookings: Booking[]) {
	vi.mocked(useListBookings).mockReturnValue({
		data: { data: bookings, nextCursor: null },
	} as unknown as ReturnType<typeof useListBookings>);
	const queryClient = new QueryClient();
	return render(
		<QueryClientProvider client={queryClient}>
			<MyBookingsPage />
		</QueryClientProvider>,
	);
}

beforeEach(() => {
	vi.mocked(useListResources).mockReturnValue({
		data: { data: [{ id: 'resource-1', label: 'Meeting Room A' }], nextCursor: null },
	} as unknown as ReturnType<typeof useListResources>);
	vi.mocked(useCancelBooking).mockReturnValue({
		mutate: vi.fn(),
		isPending: false,
		error: null,
	} as unknown as ReturnType<typeof useCancelBooking>);
	vi.mocked(useCheckInBooking).mockReturnValue({
		mutate: vi.fn(),
		isPending: false,
		error: null,
	} as unknown as ReturnType<typeof useCheckInBooking>);
});

describe('MyBookingsPage expand/collapse', () => {
	it('expands a booking on click, and collapses it on a second click', async () => {
		const user = userEvent.setup();
		renderPage([makeBooking({ id: 'booking-1' })]);

		expect(screen.queryByText('No history yet.')).not.toBeInTheDocument();

		await user.click(screen.getByText('Meeting Room A'));
		expect(screen.getByText('No history yet.')).toBeInTheDocument();

		await user.click(screen.getByText('Meeting Room A'));
		expect(screen.queryByText('No history yet.')).not.toBeInTheDocument();
	});

	it('switches the expanded row when a different booking is clicked', async () => {
		const user = userEvent.setup();
		vi.mocked(useListResources).mockReturnValue({
			data: {
				data: [
					{ id: 'resource-1', label: 'Meeting Room A' },
					{ id: 'resource-2', label: 'Meeting Room B' },
				],
				nextCursor: null,
			},
		} as unknown as ReturnType<typeof useListResources>);

		renderPage([
			makeBooking({ id: 'booking-1', resourceId: 'resource-1' }),
			makeBooking({ id: 'booking-2', resourceId: 'resource-2' }),
		]);

		await user.click(screen.getAllByText('Meeting Room A')[0] as HTMLElement);
		expect(screen.getAllByText('No history yet.')).toHaveLength(1);

		await user.click(screen.getAllByText('Meeting Room B')[0] as HTMLElement);
		expect(screen.getAllByText('No history yet.')).toHaveLength(1);
	});
});
