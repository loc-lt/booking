import type { Extra, ExtraSelection } from '@booking-core/api-client';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { BookingExtrasPicker } from './booking-extras';

const extras: Extra[] = [
	{
		id: 'snacks',
		siteId: 'site',
		name: 'Snack box',
		kind: 'item',
		unitPriceMinor: 50000,
		maxQuantity: 10,
		active: true,
		currency: 'VND',
	},
	{
		id: 'projector',
		siteId: 'site',
		name: 'Projector',
		kind: 'resource',
		resourceId: 'projector-resource',
		unitPriceMinor: 100000,
		maxQuantity: 1,
		active: true,
		currency: 'VND',
	},
];
const meta = {
	title: 'booking-ui/BookingExtrasPicker',
	component: BookingExtrasPicker,
	args: { extras, value: [], onChange: () => {} },
} satisfies Meta<typeof BookingExtrasPicker>;
export default meta;
type Story = StoryObj<typeof meta>;
function Demo() {
	const [value, setValue] = useState<ExtraSelection[]>([]);
	return <BookingExtrasPicker extras={extras} value={value} onChange={setValue} />;
}
export const ServicesAndEquipment: Story = { render: () => <Demo /> };
export const Empty: Story = { args: { extras: [] } };
