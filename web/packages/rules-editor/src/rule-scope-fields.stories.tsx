import type { RuleScope } from '@booking-core/api-client';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { type ComponentProps, useState } from 'react';
import { RuleScopeFields } from './rule-scope-fields';

const RESOURCE_TYPE_OPTIONS = [
	{ value: 'phone-booth', label: 'Phone booth' },
	{ value: 'meeting-room', label: 'Meeting room' },
];

const RESOURCE_OPTIONS = [
	{ value: 'booth-1', label: 'Phone Booth 1', resourceTypeId: 'phone-booth' },
	{ value: 'booth-2', label: 'Phone Booth 2', resourceTypeId: 'phone-booth' },
	{ value: 'room-a', label: 'Meeting Room A', resourceTypeId: 'meeting-room' },
];

const SITE_OPTIONS = [{ value: 'main-site', label: 'Main site' }];

const meta = {
	title: 'rules-editor/RuleScopeFields',
	component: RuleScopeFields,
	tags: ['autodocs'],
	parameters: { layout: 'padded' },
	args: {
		resourceTypeOptions: RESOURCE_TYPE_OPTIONS,
		resourceOptions: RESOURCE_OPTIONS,
		siteOptions: SITE_OPTIONS,
		idPrefix: 'story',
		value: {},
		onChange: () => {},
	},
} satisfies Meta<typeof RuleScopeFields>;

export default meta;
type Story = StoryObj<typeof meta>;

function RuleScopeFieldsDemo(args: ComponentProps<typeof RuleScopeFields>) {
	const [scope, setScope] = useState<RuleScope>(args.value);
	return <RuleScopeFields {...args} value={scope} onChange={setScope} />;
}

export const WholeTenant: Story = {
	args: { value: {} },
	render: (args) => <RuleScopeFieldsDemo {...args} />,
};

export const ResourceType: Story = {
	args: { value: { resourceTypeId: 'phone-booth' } },
	render: (args) => <RuleScopeFieldsDemo {...args} />,
};

export const SpecificResource: Story = {
	args: { value: { resourceId: 'room-a' } },
	render: (args) => <RuleScopeFieldsDemo {...args} />,
};

export const Site: Story = {
	args: { value: { siteId: 'main-site' } },
	render: (args) => <RuleScopeFieldsDemo {...args} />,
};

// With only one site, as in the real demo — no site picker to choose among.
export const SingleSiteOption: Story = {
	args: { value: {}, siteOptions: [{ value: 'main-site', label: 'Main site' }] },
	render: (args) => <RuleScopeFieldsDemo {...args} />,
};
