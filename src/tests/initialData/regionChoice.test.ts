import { describe, expect, it } from 'vitest';

import { getLookupUrls, toRegionCode } from '../../initialData/regionChoice.js';

describe('toRegionCode', () => {
	it.each([
		{ value: 'us', expected: 'US' },
		{ value: 'Eu', expected: 'EU' },
		{ value: 'CN', expected: 'CN' },
		{ value: 'ru', expected: 'RU' },
		{ value: 'AUTO', expected: undefined },
		{ value: 'xx', expected: undefined },
		{ value: '', expected: undefined },
		{ value: undefined, expected: undefined },
	])('should return $expected when value is $value', ({ value, expected }) => {
		expect(toRegionCode(value)).toBe(expected);
	});
});

describe('getLookupUrls', () => {
	it.each(['AUTO', 'auto'])('should return the four servers in order when region is %s', (region) => {
		expect(getLookupUrls(region)).toEqual([
			'https://usiot.roborock.com',
			'https://euiot.roborock.com',
			'https://cniot.roborock.com',
			'https://ruiot.roborock.com',
		]);
	});

	it('should return undefined when a region is picked', () => {
		expect(getLookupUrls('US')).toBeUndefined();
	});
});
