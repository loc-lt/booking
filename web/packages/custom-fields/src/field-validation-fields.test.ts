import { describe, expect, it } from 'vitest';
import { setProp } from './field-validation-fields';

describe('setProp', () => {
	it('sets a key on the validation object', () => {
		expect(setProp(undefined, 'minLength', 2)).toEqual({ minLength: 2 });
		expect(setProp({ minLength: 2 }, 'maxLength', 10)).toEqual({ minLength: 2, maxLength: 10 });
	});

	it('deletes the key when set to undefined or an empty string', () => {
		expect(setProp({ minLength: 2, maxLength: 10 }, 'maxLength', undefined)).toEqual({
			minLength: 2,
		});
		expect(setProp({ pattern: '^a$' }, 'pattern', '')).toBeUndefined();
	});

	it('returns undefined once removing the last key would leave an empty object', () => {
		expect(setProp({ minLength: 2 }, 'minLength', undefined)).toBeUndefined();
	});
});
