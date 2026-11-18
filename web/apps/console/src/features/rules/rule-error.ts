import { ApiError } from '@booking-core/api-client';

type ValidationBody = { errors?: { message?: string }[] };

/** Surfaces the server's actionable rule-publish validation instead of only its error code. */
export function ruleMutationError(error: unknown, fallback: string): string | undefined {
	if (!(error instanceof ApiError)) return undefined;
	if (error.code === 'VALIDATION_FAILED') {
		const message = (error.body as ValidationBody).errors?.find((item) => item.message)?.message;
		if (message) return message;
	}
	return `${fallback} (${error.code}).`;
}
