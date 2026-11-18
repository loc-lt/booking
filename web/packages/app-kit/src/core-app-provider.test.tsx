// Renders the component because the behavior under test — withholding render
// until mocking is ready — is a state transition driven by an async effect,
// not a pure computation.
import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RuntimeConfig } from './config';
import { CoreAppProvider } from './core-app-provider';

const originalConfig = window.__CONFIG__;

function setConfig(overrides: Partial<RuntimeConfig> = {}) {
	window.__CONFIG__ = {
		app: 'test',
		apiUrl: '',
		apiMode: 'mock',
		posthogKey: '',
		sentryDsn: '',
		...overrides,
	};
}

let resolveMocking: () => void;

vi.mock('./mocking', () => ({
	startMocking: vi.fn(
		() =>
			new Promise<void>((resolve) => {
				resolveMocking = resolve;
			}),
	),
}));
vi.mock('./tracking', () => ({ initTracking: vi.fn() }));

beforeEach(() => {
	window.matchMedia = vi.fn().mockReturnValue({
		matches: false,
		addEventListener: vi.fn(),
		removeEventListener: vi.fn(),
	});
});

afterEach(() => {
	window.__CONFIG__ = originalConfig;
	vi.clearAllMocks();
});

describe('CoreAppProvider', () => {
	it('renders immediately when apiMode is "real"', () => {
		setConfig({ apiMode: 'real' });

		render(
			<CoreAppProvider appName='console'>
				<p>App content</p>
			</CoreAppProvider>,
		);

		expect(screen.getByText('App content')).toBeInTheDocument();
	});

	it('withholds rendering until mocking is ready when apiMode is "mock"', async () => {
		setConfig({ apiMode: 'mock' });

		render(
			<CoreAppProvider appName='console'>
				<p>App content</p>
			</CoreAppProvider>,
		);

		expect(screen.queryByText('App content')).not.toBeInTheDocument();

		resolveMocking();

		expect(await screen.findByText('App content')).toBeInTheDocument();
	});
});
