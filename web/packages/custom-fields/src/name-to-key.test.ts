import { describe, expect, it } from 'vitest';
import { nameToKey } from './name-to-key';

describe('nameToKey', () => {
	it.each([
		['Phone Booth', 'phone_booth'],
		['  Room / East---Wing__ ', 'room_east_wing'],
		['Phòng họp Đẹp', 'phong_hop_dep'],
		['Cafe\u0301', 'cafe'],
		['Room 12 / East', 'room_east'],
		['', ''],
		['123 !!!', ''],
		['会议室', ''],
		['a'.repeat(100), 'a'.repeat(63)],
		[`${'a'.repeat(62)} b`, 'a'.repeat(62)],
	])('converts %j to %j', (name, expected) => {
		expect(nameToKey(name)).toBe(expected);
	});
});
