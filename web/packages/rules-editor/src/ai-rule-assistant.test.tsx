// Renders the component (rather than testing parsePlainLanguageRule directly,
// already covered in plain-language.test.ts) because the behavior under test
// is the status transition and onGenerate wiring around that parse, not the
// parsing itself. Assertions only check the callback and the status message,
// never layout or styling.
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { AiRuleAssistant } from './ai-rule-assistant';
import '@testing-library/jest-dom/vitest';

describe('AiRuleAssistant', () => {
	it('calls onGenerate and shows the generated message for recognised text', async () => {
		const user = userEvent.setup();
		const onGenerate = vi.fn();
		render(<AiRuleAssistant onGenerate={onGenerate} />);

		await user.type(
			screen.getByLabelText('Describe the rule in plain language'),
			'Guests book at most 2 hours',
		);
		await user.click(screen.getByRole('button', { name: 'Generate draft' }));

		expect(onGenerate).toHaveBeenCalledTimes(1);
		expect(screen.getByText(/Based on:/)).toBeInTheDocument();
	});

	it('shows the unrecognised message and does not call onGenerate for unrecognised text', async () => {
		const user = userEvent.setup();
		const onGenerate = vi.fn();
		render(<AiRuleAssistant onGenerate={onGenerate} />);

		await user.type(
			screen.getByLabelText('Describe the rule in plain language'),
			'The sky is blue today',
		);
		await user.click(screen.getByRole('button', { name: 'Generate draft' }));

		expect(onGenerate).not.toHaveBeenCalled();
		expect(screen.getByText(/Couldn't recognise a rule in that/)).toBeInTheDocument();
	});
});
