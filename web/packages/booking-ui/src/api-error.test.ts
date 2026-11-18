import { ApiError } from '@booking-core/api-client';
import { describe, expect, it } from 'vitest';
import { getErrorCode, getErrorDetail } from './api-error';

describe('getErrorCode', () => {
	it("returns the ApiError's own code", () => {
		const error = new ApiError(409, 'SLOT_TAKEN', {
			type: 'about:blank',
			title: 'Slot taken',
			status: 409,
			code: 'SLOT_TAKEN',
		});
		expect(getErrorCode(error)).toBe('SLOT_TAKEN');
	});

	it('falls back to UNKNOWN_ERROR for a plain Error', () => {
		expect(getErrorCode(new Error('network down'))).toBe('UNKNOWN_ERROR');
	});

	it('falls back to UNKNOWN_ERROR for a non-Error throw', () => {
		expect(getErrorCode('nope')).toBe('UNKNOWN_ERROR');
		expect(getErrorCode(undefined)).toBe('UNKNOWN_ERROR');
		expect(getErrorCode(null)).toBe('UNKNOWN_ERROR');
	});
});

describe('getErrorDetail', () => {
	it("returns the ApiError's RFC 9457 detail when present", () => {
		const error = new ApiError(404, 'NOT_FOUND', {
			type: 'about:blank',
			title: 'Not found',
			status: 404,
			code: 'NOT_FOUND',
			detail: 'This resource is closed for Christmas Day.',
		});
		expect(getErrorDetail(error)).toBe('This resource is closed for Christmas Day.');
	});

	it('falls back to joining BOOKING_DENIED-style `reasons[].message` when there is no `detail`', () => {
		const error = new ApiError(422, 'BOOKING_DENIED', {
			type: 'https://errors.bookingcore.dev/booking-denied',
			title: 'Booking not allowed',
			status: 422,
			code: 'BOOKING_DENIED',
			reasons: [
				{ ruleId: 'rule-1', message: 'No bookings over 4 hours' },
				{ ruleId: 'rule-2', message: 'Guests book at most 2 hours' },
			],
		});
		expect(getErrorDetail(error)).toBe('No bookings over 4 hours; Guests book at most 2 hours');
	});

	it('prefers `detail` over `reasons` when a body somehow has both', () => {
		const error = new ApiError(422, 'BOOKING_DENIED', {
			type: 'about:blank',
			title: 'Booking not allowed',
			status: 422,
			code: 'BOOKING_DENIED',
			detail: 'Explicit detail wins.',
			reasons: [{ ruleId: 'rule-1', message: 'Should not be used' }],
		});
		expect(getErrorDetail(error)).toBe('Explicit detail wins.');
	});

	it('returns undefined for an empty `reasons` array', () => {
		const error = new ApiError(422, 'BOOKING_DENIED', {
			type: 'about:blank',
			title: 'Booking not allowed',
			status: 422,
			code: 'BOOKING_DENIED',
			reasons: [],
		});
		expect(getErrorDetail(error)).toBeUndefined();
	});

	it('returns undefined when the error has neither `detail` nor `reasons`', () => {
		const error = new ApiError(500, 'UNKNOWN_ERROR', {
			type: 'about:blank',
			title: 'Server error',
			status: 500,
			code: 'UNKNOWN_ERROR',
		});
		expect(getErrorDetail(error)).toBeUndefined();
	});

	it('returns undefined for a non-ApiError', () => {
		expect(getErrorDetail(new Error('network down'))).toBeUndefined();
		expect(getErrorDetail(undefined)).toBeUndefined();
	});
});
