// Renders the real form (rather than unit-testing a pure function) because
// the behavior under test is how a submitted mutation's error routes into
// react-hook-form state — field-level for VALIDATION_FAILED, a top-level
// banner otherwise — which only happens through the component's own
// onSubmit/onError wiring. The api-client hooks are mocked, same pattern as
// booking-details-modal.test.tsx, so this only exercises this component's own
// error handling, not the network layer.
import { ApiError, useCreateResourceType, useListResourceTypes } from '@booking-core/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CreateResourceTypeForm } from './create-resource-type-form';
import '@testing-library/jest-dom/vitest';

vi.mock('@booking-core/api-client', async (importOriginal) => {
	const actual = await importOriginal<typeof import('@booking-core/api-client')>();
	return {
		...actual,
		useCreateResourceType: vi.fn(),
		useListResourceTypes: vi.fn(),
	};
});

function renderForm() {
	const queryClient = new QueryClient();
	return render(
		<QueryClientProvider client={queryClient}>
			<CreateResourceTypeForm />
		</QueryClientProvider>,
	);
}

beforeEach(() => {
	vi.mocked(useListResourceTypes).mockReturnValue({
		data: { data: [], nextCursor: null },
	} as unknown as ReturnType<typeof useListResourceTypes>);
});

describe('CreateResourceTypeForm submit errors', () => {
	it('routes a VALIDATION_FAILED field error to the matching form field', async () => {
		const user = userEvent.setup();
		const mutate = vi.fn((_vars, options) => {
			options?.onError?.(
				new ApiError(422, 'VALIDATION_FAILED', {
					errors: [{ field: 'key', message: 'Key is already used by another resource type.' }],
				}),
			);
		});
		vi.mocked(useCreateResourceType).mockReturnValue({
			mutate,
			isPending: false,
			error: null,
		} as unknown as ReturnType<typeof useCreateResourceType>);

		renderForm();

		await user.type(screen.getByLabelText('Label'), 'Phone booth');
		await user.type(screen.getByLabelText('Key'), 'phone_booth');
		await user.click(screen.getByRole('button', { name: /Create resource type/ }));

		expect(
			await screen.findByText('Key is already used by another resource type.'),
		).toBeInTheDocument();
	});

	it('ignores a VALIDATION_FAILED field error for a field this form has no control for', async () => {
		const user = userEvent.setup();
		const mutate = vi.fn((_vars, options) => {
			options?.onError?.(
				new ApiError(422, 'VALIDATION_FAILED', {
					errors: [{ field: 'fields[0].key', message: 'Duplicate field key.' }],
				}),
			);
		});
		vi.mocked(useCreateResourceType).mockReturnValue({
			mutate,
			isPending: false,
			error: null,
		} as unknown as ReturnType<typeof useCreateResourceType>);

		renderForm();

		await user.type(screen.getByLabelText('Label'), 'Phone booth');
		await user.type(screen.getByLabelText('Key'), 'phone_booth');
		await user.click(screen.getByRole('button', { name: /Create resource type/ }));

		expect(mutate).toHaveBeenCalledTimes(1);
		expect(screen.queryByText('Duplicate field key.')).not.toBeInTheDocument();
	});

	it('shows a generic banner for a non-VALIDATION_FAILED mutation error', () => {
		vi.mocked(useCreateResourceType).mockReturnValue({
			mutate: vi.fn(),
			isPending: false,
			error: new ApiError(500, 'INTERNAL_ERROR', {}),
		} as unknown as ReturnType<typeof useCreateResourceType>);

		renderForm();

		expect(
			screen.getByText(/Couldn't create the resource type \(INTERNAL_ERROR\)/),
		).toBeInTheDocument();
	});
});
