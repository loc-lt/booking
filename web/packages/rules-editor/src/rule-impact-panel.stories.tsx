import { ruleImpactOp } from '@booking-core/api-client';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { RuleImpactPanel } from './rule-impact-panel';

// Calls the real mock evaluator directly (no network) — the same function
// the console's rules screen and the shared mock server use, so this story
// checks impact exactly like the real app does (docs/domain/rules.md).
const meta = {
	title: 'rules-editor/RuleImpactPanel',
	component: RuleImpactPanel,
	tags: ['autodocs'],
	parameters: { layout: 'padded' },
	args: {
		idPrefix: 'story',
		draft: {
			scope: {},
			consequence: 'deny',
			when: {
				and: [
					{ in: ['guest', { var: 'user.groups' }] },
					{ '>': [{ var: 'booking.durationMinutes' }, 120] },
				],
			},
		},
		onCheckImpact: async (request) => ruleImpactOp(request).body,
	},
} satisfies Meta<typeof RuleImpactPanel>;

export default meta;
type Story = StoryObj<typeof meta>;

// Click "Test impact" then "Check impact" to see how many of the demo's
// seeded bookings this deny rule's condition matches.
export const DenyRule: Story = {};

export const RequireApprovalRule: Story = {
	args: {
		draft: {
			scope: {},
			consequence: 'require_approval',
			when: { '>': [{ var: 'booking.durationMinutes' }, 240] },
		},
	},
};

export const NoBookingsAffected: Story = {
	args: {
		draft: {
			scope: {},
			consequence: 'deny',
			when: { in: ['staff', { var: 'user.groups' }] },
		},
	},
};
