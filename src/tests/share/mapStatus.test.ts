import { describe, expect, it } from 'vitest';

import { resolveActiveMapId } from '../../share/mapStatus.js';

describe('resolveActiveMapId', () => {
	it.each([undefined, null, 'idle', {}, { map_status: '7' }, { map_status: 252 }])(
		'should return undefined when the status is %o',
		(status) => {
			expect(resolveActiveMapId(status)).toBeUndefined();
		},
	);

	it('should return the map flag when map_status is a number', () => {
		expect(resolveActiveMapId({ map_status: 7 })).toBe(1);
	});
});
