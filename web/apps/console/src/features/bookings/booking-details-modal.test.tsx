// Renders the real BookingDetailsPanel (rather than just unit-testing
// canCancelFromConsole in isolation) to prove the modal actually wires the
// console cancel-eligibility rule through as a prop, not just that the rule
// itself is correct. The api-client hooks are mocked so this only exercises
// this component's own wiring, not the network layer.
import {
	type Booking,
	useApproveBooking,
	useCancelBooking,
	useCheckInBooking,
	useGetBooking,
	useListBookings,
	useListResources,
	useListResourceTypes,
	useRejectBooking,
} from '@booking-core/api-client';
import { screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithQueryClient } from '../../test-utils';
import { BookingDetailsModal } from './booking-details-modal';
import '@testing-library/jest-dom/vitest';

vi.mock('@booking-core/api-client', async (importOriginal) => {
	const actual = await importOriginal<typeof import('@booking-core/api-client')>();
	return {
		...actual,
		useApproveBooking: vi.fn(),
		useRejectBooking: vi.fn(),
		useCheckInBooking: vi.fn(),
		useCancelBooking: vi.fn(),
		useGetBooking: vi.fn(),
		useListBookings: vi.fn(),
		useListResources: vi.fn(),
		useListResourceTypes: vi.fn(),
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

const idleMutation = { mutate: vi.fn(), isPending: false, error: null };

function renderModal(booking: Booking) {
	vi.mocked(useGetBooking).mockReturnValue({
		data: booking,
		isPending: false,
		error: null,
	} as unknown as ReturnType<typeof useGetBooking>);

	return renderWithQueryClient(
		<BookingDetailsModal bookingId={booking.id} onChanged={vi.fn()} onOpenChange={vi.fn()} open />,
	);
}

beforeEach(() => {
	vi.mocked(useApproveBooking).mockReturnValue(
		idleMutation as unknown as ReturnType<typeof useApproveBooking>,
	);
	vi.mocked(useRejectBooking).mockReturnValue(
		idleMutation as unknown as ReturnType<typeof useRejectBooking>,
	);
	vi.mocked(useCheckInBooking).mockReturnValue(
		idleMutation as unknown as ReturnType<typeof useCheckInBooking>,
	);
	vi.mocked(useCancelBooking).mockReturnValue(
		idleMutation as unknown as ReturnType<typeof useCancelBooking>,
	);
	vi.mocked(useListResources).mockReturnValue({
		data: { data: [{ id: 'resource-1', label: 'Meeting Room A' }] },
	} as unknown as ReturnType<typeof useListResources>);
	vi.mocked(useListResourceTypes).mockReturnValue({
		data: { data: [] },
	} as unknown as ReturnType<typeof useListResourceTypes>);
	vi.mocked(useListBookings).mockReturnValue({
		data: { data: [] },
	} as unknown as ReturnType<typeof useListBookings>);
});

describe('BookingDetailsModal cancel availability', () => {
	it('does not offer cancel for a booking still pending approval', () => {
		renderModal(makeBooking({ status: 'pending_approval' }));

		expect(screen.queryByRole('button', { name: /Cancel booking/ })).not.toBeInTheDocument();
	});

	it('offers cancel once the booking is confirmed', () => {
		renderModal(makeBooking({ status: 'confirmed' }));

		expect(screen.getByRole('button', { name: /Cancel booking/ })).toBeInTheDocument();
	});
});
