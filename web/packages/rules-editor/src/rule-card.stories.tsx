import type { Rule } from '@booking-core/api-client';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { RuleCard } from './rule-card';

const BASE_RULE: Rule = {
	id: 'rule-1',
	label: 'Guests book at most 2 hours',
	scope: { resourceTypeId: 'phone-booth' },
	consequence: 'deny',
	priority: 10,
	when: {
		and: [
			{ in: ['guest', { var: 'user.groups' }] },
			{ '>': [{ var: 'booking.durationMinutes' }, 120] },
		],
	},
	enabled: true,
	version: 1,
	createdAt: '2026-10-28T09:00:00+07:00',
	updatedAt: '2026-10-28T09:00:00+07:00',
};

const meta = {
	title: 'rules-editor/RuleCard',
	component: RuleCard,
	tags: ['autodocs'],
	parameters: { layout: 'padded' },
	args: {
		rule: BASE_RULE,
		resourceTypeLabel: 'Phone booth',
		onEdit: () => {},
		onDelete: () => {},
		onToggleEnabled: () => {},
	},
} satisfies Meta<typeof RuleCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const DenyWithCondition: Story = {};

export const DenyAlwaysApplies: Story = {
	args: {
		rule: {
			...BASE_RULE,
			label: 'Phone booths closed for maintenance',
			when: undefined,
		},
	},
};

export const RequireApprovalRule: Story = {
	args: {
		rule: {
			...BASE_RULE,
			label: 'Bookings over 4 hours need approval',
			consequence: 'require_approval',
			when: { '>': [{ var: 'booking.durationMinutes' }, 240] },
		},
	},
};

export const ScopedToOneResource: Story = {
	args: {
		rule: { ...BASE_RULE, scope: { resourceId: 'room-a' } },
		resourceLabel: 'Meeting Room A',
		resourceTypeLabel: undefined,
	},
};

export const ScopedToWholeTenant: Story = {
	args: { rule: { ...BASE_RULE, scope: {} }, resourceTypeLabel: undefined },
};

export const Disabled: Story = {
	args: { rule: { ...BASE_RULE, enabled: false } },
};
