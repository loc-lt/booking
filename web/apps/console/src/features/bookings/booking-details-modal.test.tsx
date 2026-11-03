// Renders the real BookingDetailsPanel (rather than just unit-testing
// canCancelFromConsole in isolation) to prove the modal actually wires the
// console cancel-eligibility rule through as a prop, not just that the rule
// itself is correct. The api-client mutation hooks are mocked so this only
// exercises this component's own wiring, not the network layer.
import {
	type Booking,
	useApproveBooking,
	useCancelBooking,
	useCheckInBooking,
	useRejectBooking,
} from '@booking-core/api-client';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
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
});

describe('BookingDetailsModal cancel availability', () => {
	it('does not offer cancel for a booking still pending approval', () => {
		render(
			<BookingDetailsModal
				booking={makeBooking({ status: 'pending_approval' })}
				fields={[]}
				onChanged={vi.fn()}
				onOpenChange={vi.fn()}
				open
				resourceLabel='Meeting Room A'
			/>,
		);

		expect(screen.queryByRole('button', { name: /Cancel booking/ })).not.toBeInTheDocument();
	});

	it('offers cancel once the booking is confirmed', () => {
		render(
			<BookingDetailsModal
				booking={makeBooking({ status: 'confirmed' })}
				fields={[]}
				onChanged={vi.fn()}
				onOpenChange={vi.fn()}
				open
				resourceLabel='Meeting Room A'
			/>,
		);

		expect(screen.getByRole('button', { name: /Cancel booking/ })).toBeInTheDocument();
	});
});
