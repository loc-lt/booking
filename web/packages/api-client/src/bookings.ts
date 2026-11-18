import { apiFetch } from './client';
import type { Booking, CreateBookingRequest } from './generated/models';

/**
 * The same request the generated `createBooking` makes, plus the contract's
 * required `Idempotency-Key` header (contracts/openapi.yaml's
 * `IdempotencyKey` parameter) — orval's mutator pattern never threads header
 * parameters into a generated function's signature (see `TenantId`, handled
 * globally in `apiFetch` instead), so a caller-minted retry key needs its own
 * hand-written call. Reuse the same key across retries of one submit
 * attempt; mint a new one for a new attempt.
 */
export function createBookingWithIdempotencyKey(
	request: CreateBookingRequest,
	idempotencyKey: string,
	signal?: AbortSignal,
): Promise<Booking> {
	return apiFetch<Booking>({
		url: '/bookings',
		method: 'POST',
		headers: { 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
		data: request,
		signal,
	});
}
