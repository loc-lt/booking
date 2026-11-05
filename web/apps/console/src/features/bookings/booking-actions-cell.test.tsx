// Renders the component because the behavior under test — approve/reject
// only mutating after an explicit confirmation — is an interaction
// sequence wired through a dialog, not a pure computation. The api-client
// mutation hooks are mocked so this only exercises the component's own
// confirm-then-mutate logic, not the network layer (covered separately by
// the scenario-store tests). Assertions only check which calls fired and
// with what arguments, not layout or styling.
import {
	type Booking,
	useApproveBooking,
	useCancelBooking,
	useCheckInBooking,
	useCompleteBooking,
	useMarkBookingNoShow,
	useRejectBooking,
} from '@booking-core/api-client';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BookingActionsCell } from './booking-actions-cell';
import '@testing-library/jest-dom/vitest';

vi.mock('@booking-core/api-client', async (importOriginal) => {
	const actual = await importOriginal<typeof import('@booking-core/api-client')>();
	return {
		...actual,
		useApproveBooking: vi.fn(),
		useRejectBooking: vi.fn(),
		useCheckInBooking: vi.fn(),
		useCompleteBooking: vi.fn(),
		useMarkBookingNoShow: vi.fn(),
		useCancelBooking: vi.fn(),
	};
});

// Starts 5 minutes ago so a default booking's check-in window (15 minutes
// each side of the start) is open right now, regardless of when the suite
// runs — real wall-clock time, since `BookingActionsCell` itself checks
// `new Date()` rather than taking "now" as a prop.
const FIVE_MINUTES_AGO = new Date(Date.now() - 5 * 60_000).toISOString();

function makeBooking(overrides: Partial<Booking> = {}): Booking {
	return {
		id: 'booking-1',
		resourceId: 'resource-1',
		resourceTypeId: 'type-1',
		siteId: 'site-1',
		memberId: 'member-1',
		start: FIVE_MINUTES_AGO,
		end: '2026-12-15T09:30:00Z',
		status: 'pending_approval',
		customFieldValues: {},
		appliedConfig: {
			flowConfigVersion: 1,
			ruleSetVersion: 1,
			confirmation: 'approval',
			checkIn: {
				required: true,
				selfCheckInAllowed: true,
				opensMinutesBefore: 15,
				noShowAfterMinutes: 15,
			},
			cancellation: { allowedUntilMinutesBefore: 0 },
		},
		history: [],
		createdAt: '2026-12-15T08:00:00Z',
		updatedAt: '2026-12-15T08:00:00Z',
		...overrides,
	};
}

const approveMutate = vi.fn();
const rejectMutate = vi.fn();
const checkInMutate = vi.fn();
const completeMutate = vi.fn();
const noShowMutate = vi.fn();
const cancelMutate = vi.fn();

beforeEach(() => {
	for (const mutate of [
		approveMutate,
		rejectMutate,
		checkInMutate,
		completeMutate,
		noShowMutate,
		cancelMutate,
	]) {
		mutate.mockReset();
	}
	vi.mocked(useApproveBooking).mockReturnValue({
		mutate: approveMutate,
		isPending: false,
		error: null,
	} as unknown as ReturnType<typeof useApproveBooking>);
	vi.mocked(useRejectBooking).mockReturnValue({
		mutate: rejectMutate,
		isPending: false,
		error: null,
	} as unknown as ReturnType<typeof useRejectBooking>);
	vi.mocked(useCheckInBooking).mockReturnValue({
		mutate: checkInMutate,
		isPending: false,
		error: null,
	} as unknown as ReturnType<typeof useCheckInBooking>);
	vi.mocked(useCompleteBooking).mockReturnValue({
		mutate: completeMutate,
		isPending: false,
		error: null,
	} as unknown as ReturnType<typeof useCompleteBooking>);
	vi.mocked(useMarkBookingNoShow).mockReturnValue({
		mutate: noShowMutate,
		isPending: false,
		error: null,
	} as unknown as ReturnType<typeof useMarkBookingNoShow>);
	vi.mocked(useCancelBooking).mockReturnValue({
		mutate: cancelMutate,
		isPending: false,
		error: null,
	} as unknown as ReturnType<typeof useCancelBooking>);
});

describe('BookingActionsCell approve flow', () => {
	it('does not mutate from the first click — only after confirming', async () => {
		const user = userEvent.setup();
		render(<BookingActionsCell booking={makeBooking()} onChanged={vi.fn()} onView={vi.fn()} />);

		await user.click(screen.getByRole('button', { name: 'Approve' }));

		expect(approveMutate).not.toHaveBeenCalled();
		expect(screen.getByRole('dialog')).toBeInTheDocument();
	});

	it('mutates with the booking id once confirmed, and clears the dialog on success', async () => {
		approveMutate.mockImplementation((_vars, { onSuccess }) => onSuccess());
		const user = userEvent.setup();
		const onChanged = vi.fn();
		render(<BookingActionsCell booking={makeBooking()} onChanged={onChanged} onView={vi.fn()} />);

		await user.click(screen.getByRole('button', { name: 'Approve' }));
		const dialog = screen.getByRole('dialog');
		await user.click(within(dialog).getByRole('button', { name: 'Approve' }));

		expect(approveMutate).toHaveBeenCalledWith(
			{ bookingId: 'booking-1' },
			expect.objectContaining({ onSuccess: expect.any(Function) }),
		);
		expect(onChanged).toHaveBeenCalledTimes(1);
		expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
	});
});

describe('BookingActionsCell reject flow', () => {
	it('requires a reason and confirmation before mutating', async () => {
		const user = userEvent.setup();
		render(<BookingActionsCell booking={makeBooking()} onChanged={vi.fn()} onView={vi.fn()} />);

		await user.click(screen.getByRole('button', { name: 'Reject' }));
		const dialog = screen.getByRole('dialog');

		expect(rejectMutate).not.toHaveBeenCalled();
		expect(within(dialog).getByRole('button', { name: 'Reject' })).toBeDisabled();

		await user.type(within(dialog).getByPlaceholderText('Reason shown to the member'), 'No budget');
		await user.click(within(dialog).getByRole('button', { name: 'Reject' }));

		expect(rejectMutate).toHaveBeenCalledWith(
			{ bookingId: 'booking-1', data: { reason: 'No budget' } },
			expect.objectContaining({ onSuccess: expect.any(Function) }),
		);
	});
});

describe('BookingActionsCell action availability', () => {
	it('only offers approve/reject while the booking is pending approval', () => {
		render(
			<BookingActionsCell
				booking={makeBooking({ status: 'confirmed' })}
				onChanged={vi.fn()}
				onView={vi.fn()}
			/>,
		);

		expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
		expect(screen.queryByRole('button', { name: 'Reject' })).not.toBeInTheDocument();
	});

	it('always offers the view-details action regardless of status', () => {
		render(
			<BookingActionsCell
				booking={makeBooking({ status: 'confirmed' })}
				onChanged={vi.fn()}
				onView={vi.fn()}
			/>,
		);

		expect(screen.getByRole('button', { name: 'View details' })).toBeInTheDocument();
	});

	it('offers check in, mark no-show and cancel for a confirmed booking, but not complete', () => {
		render(
			<BookingActionsCell
				booking={makeBooking({ status: 'confirmed' })}
				onChanged={vi.fn()}
				onView={vi.fn()}
			/>,
		);

		expect(screen.getByRole('button', { name: 'Check in' })).toBeInTheDocument();
		expect(screen.getByRole('button', { name: 'No-show' })).toBeInTheDocument();
		expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
		expect(screen.queryByRole('button', { name: 'Complete' })).not.toBeInTheDocument();
	});

	it('does not offer check-in for a confirmed booking whose resource type has it turned off', () => {
		render(
			<BookingActionsCell
				booking={makeBooking({
					status: 'confirmed',
					appliedConfig: {
						...makeBooking().appliedConfig,
						checkIn: { required: false, opensMinutesBefore: 15, noShowAfterMinutes: 15 },
					},
				})}
				onChanged={vi.fn()}
				onView={vi.fn()}
			/>,
		);

		expect(screen.queryByRole('button', { name: 'Check in' })).not.toBeInTheDocument();
	});

	it('does not offer check-in for a confirmed booking outside its check-in window', () => {
		render(
			<BookingActionsCell
				booking={makeBooking({
					status: 'confirmed',
					start: '2026-12-15T09:00:00Z',
				})}
				onChanged={vi.fn()}
				onView={vi.fn()}
			/>,
		);

		expect(screen.queryByRole('button', { name: 'Check in' })).not.toBeInTheDocument();
	});

	it('offers complete (not check-in or no-show) for a checked-in booking', () => {
		render(
			<BookingActionsCell
				booking={makeBooking({ status: 'checked_in' })}
				onChanged={vi.fn()}
				onView={vi.fn()}
			/>,
		);

		expect(screen.getByRole('button', { name: 'Complete' })).toBeInTheDocument();
		expect(screen.queryByRole('button', { name: 'Check in' })).not.toBeInTheDocument();
		expect(screen.queryByRole('button', { name: 'No-show' })).not.toBeInTheDocument();
	});

	it('offers no lifecycle actions for a booking still pending approval, other than approve/reject', () => {
		render(<BookingActionsCell booking={makeBooking()} onChanged={vi.fn()} onView={vi.fn()} />);

		expect(screen.queryByRole('button', { name: 'Check in' })).not.toBeInTheDocument();
		expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();
	});
});

describe('BookingActionsCell lifecycle actions', () => {
	it('checks in a confirmed booking immediately, with no confirmation step', async () => {
		checkInMutate.mockImplementation((_vars, { onSuccess }) => onSuccess());
		const user = userEvent.setup();
		const onChanged = vi.fn();
		render(
			<BookingActionsCell
				booking={makeBooking({ status: 'confirmed' })}
				onChanged={onChanged}
				onView={vi.fn()}
			/>,
		);

		await user.click(screen.getByRole('button', { name: 'Check in' }));

		expect(checkInMutate).toHaveBeenCalledWith(
			{ bookingId: 'booking-1' },
			expect.objectContaining({ onSuccess: expect.any(Function) }),
		);
		expect(onChanged).toHaveBeenCalledTimes(1);
	});

	it('only cancels after confirming', async () => {
		cancelMutate.mockImplementation((_vars, { onSuccess }) => onSuccess());
		const user = userEvent.setup();
		render(
			<BookingActionsCell
				booking={makeBooking({ status: 'confirmed' })}
				onChanged={vi.fn()}
				onView={vi.fn()}
			/>,
		);

		await user.click(screen.getByRole('button', { name: 'Cancel' }));
		expect(cancelMutate).not.toHaveBeenCalled();

		const dialog = screen.getByRole('dialog');
		await user.click(within(dialog).getByRole('button', { name: 'Cancel booking' }));

		expect(cancelMutate).toHaveBeenCalledWith(
			{ bookingId: 'booking-1' },
			expect.objectContaining({ onSuccess: expect.any(Function) }),
		);
	});
});
