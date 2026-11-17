// This file renders the component (rather than testing a pure function)
// because the behavior under test — approving/rejecting only fires after an
// explicit confirmation step — is an interaction sequence, not a pure
// computation. The assertions only check which callback fired and with what
// argument, never anything about layout or styling, so a future redesign of
// the confirmation UI shouldn't need to change these.
import type { Booking } from '@booking-core/api-client';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { BookingDetailsPanel } from './booking-details-panel';
import '@testing-library/jest-dom/vitest';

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

describe('BookingDetailsPanel approve flow', () => {
	it('does not call onApprove from the first click — only after confirming', async () => {
		const user = userEvent.setup();
		const onApprove = vi.fn();
		render(<BookingDetailsPanel booking={makeBooking()} onApprove={onApprove} />);

		await user.click(screen.getByRole('button', { name: 'Approve' }));

		expect(onApprove).not.toHaveBeenCalled();
		expect(screen.getByRole('dialog')).toBeInTheDocument();
	});

	it('calls onApprove once the confirmation is accepted', async () => {
		const user = userEvent.setup();
		const onApprove = vi.fn();
		render(<BookingDetailsPanel booking={makeBooking()} onApprove={onApprove} />);

		await user.click(screen.getByRole('button', { name: 'Approve' }));
		const dialog = screen.getByRole('dialog');
		await user.click(within(dialog).getByRole('button', { name: 'Approve' }));

		expect(onApprove).toHaveBeenCalledTimes(1);
	});

	// A caller showing a list of pending bookings (the approvals screen) reuses
	// this same component instance as the admin moves between them, including
	// advancing straight to the next one right after approving — see
	// `group-pending-bookings.ts`'s `resolveSelectedBooking`. The confirmation
	// modal must not carry over to that next booking still open, or one modal
	// could approve/reject several bookings in a row with no further
	// confirmation — a real bug this test catches.
	it('closes the confirmation modal when the panel is reused for a different booking', async () => {
		const user = userEvent.setup();
		const onApprove = vi.fn();
		const { rerender } = render(
			<BookingDetailsPanel booking={makeBooking({ id: 'booking-1' })} onApprove={onApprove} />,
		);

		await user.click(screen.getByRole('button', { name: 'Approve' }));
		expect(screen.getByRole('dialog')).toBeInTheDocument();

		rerender(
			<BookingDetailsPanel booking={makeBooking({ id: 'booking-2' })} onApprove={onApprove} />,
		);

		expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
	});
});

describe('BookingDetailsPanel reject flow', () => {
	it('does not call onReject from the first click, and requires a reason before confirming', async () => {
		const user = userEvent.setup();
		const onReject = vi.fn();
		render(<BookingDetailsPanel booking={makeBooking()} onReject={onReject} />);

		await user.click(screen.getByRole('button', { name: 'Reject' }));
		const dialog = screen.getByRole('dialog');

		expect(onReject).not.toHaveBeenCalled();
		expect(within(dialog).getByRole('button', { name: 'Reject' })).toBeDisabled();
	});

	it('calls onReject with the typed reason once confirmed', async () => {
		const user = userEvent.setup();
		const onReject = vi.fn();
		render(<BookingDetailsPanel booking={makeBooking()} onReject={onReject} />);

		await user.click(screen.getByRole('button', { name: 'Reject' }));
		const dialog = screen.getByRole('dialog');
		await user.type(
			within(dialog).getByPlaceholderText('Reason shown to the member'),
			'Too short notice',
		);
		await user.click(within(dialog).getByRole('button', { name: 'Reject' }));

		expect(onReject).toHaveBeenCalledTimes(1);
		expect(onReject).toHaveBeenCalledWith('Too short notice');
	});
});

describe.each([
	{ action: 'Approve', status: 'confirmed' as const },
	{ action: 'Reject', status: 'rejected' as const },
])('BookingDetailsPanel $action confirmation lifecycle', ({ action, status }) => {
	it('closes after the same booking is successfully updated', async () => {
		const user = userEvent.setup();
		const booking = makeBooking();
		const props = { booking, onApprove: vi.fn(), onReject: vi.fn() };
		const { rerender } = render(<BookingDetailsPanel {...props} />);

		await user.click(screen.getByRole('button', { name: action }));
		const dialog = screen.getByRole('dialog');
		if (action === 'Reject') {
			await user.type(within(dialog).getByRole('textbox'), 'Too short notice');
		}
		await user.click(within(dialog).getByRole('button', { name: action }));

		rerender(
			<BookingDetailsPanel
				{...props}
				isApproving={action === 'Approve'}
				isRejecting={action === 'Reject'}
			/>,
		);
		expect(screen.getByRole('dialog')).toBeInTheDocument();
		expect(within(screen.getByRole('dialog')).getByRole('button', { name: action })).toBeDisabled();

		rerender(<BookingDetailsPanel {...props} booking={{ ...booking, status }} />);

		expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
	});

	it('keeps the confirmation and rejection reason available after a failed request', async () => {
		const user = userEvent.setup();
		const props = { booking: makeBooking(), onApprove: vi.fn(), onReject: vi.fn() };
		const { rerender } = render(<BookingDetailsPanel {...props} />);

		await user.click(screen.getByRole('button', { name: action }));
		const dialog = screen.getByRole('dialog');
		if (action === 'Reject') {
			await user.type(within(dialog).getByRole('textbox'), 'Too short notice');
		}
		await user.click(within(dialog).getByRole('button', { name: action }));
		rerender(
			<BookingDetailsPanel
				{...props}
				isApproving={action === 'Approve'}
				isRejecting={action === 'Reject'}
			/>,
		);
		rerender(<BookingDetailsPanel {...props} error={<p>Couldn't update the booking.</p>} />);

		expect(screen.getByRole('dialog')).toBeInTheDocument();
		expect(within(screen.getByRole('dialog')).getByRole('button', { name: action })).toBeEnabled();
		if (action === 'Reject') {
			expect(within(screen.getByRole('dialog')).getByRole('textbox')).toHaveValue(
				'Too short notice',
			);
		}
	});
});

describe('BookingDetailsPanel action availability', () => {
	it('offers approve/reject only while the booking is pending approval', () => {
		render(
			<BookingDetailsPanel
				booking={makeBooking({ status: 'confirmed' })}
				onApprove={vi.fn()}
				onReject={vi.fn()}
			/>,
		);

		expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
		expect(screen.queryByRole('button', { name: 'Reject' })).not.toBeInTheDocument();
	});

	it('omitting a handler hides that action regardless of status', () => {
		render(<BookingDetailsPanel booking={makeBooking()} onReject={vi.fn()} />);

		expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
		expect(screen.getByRole('button', { name: 'Reject' })).toBeInTheDocument();
	});

	it('offers cancel for a confirmed booking when a handler is given', () => {
		render(
			<BookingDetailsPanel booking={makeBooking({ status: 'confirmed' })} onCancel={vi.fn()} />,
		);

		expect(screen.getByRole('button', { name: /Cancel booking/ })).toBeInTheDocument();
	});
});
