// The result text and error-handling cases render the component (rather than
// testing a pure function) because they're driven by the async onCheckImpact
// state machine, not a pure computation. Assertions only check the rendered
// message text that reflects the result/error, never layout or styling.
import type { RuleImpactRequest, RuleImpactResult } from '@booking-core/api-client';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { RuleImpactPanel, toIsoString } from './rule-impact-panel';
import '@testing-library/jest-dom/vitest';

describe('toIsoString', () => {
	it('converts a DateTimePicker value to an ISO string', () => {
		const iso = toIsoString('2026-12-15 09:30:00');
		expect(iso).toBe(new Date('2026-12-15T09:30:00').toISOString());
	});

	it('returns undefined for an unparsable value', () => {
		expect(toIsoString('not a date')).toBeUndefined();
	});
});

const DRAFT: Pick<RuleImpactRequest, 'scope' | 'consequence' | 'when'> = {
	scope: {},
	consequence: 'deny',
	when: null,
};

function result(overrides: Partial<RuleImpactResult> = {}): RuleImpactResult {
	return { affectedCount: 2, bookingsInRange: 5, decision: 'deny', ...overrides };
}

async function openAndCheckImpact(user: ReturnType<typeof userEvent.setup>) {
	await user.click(screen.getByRole('button', { name: /Test impact/ }));
	await user.click(screen.getByRole('button', { name: /Check impact/ }));
}

describe('RuleImpactPanel', () => {
	it('reports a "deny" decision as bookings that would be rejected', async () => {
		const user = userEvent.setup();
		const onCheckImpact = vi.fn().mockResolvedValue(result({ decision: 'deny' }));
		render(<RuleImpactPanel draft={DRAFT} onCheckImpact={onCheckImpact} idPrefix='test' />);

		await openAndCheckImpact(user);

		expect(
			await screen.findByText(/2 of 5 bookings in this range would be rejected\./),
		).toBeInTheDocument();
	});

	it('reports a "require_approval" decision, and singularizes "booking" when the range has exactly one', async () => {
		const user = userEvent.setup();
		const onCheckImpact = vi
			.fn()
			.mockResolvedValue(
				result({ affectedCount: 1, bookingsInRange: 1, decision: 'require_approval' }),
			);
		render(<RuleImpactPanel draft={DRAFT} onCheckImpact={onCheckImpact} idPrefix='test' />);

		await openAndCheckImpact(user);

		expect(
			await screen.findByText(/1 of 1 booking in this range would newly require approval\./),
		).toBeInTheDocument();
	});

	it('shows a generic error message when the impact check fails', async () => {
		const user = userEvent.setup();
		const onCheckImpact = vi.fn().mockRejectedValue(new Error('network error'));
		render(<RuleImpactPanel draft={DRAFT} onCheckImpact={onCheckImpact} idPrefix='test' />);

		await openAndCheckImpact(user);

		expect(await screen.findByText("Couldn't check this rule's impact.")).toBeInTheDocument();
	});
});
