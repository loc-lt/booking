import type { Meta, StoryObj } from '@storybook/react-vite';
import { type ComponentProps, useState } from 'react';
import type { RuleConditionClause } from './condition';
import { RuleConditionFields } from './rule-condition-fields';

const meta = {
	title: 'rules-editor/RuleConditionFields',
	component: RuleConditionFields,
	tags: ['autodocs'],
	parameters: { layout: 'padded' },
	args: {
		idPrefix: 'story',
		value: [],
		onChange: () => {},
	},
} satisfies Meta<typeof RuleConditionFields>;

export default meta;
type Story = StoryObj<typeof meta>;

function RuleConditionFieldsDemo(args: ComponentProps<typeof RuleConditionFields>) {
	const [clauses, setClauses] = useState<RuleConditionClause[]>(args.value);
	return <RuleConditionFields {...args} value={clauses} onChange={setClauses} />;
}

export const NoCondition: Story = {
	args: { value: [] },
	render: (args) => <RuleConditionFieldsDemo {...args} />,
};

// docs/examples/rule.json's "guests max 2h" condition.
export const GroupClause: Story = {
	args: { value: [{ kind: 'group', mode: 'is', groups: ['guest'] }] },
	render: (args) => <RuleConditionFieldsDemo {...args} />,
};

export const GroupIsNotClause: Story = {
	args: { value: [{ kind: 'group', mode: 'is_not', groups: ['guest'] }] },
	render: (args) => <RuleConditionFieldsDemo {...args} />,
};

export const StartsWithinClause: Story = {
	args: { value: [{ kind: 'starts', mode: 'within', amount: '60', unit: 'minutes' }] },
	render: (args) => <RuleConditionFieldsDemo {...args} />,
};

export const ActiveBookingsClause: Story = {
	args: { value: [{ kind: 'active_bookings', maxCount: '3', windowDays: '7' }] },
	render: (args) => <RuleConditionFieldsDemo {...args} />,
};

export const MultipleClauses: Story = {
	args: {
		value: [
			{ kind: 'group', mode: 'is', groups: ['guest'] },
			{ kind: 'numeric', field: 'booking.durationMinutes', operator: '>', value: '240' },
		],
	},
	render: (args) => <RuleConditionFieldsDemo {...args} />,
};
