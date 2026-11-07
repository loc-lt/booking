// Renders the real component because the behavior under test — sending
// baseVersion for optimistic concurrency, and branching STALE_VERSION vs any
// other error code into a different message — only happens through the
// component's own save wiring. The api-client hooks are mocked, same pattern
// as booking-details-modal.test.tsx, so this only exercises this component's
// own logic, not the network layer.
import {
	ApiError,
	type ResourceType,
	useCreateResource,
	useListResources,
	useUpdateResourceType,
} from '@booking-core/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ResourceTypeCard } from './resource-type-card';
import '@testing-library/jest-dom/vitest';

vi.mock('@booking-core/api-client', async (importOriginal) => {
	const actual = await importOriginal<typeof import('@booking-core/api-client')>();
	return {
		...actual,
		useCreateResource: vi.fn(),
		useListResources: vi.fn(),
		useUpdateResourceType: vi.fn(),
	};
});

function makeResourceType(overrides: Partial<ResourceType> = {}): ResourceType {
	return {
		id: 'type-1',
		key: 'phone_booth',
		label: 'Phone booth',
		version: 3,
		fields: [],
		flowConfig: {
			confirmation: 'instant',
			checkIn: { required: true, opensMinutesBefore: 15, noShowAfterMinutes: 15 },
			cancellation: { allowedUntilMinutesBefore: 60 },
		},
		availabilityConfig: { slotMinutes: 15 },
		createdAt: '2026-01-01T00:00:00Z',
		updatedAt: '2026-01-01T00:00:00Z',
		...overrides,
	};
}

function renderCard(resourceType: ResourceType) {
	const queryClient = new QueryClient();
	return render(
		<QueryClientProvider client={queryClient}>
			<ResourceTypeCard resourceType={resourceType} />
		</QueryClientProvider>,
	);
}

beforeEach(() => {
	vi.mocked(useListResources).mockReturnValue({
		data: { data: [], nextCursor: null },
	} as unknown as ReturnType<typeof useListResources>);
	vi.mocked(useCreateResource).mockReturnValue({
		mutate: vi.fn(),
		isPending: false,
		error: null,
	} as unknown as ReturnType<typeof useCreateResource>);
});

describe('ResourceTypeCard flow config save', () => {
	it('sends the current version as baseVersion for optimistic concurrency', async () => {
		const user = userEvent.setup();
		const mutate = vi.fn();
		vi.mocked(useUpdateResourceType).mockReturnValue({
			mutate,
			isPending: false,
			error: null,
		} as unknown as ReturnType<typeof useUpdateResourceType>);

		renderCard(makeResourceType({ version: 3 }));

		await user.click(screen.getByRole('button', { name: /Edit flow config/ }));
		await user.click(screen.getByRole('button', { name: /^Save$/ }));

		expect(mutate).toHaveBeenCalledWith(
			expect.objectContaining({ data: expect.objectContaining({ baseVersion: 3 }) }),
			expect.anything(),
		);
	});

	it('shows a specific message for a STALE_VERSION conflict', async () => {
		const user = userEvent.setup();
		vi.mocked(useUpdateResourceType).mockReturnValue({
			mutate: vi.fn(),
			isPending: false,
			error: new ApiError(409, 'STALE_VERSION', {}),
		} as unknown as ReturnType<typeof useUpdateResourceType>);

		renderCard(makeResourceType());
		await user.click(screen.getByRole('button', { name: /Edit flow config/ }));

		expect(
			screen.getByText('Someone else changed this resource type — reload to see their change.'),
		).toBeInTheDocument();
	});

	it('shows a generic message for any other error code', async () => {
		const user = userEvent.setup();
		vi.mocked(useUpdateResourceType).mockReturnValue({
			mutate: vi.fn(),
			isPending: false,
			error: new ApiError(500, 'INTERNAL_ERROR', {}),
		} as unknown as ReturnType<typeof useUpdateResourceType>);

		renderCard(makeResourceType());
		await user.click(screen.getByRole('button', { name: /Edit flow config/ }));

		expect(
			screen.getByText(/Couldn't save the flow config \(INTERNAL_ERROR\)/),
		).toBeInTheDocument();
	});
});
