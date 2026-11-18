// Renders the real page (rather than a pure function) because the heading
// and note text are chosen inline in JSX from the fetched booking's status,
// not in an extractable function. The api-client hooks are mocked, same
// pattern as booking-details-modal.test.tsx.
import { type Booking, useGetBooking, useListResources } from '@booking-core/api-client';
import {
	createMemoryHistory,
	createRootRoute,
	createRouter,
	RouterProvider,
} from '@tanstack/react-router';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BookingConfirmationPage } from './booking-confirmation-page';
import '@testing-library/jest-dom/vitest';

vi.mock('@booking-core/api-client', async (importOriginal) => {
	const actual = await importOriginal<typeof import('@booking-core/api-client')>();
	return {
		...actual,
		useGetBooking: vi.fn(),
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

function renderPage(booking: Booking) {
	vi.mocked(useGetBooking).mockReturnValue({
		data: booking,
		isPending: false,
		error: null,
	} as unknown as ReturnType<typeof useGetBooking>);

	const rootRoute = createRootRoute({
		component: () => <BookingConfirmationPage bookingId={booking.id} />,
	});
	const router = createRouter({
		routeTree: rootRoute,
		history: createMemoryHistory({ initialEntries: ['/'] }),
	});
	return render(<RouterProvider router={router} />);
}

beforeEach(() => {
	vi.mocked(useListResources).mockReturnValue({
		data: { data: [], nextCursor: null },
	} as unknown as ReturnType<typeof useListResources>);
});

describe('BookingConfirmationPage', () => {
	it('shows the unpaid status and payment instructions instead of confirming the booking', async () => {
		renderPage(makeBooking({ status: 'awaiting_payment' }));
		expect(
			await screen.findByRole('heading', { name: 'Booking awaiting payment' }),
		).toBeInTheDocument();
		expect(
			screen.getByText(/Payment is required before this booking can proceed/),
		).toBeInTheDocument();
		expect(screen.queryByText('Booking confirmed')).not.toBeInTheDocument();
	});

	it('shows a confirmed heading and no approval note for a confirmed booking', async () => {
		renderPage(makeBooking({ status: 'confirmed' }));

		expect(await screen.findByText('Booking confirmed')).toBeInTheDocument();
		expect(screen.queryByText(/you'll be notified once it's reviewed/)).not.toBeInTheDocument();
	});

	it('shows a denied heading for a rejected booking', async () => {
		renderPage(makeBooking({ status: 'rejected' }));

		expect(await screen.findByText("Booking couldn't be confirmed")).toBeInTheDocument();
	});

	it('shows the pending-approval note only while awaiting approval', async () => {
		renderPage(makeBooking({ status: 'pending_approval' }));

		expect(
			await screen.findByRole('heading', { name: 'Booking pending approval' }),
		).toBeInTheDocument();
		expect(screen.getByText(/you'll be notified once it's reviewed/)).toBeInTheDocument();
		expect(screen.queryByText('Booking confirmed')).not.toBeInTheDocument();
	});
});
