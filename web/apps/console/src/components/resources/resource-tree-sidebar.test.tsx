import type { Resource, ResourceType } from '@booking-core/api-client';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ResourceTreeSidebar } from './resource-tree-sidebar';

const ROOM_TYPE = {
	id: 'rooms',
	key: 'rooms',
	label: 'Rooms',
} as ResourceType;
const ROOM = {
	id: 'room-a',
	label: 'Room A',
	resourceTypeId: ROOM_TYPE.id,
	status: 'active',
} as Resource;
const RESOURCES_BY_TYPE = new Map([[ROOM_TYPE.id, [ROOM]]]);

describe('ResourceTreeSidebar', () => {
	it('uses a type row as an expander when type selection is not supplied', () => {
		const onSelectResource = vi.fn();
		render(
			<ResourceTreeSidebar
				onSelectResource={onSelectResource}
				resourceBadges={new Map([[ROOM.id, 2]])}
				resourceTypeBadges={new Map([[ROOM_TYPE.id, 2]])}
				resourceTypes={[ROOM_TYPE]}
				resourcesByTypeId={RESOURCES_BY_TYPE}
			/>,
		);

		expect(screen.queryByRole('button', { name: 'Room A' })).not.toBeInTheDocument();
		fireEvent.click(screen.getByText('Rooms'));
		expect(screen.getByRole('button', { name: /Room A/ })).toBeInTheDocument();
		expect(onSelectResource).not.toHaveBeenCalled();

		fireEvent.click(screen.getByRole('button', { name: /Room A/ }));
		expect(onSelectResource).toHaveBeenCalledWith(ROOM_TYPE.id, ROOM.id);
		expect(screen.getAllByLabelText('2 resources')).toHaveLength(2);
	});

	it('keeps resource-management type selection separate from chevron expansion', () => {
		const onSelectResourceType = vi.fn();
		render(
			<ResourceTreeSidebar
				onSelectResource={() => {}}
				onSelectResourceType={onSelectResourceType}
				resourceTypes={[ROOM_TYPE]}
				resourcesByTypeId={RESOURCES_BY_TYPE}
			/>,
		);

		fireEvent.click(screen.getByText('Rooms'));
		expect(onSelectResourceType).toHaveBeenCalledWith(ROOM_TYPE.id);
		expect(screen.queryByRole('button', { name: 'Room A' })).not.toBeInTheDocument();

		fireEvent.click(screen.getByRole('button', { name: 'Expand Rooms' }));
		expect(screen.getByRole('button', { name: 'Room A' })).toBeInTheDocument();
	});
});
