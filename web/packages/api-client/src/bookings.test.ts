import { afterEach, describe, expect, it, vi } from 'vitest';
import { createBookingWithIdempotencyKey } from './bookings';

function jsonResponse(body: unknown, status = 200) {
	return new Response(JSON.stringify(body), {
		status,
		headers: { 'Content-Type': 'application/json' },
	});
}

function headersSentIn(fetchMock: ReturnType<typeof vi.fn>, callIndex: number): Headers {
	const call = fetchMock.mock.calls[callIndex] as [string, RequestInit];
	return call[1].headers as Headers;
}

describe('createBookingWithIdempotencyKey', () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('sends the given key as the Idempotency-Key header', async () => {
		const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse({ id: 'b1' }, 201));
		vi.stubGlobal('fetch', fetchMock);

		await createBookingWithIdempotencyKey(
			{ resourceId: 'r1', start: '2026-12-15T09:00:00+07:00', end: '2026-12-15T09:30:00+07:00' },
			'retry-key-1',
		);

		const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
		expect(url).toContain('/bookings');
		expect(init.method).toBe('POST');
		expect(headersSentIn(fetchMock, 0).get('Idempotency-Key')).toBe('retry-key-1');
	});

	it('reuses the same key across repeated calls, like a retry of the same attempt', async () => {
		const fetchMock = vi
			.fn()
			.mockResolvedValueOnce(jsonResponse({ code: 'SLOT_TAKEN' }, 409))
			.mockResolvedValueOnce(jsonResponse({ id: 'b1' }, 201));
		vi.stubGlobal('fetch', fetchMock);

		const request = {
			resourceId: 'r1',
			start: '2026-12-15T09:00:00+07:00',
			end: '2026-12-15T09:30:00+07:00',
		};
		await createBookingWithIdempotencyKey(request, 'same-attempt-key').catch(() => undefined);
		await createBookingWithIdempotencyKey(request, 'same-attempt-key').catch(() => undefined);

		expect(headersSentIn(fetchMock, 0).get('Idempotency-Key')).toBe('same-attempt-key');
		expect(headersSentIn(fetchMock, 1).get('Idempotency-Key')).toBe('same-attempt-key');
	});
});
