// Renders the component because the behavior under test — catching a thrown
// render error and reporting it — only fires through React's own error
// boundary lifecycle, not a pure computation.
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ErrorBoundary } from './error-boundary';
import { captureError } from './tracking';
import '@testing-library/jest-dom/vitest';

vi.mock('./tracking', () => ({ captureError: vi.fn() }));

function Bomb(): never {
	throw new Error('boom');
}

afterEach(() => {
	vi.clearAllMocks();
});

describe('ErrorBoundary', () => {
	it('renders children when nothing throws', () => {
		render(
			<ErrorBoundary>
				<p>All good</p>
			</ErrorBoundary>,
		);

		expect(screen.getByText('All good')).toBeInTheDocument();
	});

	it('shows the fallback and reports the error when a child throws', () => {
		// Suppress React's expected console.error noise for this intentional throw.
		const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

		render(
			<ErrorBoundary>
				<Bomb />
			</ErrorBoundary>,
		);

		expect(screen.getByText('Something went wrong')).toBeInTheDocument();
		expect(captureError).toHaveBeenCalledWith(expect.any(Error));

		consoleSpy.mockRestore();
	});
});
