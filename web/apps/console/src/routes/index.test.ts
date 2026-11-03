import { isRedirect } from '@tanstack/react-router';
import { describe, expect, it } from 'vitest';
import { Route } from './index';

describe('/ route', () => {
	it('redirects to the booking calendar, the console default landing page', () => {
		let caught: unknown;
		try {
			// biome-ignore lint/style/noNonNullAssertion: beforeLoad is always defined for this route
			Route.options.beforeLoad!({} as never);
		} catch (error) {
			caught = error;
		}

		expect(isRedirect(caught)).toBe(true);
		expect((caught as { options: { to: string } }).options.to).toBe('/booking-calendar');
	});
});
