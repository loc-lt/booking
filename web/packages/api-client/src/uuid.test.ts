import { describe, expect, it } from 'vitest';
import { uuidv7 } from './uuid';

const UUIDV7_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('uuidv7', () => {
	it('has the version 7 and RFC 9562 variant nibbles', () => {
		for (let i = 0; i < 50; i++) {
			expect(uuidv7()).toMatch(UUIDV7_PATTERN);
		}
	});

	it('is monotonically increasing under rapid, same-millisecond calls', () => {
		const ids = Array.from({ length: 1000 }, () => uuidv7());
		const sorted = [...ids].sort();
		expect(ids).toEqual(sorted);
		expect(new Set(ids).size).toBe(ids.length);
	});
});
