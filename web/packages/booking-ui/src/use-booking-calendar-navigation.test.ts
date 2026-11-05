import { describe, expect, it } from 'vitest';
import { resolveSelectedResourceId } from './use-booking-calendar-navigation';

const PHONE_BOOTH_1 = { id: 'booth-1', resourceTypeId: 'phone_booth' };
const PHONE_BOOTH_2 = { id: 'booth-2', resourceTypeId: 'phone_booth' };
const COURT_1 = { id: 'court-1', resourceTypeId: 'sports_court' };
const RESOURCES = [PHONE_BOOTH_1, PHONE_BOOTH_2, COURT_1];

describe('resolveSelectedResourceId', () => {
	describe('without a type picker (resourceTypeId undefined)', () => {
		it('keeps the current selection', () => {
			expect(resolveSelectedResourceId(RESOURCES, PHONE_BOOTH_2.id, undefined)).toBe(
				PHONE_BOOTH_2.id,
			);
		});

		it('picks the first resource when nothing is selected yet', () => {
			expect(resolveSelectedResourceId(RESOURCES, undefined, undefined)).toBe(PHONE_BOOTH_1.id);
		});
	});

	describe('with a type picker (resourceTypeId set)', () => {
		it('keeps the current selection when it already belongs to the selected type', () => {
			expect(resolveSelectedResourceId(RESOURCES, PHONE_BOOTH_2.id, 'phone_booth')).toBe(
				PHONE_BOOTH_2.id,
			);
		});

		it("switches to the new type's first resource when the current selection belongs to a different type — the bug this fixes: picking Sports court left a phone booth selected, so its buffer rendered under the court's config", () => {
			expect(resolveSelectedResourceId(RESOURCES, PHONE_BOOTH_1.id, 'sports_court')).toBe(
				COURT_1.id,
			);
		});

		it("picks the selected type's first resource when nothing is selected yet", () => {
			expect(resolveSelectedResourceId(RESOURCES, undefined, 'sports_court')).toBe(COURT_1.id);
		});

		it('resolves to undefined when the selected type has no resources', () => {
			expect(
				resolveSelectedResourceId(RESOURCES, PHONE_BOOTH_1.id, 'conference_room'),
			).toBeUndefined();
		});
	});
});
