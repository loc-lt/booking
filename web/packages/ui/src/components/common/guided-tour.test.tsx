// Renders the component because the behavior under test is step-by-step
// navigation state (current step, onEnter-once, finish/skip/escape wiring),
// not a pure computation. Every step uses target: null to skip the
// spotlight-positioning path entirely — that measurement/placement math is
// visual layout, not covered here. Assertions only check which step's
// content is shown and which callback fired, never layout or styling.
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { GuidedTour, type GuidedTourStep } from './guided-tour';
import '@testing-library/jest-dom/vitest';

function steps(
	onEnterStep1: () => void = vi.fn(),
	onEnterStep2: () => void = vi.fn(),
): GuidedTourStep[] {
	return [
		{ id: 'step-1', title: 'Step 1', content: 'First step', target: null, onEnter: onEnterStep1 },
		{ id: 'step-2', title: 'Step 2', content: 'Second step', target: null, onEnter: onEnterStep2 },
	];
}

describe('GuidedTour', () => {
	it('shows the first step and calls its onEnter once', () => {
		const onEnterStep1 = vi.fn();
		render(<GuidedTour onOpenChange={vi.fn()} open steps={steps(onEnterStep1)} />);

		expect(screen.getByText('Step 1')).toBeInTheDocument();
		expect(onEnterStep1).toHaveBeenCalledTimes(1);
	});

	it("advances to the next step on Next, calling that step's onEnter once", async () => {
		const user = userEvent.setup();
		const onEnterStep2 = vi.fn();
		render(<GuidedTour onOpenChange={vi.fn()} open steps={steps(vi.fn(), onEnterStep2)} />);

		await user.click(screen.getByRole('button', { name: /Next/ }));

		expect(screen.getByText('Step 2')).toBeInTheDocument();
		expect(onEnterStep2).toHaveBeenCalledTimes(1);
	});

	it('hides Back on the first step and shows Finish (not Next) on the last', async () => {
		const user = userEvent.setup();
		render(<GuidedTour onOpenChange={vi.fn()} open steps={steps()} />);

		expect(screen.queryByRole('button', { name: /Back/ })).not.toBeInTheDocument();

		await user.click(screen.getByRole('button', { name: /Next/ }));

		expect(screen.getByRole('button', { name: /Back/ })).toBeInTheDocument();
		expect(screen.getByRole('button', { name: /Finish/ })).toBeInTheDocument();
	});

	it('goes back to the previous step on Back', async () => {
		const user = userEvent.setup();
		render(<GuidedTour onOpenChange={vi.fn()} open steps={steps()} />);

		await user.click(screen.getByRole('button', { name: /Next/ }));
		await user.click(screen.getByRole('button', { name: /Back/ }));

		expect(screen.getByText('Step 1')).toBeInTheDocument();
	});

	it('calls onOpenChange(false) when Finish is clicked on the last step', async () => {
		const user = userEvent.setup();
		const onOpenChange = vi.fn();
		render(<GuidedTour onOpenChange={onOpenChange} open steps={steps()} />);

		await user.click(screen.getByRole('button', { name: /Next/ }));
		await user.click(screen.getByRole('button', { name: /Finish/ }));

		expect(onOpenChange).toHaveBeenCalledWith(false);
	});

	it('calls onOpenChange(false) when Skip is clicked', async () => {
		const user = userEvent.setup();
		const onOpenChange = vi.fn();
		render(<GuidedTour onOpenChange={onOpenChange} open steps={steps()} />);

		await user.click(screen.getByRole('button', { name: /Skip/ }));

		expect(onOpenChange).toHaveBeenCalledWith(false);
	});

	it('renders nothing when closed', () => {
		render(<GuidedTour onOpenChange={vi.fn()} open={false} steps={steps()} />);

		expect(screen.queryByText('Step 1')).not.toBeInTheDocument();
	});
});
