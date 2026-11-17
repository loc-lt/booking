import type { Booking } from '@booking-core/api-client';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { BookingActionsCell } from './booking-actions-cell';

// Mirrors the scenario store's seeded `pending_approval` booking
// (api-client/src/scenarios/bookingsOperations.ts) so Approve/Reject in this
// story actually succeed against the mocked backend.
const PENDING_BOOKING: Booking = {
	id: '0193f4c7-6ba2-7dae-de91-805c3d2e1f0a',
	resourceId: '0193f4c4-3e7f-7a7c-ab6e-5d3f0a9b8c7d',
	resourceTypeId: '0193f4c4-2d6e-7f6b-ba5d-4c2e9f8a7b6c',
	siteId: '0193f4c2-8b4c-7d4f-9f3b-2a0c7d6e5f4b',
	memberId: '0193f4c5-4f80-7b8d-bc7f-6e4a1b0c9d8e',
	start: '2026-12-15T14:00:00+07:00',
	end: '2026-12-15T16:30:00+07:00',
	status: 'pending_approval',
	customFieldValues: {},
	appliedConfig: {
		flowConfigVersion: 1,
		ruleSetVersion: 1,
		confirmation: 'approval',
		checkIn: { required: true, opensMinutesBefore: 15, noShowAfterMinutes: 15 },
		cancellation: { allowedUntilMinutesBefore: 60 },
	},
	history: [
		{
			toStatus: 'pending_approval',
			occurredAt: '2026-12-15T08:00:00+07:00',
			actor: { type: 'user', id: '0193f4c5-4f80-7b8d-bc7f-6e4a1b0c9d8e' },
		},
	],
	createdAt: '2026-12-15T08:00:00+07:00',
	updatedAt: '2026-12-15T08:00:00+07:00',
};

const meta = {
	title: 'apps/console/BookingActionsCell',
	component: BookingActionsCell,
	tags: ['autodocs'],
	args: {
		booking: PENDING_BOOKING,
		onChanged: () => {},
		onView: () => {},
	},
} satisfies Meta<typeof BookingActionsCell>;

export default meta;
type Story = StoryObj<typeof meta>;

// Approve and Reject each open a confirmation first, then run against the
// real mocked scenario handlers (see .storybook/preview.tsx) — both behave
// like the real app.
export const PendingApproval: Story = {};

// Uses the scenario store's other seeded booking — the one already
// `confirmed` — so Check in, No-show and Cancel here also run for real.
const CONFIRMED_BOOKING: Booking = {
	...PENDING_BOOKING,
	id: '0193f4c6-5a91-7c9e-cd80-7f5b2c1d0e9f',
	status: 'confirmed',
	start: '2026-12-15T09:00:00+07:00',
	end: '2026-12-15T09:30:00+07:00',
	appliedConfig: { ...PENDING_BOOKING.appliedConfig, confirmation: 'instant' },
};

export const Confirmed: Story = {
	args: { booking: CONFIRMED_BOOKING },
};

// No seeded checked_in booking exists, so Complete here is visual only —
// clicking it would 409 against the mocked backend.
export const CheckedIn: Story = {
	args: { booking: { ...CONFIRMED_BOOKING, status: 'checked_in' } },
};

// Uses the seeded pending payment to preview the payment gate.
export const PaymentRequiredBeforeCompletion: Story = {
	args: {
		booking: {
			...CONFIRMED_BOOKING,
			status: 'checked_in',
			paymentId: 'e5ff5c7b-d3ea-4df8-9c28-ae433c8dd5da',
			appliedConfig: {
				...CONFIRMED_BOOKING.appliedConfig,
				payment: { mode: 'complete', amountMinor: 50000 },
			},
		},
	},
};
