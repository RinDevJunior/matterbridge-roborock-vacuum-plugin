import { describe, expect, it, vi } from 'vitest';

import { formatConsumables, readConsumables } from '../../../platform/pluginCommands/consumableCommand.js';
import { DeviceModel, type DeviceSpecs } from '../../../roborockCommunication/models/index.js';
import { makeDevice, makeService } from '../../helpers/statusSources.js';
import { asPartial, asType } from '../../helpers/testUtils.js';

const STATUS = {
	filterWorkTimeSec: 226_800,
	mainBrushWorkTimeSec: 404_640,
	sideBrushWorkTimeSec: 3_600,
	sensorDirtyTimeSec: 0,
};

function makeModelDevice(pv: string, model: string) {
	return makeDevice('duid-1', { pv, specs: asPartial<DeviceSpecs>({ model: asType<DeviceModel>(model) }) });
}

describe('formatConsumables', () => {
	it('should return four rows when every time is known', () => {
		expect(formatConsumables(STATUS)).toEqual([
			'Main brush   112.4 h used',
			'Side brush     1.0 h used',
			'Filter         58% left',
			'Sensors        0.0 h since cleaning',
		]);
	});

	it.each([
		['mainBrushWorkTimeSec', 'Main brush'],
		['sideBrushWorkTimeSec', 'Side brush'],
		['sensorDirtyTimeSec', 'Sensors'],
		['filterWorkTimeSec', 'Filter'],
	] as const)('should leave out the row when %s is missing', (field, label) => {
		const lines = formatConsumables({ ...STATUS, [field]: undefined });

		expect(lines).toHaveLength(3);
		expect(lines.join('\n')).not.toContain(label);
	});

	it('should return no rows when nothing is known', () => {
		expect(formatConsumables({})).toEqual([]);
	});

	it('should show only the filter and say so for a Q10', () => {
		expect(formatConsumables({ filterConditionPercent: 80 })).toEqual([
			'Filter         80% left',
			'This model reports only the filter. This number is not confirmed yet.',
		]);
	});
});

describe('readConsumables', () => {
	it.each([
		['V1', makeDevice()],
		['Q10', makeModelDevice('B01', 'roborock.vacuum.ss07')],
	])('should return the status when a %s vacuum answers', async (_name, device) => {
		const roborockService = makeService({ getConsumableStatus: vi.fn().mockResolvedValue(STATUS) });

		const reading = await readConsumables(roborockService, device);

		expect(reading).toEqual({ kind: 'status', status: STATUS });
		expect(roborockService.getConsumableStatus).toHaveBeenCalledExactlyOnceWith(device.duid);
	});

	it('should return notSupported without asking when the vacuum is a Q7', async () => {
		const roborockService = makeService({ getConsumableStatus: vi.fn() });

		const reading = await readConsumables(roborockService, makeModelDevice('B01', 'roborock.vacuum.sc05'));

		expect(reading).toEqual({ kind: 'notSupported' });
		expect(roborockService.getConsumableStatus).not.toHaveBeenCalled();
	});

	it('should return notConnected without asking when there is no route', async () => {
		const roborockService = makeService({
			getConnectionRoute: vi.fn().mockReturnValue('none'),
			getConsumableStatus: vi.fn(),
		});

		const reading = await readConsumables(roborockService, makeDevice());

		expect(reading).toEqual({ kind: 'notConnected' });
		expect(roborockService.getConsumableStatus).not.toHaveBeenCalled();
	});

	it('should return notConnected when there is no service', async () => {
		expect(await readConsumables(undefined, makeDevice())).toEqual({ kind: 'notConnected' });
	});

	it('should return noAnswer when the vacuum does not answer', async () => {
		const roborockService = makeService({ getConsumableStatus: vi.fn().mockResolvedValue(undefined) });

		expect(await readConsumables(roborockService, makeDevice())).toEqual({ kind: 'noAnswer' });
	});

	it('should return notConnected when the request rejects', async () => {
		const roborockService = makeService({ getConsumableStatus: vi.fn().mockRejectedValue(new Error('duid-1')) });

		expect(await readConsumables(roborockService, makeDevice())).toEqual({ kind: 'notConnected' });
	});
});
