import { RoboticVacuumCleaner } from 'matterbridge/devices';
import { RvcOperationalState, ServiceArea } from 'matterbridge/matter/clusters';
import { afterEach, describe, expect, it, type MockInstance, vi } from 'vitest';

import { padOptionalStructKeys, RoborockVacuumCleaner } from '../../types/roborockVacuumCleaner.js';

describe('RoborockVacuumCleaner updateAttribute padding', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	const baseUpdate = (): MockInstance<(...args: unknown[]) => Promise<boolean>> =>
		vi
			.spyOn(
				RoboticVacuumCleaner.prototype as unknown as { updateAttribute: (...args: unknown[]) => Promise<boolean> },
				'updateAttribute',
			)
			.mockResolvedValue(true);

	it('passes operationalError with errorStateLabel padded as undefined to the base update', async () => {
		const spy = baseUpdate();
		const vacuum = Object.create(RoborockVacuumCleaner.prototype) as RoborockVacuumCleaner;
		const payload = { errorStateId: RvcOperationalState.ErrorState.NoError, errorStateDetails: 'none' };

		const result = await vacuum.updateAttribute(RvcOperationalState.id, 'operationalError', payload);

		expect(result).toBe(true);
		const written = spy.mock.calls[0][2] as Record<string, unknown>;
		expect(Object.keys(written)).toContain('errorStateLabel');
		expect(written.errorStateLabel).toBeUndefined();
		expect(Object.keys(payload)).not.toContain('errorStateLabel');
	});

	it('pads progress rows with totalOperationalTime and estimatedTime without mutating the input', () => {
		const rows: ServiceArea.Progress[] = [
			new ServiceArea.Progress({ areaId: 1, status: ServiceArea.OperationalStatus.Pending }),
		];

		const padded = padOptionalStructKeys(ServiceArea.id, 'progress', rows) as Record<string, unknown>[];

		expect(Object.keys(padded[0]).sort()).toEqual(['areaId', 'estimatedTime', 'status', 'totalOperationalTime']);
		expect(Object.keys(rows[0])).toEqual(['areaId', 'status']);
		expect(padOptionalStructKeys(ServiceArea.id, 'progress', rows)).toEqual(padded);
	});

	it('keeps real changes, including estimatedTime null and set values', () => {
		const padded = padOptionalStructKeys(ServiceArea.id, 'progress', [
			{ areaId: 1, status: ServiceArea.OperationalStatus.Operating, estimatedTime: null },
			{ areaId: 2, status: ServiceArea.OperationalStatus.Pending, totalOperationalTime: 5 },
		]);

		expect(padded).toStrictEqual([
			{
				areaId: 1,
				status: ServiceArea.OperationalStatus.Operating,
				estimatedTime: null,
				totalOperationalTime: undefined,
			},
			{ areaId: 2, status: ServiceArea.OperationalStatus.Pending, totalOperationalTime: 5, estimatedTime: undefined },
		]);
		expect(
			padOptionalStructKeys(RvcOperationalState.id, 'operationalError', { errorStateId: 1, errorStateLabel: 'x' }),
		).toEqual({ errorStateId: 1, errorStateLabel: 'x' });
	});

	it('leaves other attributes and non-object values untouched', () => {
		expect(padOptionalStructKeys(RvcOperationalState.id, 'operationalState', 1)).toBe(1);
		expect(padOptionalStructKeys(RvcOperationalState.id, 'operationalError', null)).toBeNull();
		const list = [1, 2];
		expect(padOptionalStructKeys(ServiceArea.id, 'selectedAreas', list)).toBe(list);
	});
});
