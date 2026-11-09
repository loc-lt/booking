import { ApiError, type ApiErrorCode } from '@booking-core/api-client';

/** A mutation/query error's stable `code` ([docs/api.md](../../../../docs/api.md)), or a fallback for anything else (a network failure, a thrown non-`ApiError`). */
export function getErrorCode(error: unknown): ApiErrorCode {
	return error instanceof ApiError ? error.code : 'UNKNOWN_ERROR';
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null;
}

/**
 * The error's human-readable explanation: RFC 9457 `ProblemDetails.detail`
 * (e.g. "This resource is closed for Christmas Day.") if present, else the
 * matched rules' labels for a `BOOKING_DENIED` response
 * (`ProblemDetails.reasons[].message` — that shape has no `detail` of its
 * own). `undefined` if the error has neither.
 */
export function getErrorDetail(error: unknown): string | undefined {
	if (!(error instanceof ApiError) || !isRecord(error.body)) return undefined;

	if (typeof error.body.detail === 'string' && error.body.detail) {
		return error.body.detail;
	}

	if (Array.isArray(error.body.reasons)) {
		const messages = error.body.reasons
			.filter(isRecord)
			.map((reason) => reason.message)
			.filter((message): message is string => typeof message === 'string');
		if (messages.length > 0) return messages.join('; ');
	}

	return undefined;
}
