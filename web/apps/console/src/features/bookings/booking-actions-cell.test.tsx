// Renders the component because the behavior under test — approve/reject
// only mutating after an explicit confirmation — is an interaction
// sequence wired through a dialog, not a pure computation. The api-client
// mutation hooks are mocked so this only exercises the component's own
// confirm-then-mutate logic, not the network layer (covered separately by
// the scenario-store tests). Assertions only check which calls fired and
// with what arguments, not layout or styling.
import { type Booking, useApproveBooking, useRejectBooking } from '@booking-core/api-client';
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
		status: 'pending_approval',
		customFieldValues: {},
		appliedConfig: {
			flowConfigVersion: 1,
			ruleSetVersion: 1,
			confirmation: 'approval',
			checkIn: { required: false, opensMinutesBefore: 0, noShowAfterMinutes: 0 },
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

beforeEach(() => {
	approveMutate.mockReset();
	rejectMutate.mockReset();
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
});
