import { expect, it } from 'vitest';
import { referenceChoices } from './reference-options';

it('combines only allowed types, tolerates unloaded types, and deduplicates resources', () => {
	expect(
		referenceChoices(
			{
				key: 'amenities',
				label: 'Amenities',
				type: 'multi_reference',
				validation: { targetResourceTypeIds: ['projector', 'tv', 'unloaded'] },
			},
			{
				projector: [{ value: 'p1', label: 'Projector' }],
				tv: [
					{ value: 'tv1', label: 'TV' },
					{ value: 'p1', label: 'Projector' },
				],
				other: [{ value: 'desk1', label: 'Desk' }],
			},
		),
	).toEqual([
		{ value: 'p1', label: 'Projector' },
		{ value: 'tv1', label: 'TV' },
	]);
});
