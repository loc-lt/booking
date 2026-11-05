import { describe, expect, it } from 'vitest';
import { createMockFileId, mockFileName } from './mock-file-id';

describe('createMockFileId / mockFileName', () => {
	it('round-trips the original file name', () => {
		expect(mockFileName(createMockFileId('floor-plan.pdf'))).toBe('floor-plan.pdf');
	});

	it('gives each file a distinct id even with the same name', () => {
		expect(createMockFileId('a.pdf')).not.toBe(createMockFileId('a.pdf'));
	});

	it('falls back to the raw id if it has no embedded name (e.g. from a real backend)', () => {
		expect(mockFileName('opaque-id-123')).toBe('opaque-id-123');
	});
});
