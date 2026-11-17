import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './select';

describe('Select value labels', () => {
	it('renders the option label for an opaque selected value', () => {
		const siteId = '0193f4c2-8b4c-7d4f-9f3b-3b1d8e7f6a5c';

		render(
			<Select value={siteId}>
				<SelectTrigger>
					<SelectValue />
				</SelectTrigger>
				<SelectContent>
					<SelectItem value={siteId}>Hà Nội</SelectItem>
				</SelectContent>
			</Select>,
		);

		const trigger = screen.getByRole('combobox');
		expect(trigger).toHaveTextContent('Hà Nội');
		expect(trigger).not.toHaveTextContent(siteId);
	});
});
