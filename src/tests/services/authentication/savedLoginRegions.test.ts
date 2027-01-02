import { describe, expect, it } from 'vitest';

import { savedLoginRegions } from '../../../services/authentication/savedLoginRegions.js';

describe('savedLoginRegions', () => {
	it('should return AUTO, the server region and the selected region when they differ', () => {
		expect(savedLoginRegions({ region: 'eu', selectedRegion: 'US' })).toEqual(['AUTO', 'EU', 'US']);
	});

	it.each([{ selectedRegion: undefined }, { selectedRegion: 'eu' }, { selectedRegion: 'AUTO' }])(
		'should return AUTO and EU without duplicates when selectedRegion is $selectedRegion',
		({ selectedRegion }) => {
			expect(savedLoginRegions({ region: 'eu', selectedRegion })).toEqual(['AUTO', 'EU']);
		},
	);
});
