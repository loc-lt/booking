import type { Meta, StoryObj } from '@storybook/react-vite';
import {
	createMemoryHistory,
	createRootRoute,
	createRouter,
	RouterProvider,
} from '@tanstack/react-router';
import { useMemo } from 'react';
import { BookingConfirmationPage } from './booking-confirmation-page';

function ConfirmationPreview({ bookingId }: { bookingId: string }) {
	const router = useMemo(
		() =>
			createRouter({
				routeTree: createRootRoute({
					component: () => <BookingConfirmationPage bookingId={bookingId} />,
				}),
				history: createMemoryHistory({ initialEntries: ['/'] }),
			}),
		[bookingId],
	);
	return <RouterProvider router={router} />;
}

// Use the shared scenario's actual statuses, including its unpaid upfront booking.
const meta = {
	title: 'apps/member/BookingConfirmationPage',
	component: BookingConfirmationPage,
	render: (args) => <ConfirmationPreview {...args} />,
	args: { bookingId: '0193f4c6-5a91-7c9e-cd80-7f5b2c1d0e9f' },
} satisfies Meta<typeof BookingConfirmationPage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Confirmed: Story = {};
export const AwaitingPayment: Story = {
	args: { bookingId: '06364cc3-eea0-474a-af58-c86c15e8f0cf' },
};
export const PendingApproval: Story = {
	args: { bookingId: '0193f4c7-6ba2-7dae-de91-805c3d2e1f0a' },
};
