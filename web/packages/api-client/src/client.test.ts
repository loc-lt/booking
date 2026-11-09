import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, apiFetch } from './client';

function jsonResponse(body: unknown, status = 200) {
	return new Response(JSON.stringify(body), {
		status,
		headers: { 'Content-Type': 'application/json' },
	});
}

describe('apiFetch', () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('retries without the signal when fetch rejects with a cross-realm AbortSignal mismatch', async () => {
		const fetchMock = vi
			.fn()
			.mockRejectedValueOnce(
				new TypeError(
					'RequestInit: Expected signal ("AbortSignal {}") to be an instance of AbortSignal.',
				),
			)
			.mockResolvedValueOnce(jsonResponse({ ok: true }));
		vi.stubGlobal('fetch', fetchMock);

		const result = await apiFetch({
			url: '/thing',
			method: 'GET',
			signal: new AbortController().signal,
		});

		expect(result).toEqual({ ok: true });
		expect(fetchMock).toHaveBeenCalledTimes(2);
		expect(fetchMock.mock.calls[1]?.[1]?.signal).toBeUndefined();
	});

	it('does not swallow an unrelated TypeError', async () => {
		const fetchMock = vi.fn().mockRejectedValueOnce(new TypeError('Failed to fetch'));
		vi.stubGlobal('fetch', fetchMock);

		await expect(
			apiFetch({ url: '/thing', method: 'GET', signal: new AbortController().signal }),
		).rejects.toThrow('Failed to fetch');
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it('surfaces a recognized problem-details code as-is', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn().mockResolvedValueOnce(jsonResponse({ code: 'SLOT_TAKEN' }, 409)),
		);

		const error = await apiFetch({ url: '/bookings', method: 'POST' }).catch((e) => e);
		expect(error).toBeInstanceOf(ApiError);
		expect((error as ApiError).code).toBe('SLOT_TAKEN');
	});

	it('falls back to UNAUTHENTICATED/FORBIDDEN by status when the body has no recognized code', async () => {
		vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(jsonResponse(null, 401)));
		const unauthenticated = await apiFetch({ url: '/thing', method: 'GET' }).catch((e) => e);
		expect((unauthenticated as ApiError).code).toBe('UNAUTHENTICATED');

		vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(jsonResponse({ message: 'nope' }, 403)));
		const forbidden = await apiFetch({ url: '/thing', method: 'GET' }).catch((e) => e);
		expect((forbidden as ApiError).code).toBe('FORBIDDEN');
	});

	it('falls back to the client-only UNKNOWN_ERROR for an unrecognized code and status', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn().mockResolvedValueOnce(jsonResponse({ code: 'SOMETHING_NEW' }, 500)),
		);

		const error = await apiFetch({ url: '/thing', method: 'GET' }).catch((e) => e);
		expect((error as ApiError).code).toBe('UNKNOWN_ERROR');
	});

	it('sends an Idempotency-Key on POST /bookings when the caller did not set one', async () => {
		const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse({ id: 'b1' }, 201));
		vi.stubGlobal('fetch', fetchMock);

		await apiFetch({ url: '/bookings', method: 'POST', data: {} });

		const sentHeaders = fetchMock.mock.calls[0]?.[1]?.headers as Headers;
		expect(sentHeaders.get('Idempotency-Key')).toBeTruthy();
	});

	it("doesn't override an Idempotency-Key the caller already set", async () => {
		const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse({ id: 'b1' }, 201));
		vi.stubGlobal('fetch', fetchMock);

		await apiFetch({
			url: '/bookings',
			method: 'POST',
			data: {},
			headers: { 'Idempotency-Key': 'caller-key' },
		});

		const sentHeaders = fetchMock.mock.calls[0]?.[1]?.headers as Headers;
		expect(sentHeaders.get('Idempotency-Key')).toBe('caller-key');
	});
});
