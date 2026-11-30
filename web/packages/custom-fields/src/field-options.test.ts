import { expect, it } from 'vitest';
import { fieldOptionError, fieldOptionsAreValid, renameFieldOption } from './field-options';

it('uses the same name conversion for accents, punctuation and digits', () => {
	const options = renameFieldOption([{ label: '', value: '' }], 0, '  Phòng họp / Đẹp 12!  ', []);
	expect(options).toEqual([{ label: '  Phòng họp / Đẹp 12!  ', value: 'phong_hop_dep' }]);
	expect(renameFieldOption(options, 0, 'Client meeting', [])[0]?.value).toBe('client_meeting');
});
it('keeps collisions editable without adopting another saved value', () => {
	const initial = [
		{ label: 'Team', value: 'team' },
		{ label: '', value: '' },
	];
	const collision = renameFieldOption(initial, 1, 'Team 2', ['team']);
	expect(collision[1]?.value).toBe('');
	expect(fieldOptionError(collision[1] ?? { label: '', value: '' }, 1, collision)).toContain(
		'already used',
	);
	const corrected = renameFieldOption(collision, 1, 'Client meeting', ['team']);
	expect(corrected[1]?.value).toBe('client_meeting');
	expect(renameFieldOption(corrected, 0, 'Internal meeting', ['team'])[0]?.value).toBe('team');
});
it('rejects empty, non-letter and duplicate options for either choice type', () => {
	for (const type of ['select', 'multi_select'] as const) {
		const field = { key: 'purpose', label: 'Purpose', type };
		expect(fieldOptionsAreValid({ ...field, options: [] })).toBe(false);
		const options = renameFieldOption([{ label: '', value: '' }], 0, '123 !!!', []);
		expect(fieldOptionError(options[0] ?? { label: '', value: '' }, 0, options)).toContain(
			'Latin letter',
		);
		expect(fieldOptionsAreValid({ ...field, options })).toBe(false);
		expect(
			fieldOptionsAreValid({
				...field,
				options: [
					{ label: 'A', value: 'a' },
					{ label: 'A again', value: 'a' },
				],
			}),
		).toBe(false);
		expect(
			fieldOptionsAreValid({ ...field, options: [{ label: 'Team', value: 'legacy_1' }] }),
		).toBe(true);
	}
});
