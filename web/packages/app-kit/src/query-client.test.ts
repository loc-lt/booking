import { afterEach, describe, expect, it } from 'vitest';
import type { RuntimeConfig } from './config';
import { createQueryClient, DEFAULT_STALE_TIME_MINUTES } from './query-client';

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

afterEach(() => {
	window.__CONFIG__ = originalConfig;
});

describe('createQueryClient', () => {
	it('uses DEFAULT_STALE_TIME_MINUTES when staleTimeMinutes is not configured', () => {
		setConfig();
		const client = createQueryClient();
		expect(client.getDefaultOptions().queries?.staleTime).toBe(DEFAULT_STALE_TIME_MINUTES * 60_000);
	});

	it('uses the configured staleTimeMinutes when set', () => {
		setConfig({ staleTimeMinutes: 10 });
		const client = createQueryClient();
		expect(client.getDefaultOptions().queries?.staleTime).toBe(10 * 60_000);
	});

	it('disables refetchOnWindowFocus and retry', () => {
		setConfig();
		const client = createQueryClient();
		const queries = client.getDefaultOptions().queries;
		expect(queries?.refetchOnWindowFocus).toBe(false);
		expect(queries?.retry).toBe(false);
	});
});
