import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RuntimeConfig } from './config';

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

vi.mock('@booking-core/api-client', () => ({ getConfiguredTenantId: () => 'tenant-1' }));
vi.mock('posthog-js', () => ({
	default: { init: vi.fn(), register: vi.fn(), capture: vi.fn() },
}));
vi.mock('@sentry/react', () => ({ init: vi.fn(), captureException: vi.fn() }));

afterEach(() => {
	window.__CONFIG__ = originalConfig;
	vi.clearAllMocks();
});

describe('trackEvent', () => {
	it('sends to PostHog when a key is configured', async () => {
		setConfig({ posthogKey: 'ph-key' });
		const posthog = (await import('posthog-js')).default;

		const { trackEvent } = await import('./tracking');
		trackEvent('booking_created', { id: '1' });

		expect(posthog.capture).toHaveBeenCalledWith('booking_created', { id: '1' });
	});

	it('logs to the console instead when no PostHog key is configured', async () => {
		setConfig({ posthogKey: '' });
		const posthog = (await import('posthog-js')).default;
		const debugSpy = vi.spyOn(console, 'debug').mockImplementation(() => undefined);

		const { trackEvent } = await import('./tracking');
		trackEvent('booking_created');

		expect(posthog.capture).not.toHaveBeenCalled();
		expect(debugSpy).toHaveBeenCalledWith('[tracking]', 'booking_created', undefined);
		debugSpy.mockRestore();
	});
});

describe('captureError', () => {
	it('reports to Sentry when a DSN is configured', async () => {
		setConfig({ sentryDsn: 'dsn' });
		const Sentry = await import('@sentry/react');

		const { captureError } = await import('./tracking');
		const error = new Error('boom');
		captureError(error);

		expect(Sentry.captureException).toHaveBeenCalledWith(error);
	});

	it('is a no-op when no DSN is configured', async () => {
		setConfig({ sentryDsn: '' });
		const Sentry = await import('@sentry/react');

		const { captureError } = await import('./tracking');
		captureError(new Error('boom'));

		expect(Sentry.captureException).not.toHaveBeenCalled();
	});
});

describe('initTracking', () => {
	beforeEach(() => {
		vi.resetModules();
	});

	it('initializes PostHog and Sentry once, even if called again', async () => {
		setConfig({ posthogKey: 'ph-key', sentryDsn: 'dsn' });
		const posthog = (await import('posthog-js')).default;
		const Sentry = await import('@sentry/react');

		const { initTracking } = await import('./tracking');
		initTracking('console');
		initTracking('console');

		expect(posthog.init).toHaveBeenCalledTimes(1);
		expect(Sentry.init).toHaveBeenCalledTimes(1);
	});

	it('skips PostHog/Sentry init when no keys are configured', async () => {
		setConfig({ posthogKey: '', sentryDsn: '' });
		const posthog = (await import('posthog-js')).default;
		const Sentry = await import('@sentry/react');

		const { initTracking } = await import('./tracking');
		initTracking('console');

		expect(posthog.init).not.toHaveBeenCalled();
		expect(Sentry.init).not.toHaveBeenCalled();
	});
});
