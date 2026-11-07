// Renders the component (rather than a pure function) because the behavior
// under test is a timer-driven state machine — click, disable, count down,
// re-enable — not a pure computation. Uses fireEvent (not userEvent) because
// userEvent's own internal delays deadlock under fake timers. Assertions only
// check the disabled state and click handler, never layout or styling.
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CooldownButton } from './cooldown-button';
import '@testing-library/jest-dom/vitest';

beforeEach(() => {
	vi.useFakeTimers();
});

afterEach(() => {
	vi.useRealTimers();
});

describe('CooldownButton', () => {
	it('calls onClick and then disables itself for cooldownSeconds', () => {
		const onClick = vi.fn();
		render(
			<CooldownButton cooldownSeconds={3} onClick={onClick}>
				Send
			</CooldownButton>,
		);

		fireEvent.click(screen.getByRole('button'));

		expect(onClick).toHaveBeenCalledTimes(1);
		expect(screen.getByRole('button')).toBeDisabled();
	});

	it('re-enables once the cooldown elapses', () => {
		render(
			<CooldownButton cooldownSeconds={3} onClick={vi.fn()}>
				Send
			</CooldownButton>,
		);

		fireEvent.click(screen.getByRole('button'));
		expect(screen.getByRole('button')).toBeDisabled();

		act(() => {
			vi.advanceTimersByTime(3000);
		});

		expect(screen.getByRole('button')).not.toBeDisabled();
	});

	it('does not start a cooldown when cooldownSeconds is 0', () => {
		render(
			<CooldownButton cooldownSeconds={0} onClick={vi.fn()}>
				Send
			</CooldownButton>,
		);

		fireEvent.click(screen.getByRole('button'));

		expect(screen.getByRole('button')).not.toBeDisabled();
	});
});
