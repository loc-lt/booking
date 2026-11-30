import type { FieldDefinition } from '@booking-core/api-client';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { expect, it } from 'vitest';
import { FieldDefinitionsEditor } from './field-definitions-editor';
import '@testing-library/jest-dom/vitest';

function Builder() {
	const [fields, setFields] = useState<FieldDefinition[]>([
		{ key: 'purpose', label: 'Purpose', type: 'text', scope: 'booking', required: true },
		{ key: 'attendees', label: 'Attendees', type: 'integer', scope: 'booking' },
	]);
	return (
		<>
			<FieldDefinitionsEditor
				value={fields}
				onChange={setFields}
				fixedScope='booking'
				reorderable
				collapsible
				persistedKeys={['purpose', 'attendees']}
			/>
			<output data-testid='definitions'>{JSON.stringify(fields)}</output>
		</>
	);
}
it('edits one question at a time and preserves published keys after renaming and reordering', async () => {
	const user = userEvent.setup();
	render(<Builder />);
	expect(screen.getAllByLabelText('Name')).toHaveLength(1);
	await user.click(screen.getByRole('button', { name: /Question 2: Attendees/ }));
	await user.clear(screen.getByLabelText('Name'));
	await user.type(screen.getByLabelText('Name'), 'People attending');
	await user.click(screen.getByRole('button', { name: 'Move up' }));
	const fields = JSON.parse(screen.getByTestId('definitions').textContent ?? '[]');
	expect(fields.map((field: FieldDefinition) => field.key)).toEqual(['attendees', 'purpose']);
	expect(fields[0].label).toBe('People attending');
	expect(screen.getByLabelText('Name')).toHaveValue('People attending');
});
it('keeps validation optional and opens a new question when added', async () => {
	const user = userEvent.setup();
	render(<Builder />);
	const summary = screen.getByText('Validation rules');
	expect(summary.closest('details')).not.toHaveAttribute('open');
	await user.click(summary);
	expect(summary.closest('details')).toHaveAttribute('open');
	await user.click(screen.getByRole('button', { name: 'Add question' }));
	expect(screen.getByLabelText('Name')).toHaveValue('');
	await user.type(screen.getByLabelText('Name'), 'Arrival notes');
	const fields = JSON.parse(screen.getByTestId('definitions').textContent ?? '[]');
	expect(fields[2]).toMatchObject({ key: 'arrival_notes', scope: 'booking' });
	expect(screen.queryByText('Collected from')).not.toBeInTheDocument();
});

function ChoiceBuilder({
	type = 'select',
	collapsible = true,
}: {
	type?: 'select' | 'multi_select';
	collapsible?: boolean;
}) {
	const [fields, setFields] = useState<FieldDefinition[]>([
		{
			key: 'purpose',
			label: 'Purpose',
			type,
			scope: 'booking',
			options: [
				{ value: 'team', label: 'Team' },
				{ value: 'option_1', label: 'Client' },
			],
		},
	]);
	return (
		<>
			<FieldDefinitionsEditor
				value={fields}
				onChange={setFields}
				fixedScope='booking'
				collapsible={collapsible}
				persistedKeys={['purpose']}
			/>
			<output data-testid='choices'>{JSON.stringify(fields[0]?.options)}</output>
		</>
	);
}
it.each(['select', 'multi_select'] as const)(
	'generates %s option values and keeps existing values when names change',
	async (type) => {
		const user = userEvent.setup();
		render(<ChoiceBuilder type={type} collapsible={false} />);
		expect(screen.queryByPlaceholderText('value')).not.toBeInTheDocument();
		await user.clear(screen.getByRole('textbox', { name: 'Option 1' }));
		await user.type(screen.getByRole('textbox', { name: 'Option 1' }), 'Team workshop');
		await user.click(screen.getByRole('button', { name: 'Add option' }));
		await user.type(screen.getByRole('textbox', { name: 'Option 3' }), 'Interview');
		expect(JSON.parse(screen.getByTestId('choices').textContent ?? '[]')).toEqual([
			{ value: 'team', label: 'Team workshop' },
			{ value: 'option_1', label: 'Client' },
			{ value: 'interview', label: 'Interview' },
		]);
	},
);
