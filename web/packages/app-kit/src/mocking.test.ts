import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const start = vi.fn().mockResolvedValue(undefined);
const setupWorker = vi.fn(() => ({ start }));

vi.mock('@booking-core/api-client', () => ({ handlers: [] }));
vi.mock('msw/browser', () => ({ setupWorker }));

beforeEach(() => {
	vi.resetModules();
	setupWorker.mockClear();
	start.mockClear();
});

afterEach(() => {
	vi.clearAllMocks();
});

describe('startMocking', () => {
	it('starts the MSW worker with the shared handlers', async () => {
		const { startMocking } = await import('./mocking');
		await startMocking();

		expect(setupWorker).toHaveBeenCalledTimes(1);
		expect(start).toHaveBeenCalledWith({ onUnhandledRequest: 'bypass' });
	});

	it('only starts the worker once, even when called again', async () => {
		const { startMocking } = await import('./mocking');
		await startMocking();
		await startMocking();

		expect(setupWorker).toHaveBeenCalledTimes(1);
		expect(start).toHaveBeenCalledTimes(1);
	});
});
