// Render the form to verify name validation, generated mutation payloads, and
// server errors through the actual React Hook Form submit wiring.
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

describe('CreateResourceTypeForm', () => {
	it('submits a key derived from the latest name without manual key entry', async () => {
		const user = userEvent.setup();
		const mutate = vi.fn();
		vi.mocked(useCreateResourceType).mockReturnValue({
			mutate,
			isPending: false,
			error: null,
		} as unknown as ReturnType<typeof useCreateResourceType>);
		renderForm();

		expect(screen.queryByLabelText('Key')).not.toBeInTheDocument();
		const name = screen.getByLabelText('Name');
		await user.type(name, 'Phone booth');
		await user.clear(name);
		await user.type(name, '  Phòng họp Đẹp  ');
		await user.click(screen.getByRole('button', { name: /Create resource type/ }));

		expect(mutate).toHaveBeenCalledTimes(1);
		expect(mutate).toHaveBeenCalledWith(
			{ data: expect.objectContaining({ label: 'Phòng họp Đẹp', key: 'phong_hop_dep' }) },
			expect.any(Object),
		);
	});

	it.each([
		['   ', 'Name is required'],
		['123 !!!', 'Include at least one Latin letter in the name'],
	])('prevents submitting an unusable name: %j', async (name, message) => {
		const user = userEvent.setup();
		const mutate = vi.fn();
		vi.mocked(useCreateResourceType).mockReturnValue({
			mutate,
			isPending: false,
			error: null,
		} as unknown as ReturnType<typeof useCreateResourceType>);
		renderForm();
		await user.type(screen.getByLabelText('Name'), name);
		await user.click(screen.getByRole('button', { name: /Create resource type/ }));
		expect(await screen.findByText(message)).toBeInTheDocument();
		expect(mutate).not.toHaveBeenCalled();
	});

	it('shows actionable name feedback when the generated key conflicts', async () => {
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

		await user.type(screen.getByLabelText('Name'), 'Phone booth');
		await user.click(screen.getByRole('button', { name: /Create resource type/ }));

		expect(
			await screen.findByText('This name produces an unavailable key. Try a different name.'),
		).toBeInTheDocument();
	});

	it('shows backend custom-field key errors beside the field name', async () => {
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

		await user.type(screen.getByLabelText('Name'), 'Phone booth');
		await user.click(screen.getByText('Custom fields'));
		await user.click(screen.getByRole('button', { name: 'Add custom field' }));
		await user.type(screen.getByLabelText('Name', { selector: '#field-0-label' }), 'Floor');
		await user.click(screen.getByRole('button', { name: /Create resource type/ }));

		expect(mutate).toHaveBeenCalledTimes(1);
		expect(
			await screen.findByText('This field name produces an unavailable key. Try a different name.'),
		).toBeInTheDocument();
	});

	it('submits a custom-field key from its edited name', async () => {
		const user = userEvent.setup();
		const mutate = vi.fn();
		vi.mocked(useCreateResourceType).mockReturnValue({
			mutate,
			isPending: false,
			error: null,
		} as unknown as ReturnType<typeof useCreateResourceType>);
		renderForm();
		await user.type(screen.getByLabelText('Name'), 'Meeting room');
		await user.click(screen.getByText('Custom fields'));
		await user.click(screen.getByRole('button', { name: 'Add custom field' }));
		const name = screen.getByLabelText('Name', { selector: '#field-0-label' });
		await user.type(name, 'Floor');
		await user.clear(name);
		await user.type(name, 'Số người');
		expect(screen.queryByLabelText('Key')).not.toBeInTheDocument();
		await user.click(screen.getByRole('button', { name: /Create resource type/ }));
		expect(mutate).toHaveBeenCalledWith(
			{
				data: expect.objectContaining({
					fields: [expect.objectContaining({ label: 'Số người', key: 'so_nguoi' })],
				}),
			},
			expect.any(Object),
		);
	});

	it.each([
		[['Floor', 'Flóor'], 'This name produces the same key as another field. Try a different name.'],
		[['123 !!!'], 'Include at least one Latin letter in the name'],
	])('rejects unusable custom-field names: %j', async (names, message) => {
		const user = userEvent.setup();
		const mutate = vi.fn();
		vi.mocked(useCreateResourceType).mockReturnValue({
			mutate,
			isPending: false,
			error: null,
		} as unknown as ReturnType<typeof useCreateResourceType>);
		renderForm();
		await user.type(screen.getByLabelText('Name'), 'Meeting room');
		await user.click(screen.getByText('Custom fields'));
		for (const [index, name] of names.entries()) {
			await user.click(screen.getByRole('button', { name: 'Add custom field' }));
			await user.type(screen.getByLabelText('Name', { selector: `#field-${index}-label` }), name);
		}
		await user.click(screen.getByRole('button', { name: /Create resource type/ }));
		expect(await screen.findByText(message)).toBeInTheDocument();
		expect(mutate).not.toHaveBeenCalled();
	});

	it('shows a generic banner for a non-VALIDATION_FAILED mutation error', () => {
		vi.mocked(useCreateResourceType).mockReturnValue({
			mutate: vi.fn(),
			isPending: false,
			error: new ApiError(500, 'UNKNOWN_ERROR', {}),
		} as unknown as ReturnType<typeof useCreateResourceType>);

		renderForm();

		expect(
			screen.getByText(/Couldn't create the resource type \(UNKNOWN_ERROR\)/),
		).toBeInTheDocument();
	});
});
