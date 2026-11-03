// Renders the real BookingDetailsPanel to prove cancel is genuinely
// unreachable on this screen (no onCancel prop is ever passed), not just
// that it looks that way. The api-client mutation hooks are mocked so this
// only exercises this component's own wiring, not the network layer.
import {
	type Booking,
	useApproveBooking,
	useCheckInBooking,
	useRejectBooking,
} from '@booking-core/api-client';
import { render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { ApprovalDetailPanel } from './approval-detail-panel';
import '@testing-library/jest-dom/vitest';

vi.mock('@booking-core/api-client', async (importOriginal) => {
	const actual = await importOriginal<typeof import('@booking-core/api-client')>();
	return {
		...actual,
		useApproveBooking: vi.fn(),
		useRejectBooking: vi.fn(),
		useCheckInBooking: vi.fn(),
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
});

it('never offers to cancel a booking from the approvals queue', () => {
	render(
		<ApprovalDetailPanel
			booking={makeBooking()}
			fields={[]}
			onChanged={vi.fn()}
			resourceLabel='Meeting Room A'
		/>,
	);

	expect(screen.queryByRole('button', { name: /Cancel booking/ })).not.toBeInTheDocument();
});
