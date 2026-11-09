import { ProblemDetailsCode } from './generated/models';

export interface CoreClientConfig {
	baseUrl: string;
	getToken: () => string | null | undefined;
	getTenantId: () => string | null | undefined;
}

let config: CoreClientConfig = {
	baseUrl: '',
	getToken: () => null,
	getTenantId: () => null,
};

export function configureCoreClient(next: CoreClientConfig): void {
	config = next;
}

/** The tenant the client is currently configured for, e.g. for tagging tracking events. */
export function getConfiguredTenantId(): string | null | undefined {
	return config.getTenantId();
}

/** The contract's 8 error codes, plus the client-only fallback below — the
 * server can never send `UNKNOWN_ERROR` on purpose, so it stays out of
 * `ProblemDetailsCode` (the contract's own enum) and only appears here. */
export type ApiErrorCode = ProblemDetailsCode | 'UNKNOWN_ERROR';

const KNOWN_PROBLEM_CODES = new Set<string>(Object.values(ProblemDetailsCode));

function isKnownProblemCode(code: unknown): code is ProblemDetailsCode {
	return typeof code === 'string' && KNOWN_PROBLEM_CODES.has(code);
}

/** 401 and 403 map to exactly one code each regardless of response body shape
 * (unlike e.g. 409, which could be SLOT_TAKEN, STALE_VERSION or
 * INVALID_TRANSITION) — useful when the response didn't come from the app's
 * own problem-details formatting at all, e.g. a gateway rejecting the
 * request before it reaches a handler that would set `code`. */
function fallbackCodeForStatus(status: number): ApiErrorCode | undefined {
	if (status === 401) return 'UNAUTHENTICATED';
	if (status === 403) return 'FORBIDDEN';
	return undefined;
}

export class ApiError extends Error {
	status: number;
	code: ApiErrorCode;
	body: unknown;

	constructor(status: number, code: ApiErrorCode, body: unknown) {
		super(code);
		this.name = 'ApiError';
		this.status = status;
		this.code = code;
		this.body = body;
	}
}

export interface ApiFetchConfig {
	url: string;
	method: string;
	params?: Record<string, unknown>;
	data?: unknown;
	headers?: Record<string, string>;
	signal?: AbortSignal;
}

function buildUrl(url: string, params: Record<string, unknown> | undefined): string {
	const search = new URLSearchParams();
	for (const [key, value] of Object.entries(params ?? {})) {
		if (value !== undefined && value !== null) {
			search.append(key, String(value));
		}
	}
	const query = search.toString();
	return `${config.baseUrl}${url}${query ? `?${query}` : ''}`;
}

export async function apiFetch<T>({
	url,
	method,
	params,
	data,
	headers,
	signal,
}: ApiFetchConfig): Promise<T> {
	const requestHeaders = new Headers(headers);
	requestHeaders.set('Accept', 'application/json');

	const token = config.getToken();
	if (token) {
		requestHeaders.set('Authorization', `Bearer ${token}`);
	}

	const tenantId = config.getTenantId();
	if (tenantId) {
		requestHeaders.set('X-Tenant-Id', tenantId);
	}

	// `POST /bookings` requires `Idempotency-Key` (contracts/openapi.yaml's
	// `IdempotencyKey` parameter): same key + same body replays the original
	// booking, same key + a different body is a client bug. The real fix
	// lives at the call site — `createBookingWithIdempotencyKey` (bookings.ts)
	// takes a key minted once per submit attempt and reused across retries of
	// that same attempt, which only reproduces the replay behaviour if the
	// caller sets its own header. This is just a safety net for any other
	// caller that doesn't: a fresh key per request is strictly better than
	// sending none, but can't replay a retry on its own.
	if (method === 'POST' && url === '/bookings' && !requestHeaders.has('Idempotency-Key')) {
		requestHeaders.set('Idempotency-Key', crypto.randomUUID());
	}

	const requestInit: RequestInit = {
		method,
		headers: requestHeaders,
		body: data === undefined ? undefined : JSON.stringify(data),
		signal,
	};

	const response = await fetch(buildUrl(url, params), requestInit).catch((error) => {
		// jsdom's AbortController/AbortSignal (what TanStack Query constructs in
		// our component tests) isn't accepted by Node's native fetch, which
		// checks for its own AbortSignal class rather than whatever
		// globalThis.AbortSignal currently is. Harmless to retry without it —
		// cancellation just becomes a no-op, which never happens in a real
		// browser (one realm, no mismatch).
		if (signal && error instanceof TypeError && /AbortSignal/.test(error.message)) {
			return fetch(buildUrl(url, params), { ...requestInit, signal: undefined });
		}
		throw error;
	});

	if (!response.ok) {
		const body = await response.json().catch(() => null);
		const code = isKnownProblemCode(body?.code)
			? body.code
			: (fallbackCodeForStatus(response.status) ?? 'UNKNOWN_ERROR');
		throw new ApiError(response.status, code, body);
	}

	if (response.status === 204) {
		return undefined as T;
	}

	return response.json() as Promise<T>;
}
