import type { ConsumableStatus } from '../../model/ConsumableStatus.js';
import { resolveFilterConditionPercent } from '../../model/ConsumableStatus.js';
import type { Device } from '../../roborockCommunication/models/index.js';
import { isQ10Device, isV1Device } from '../../roborockCommunication/protocol/dispatcher/dispatcherFactory.js';
import type { RoborockService } from '../../services/roborockService.js';

export type ConsumableReading =
	{ kind: 'status'; status: ConsumableStatus } | { kind: 'notSupported' | 'notConnected' | 'noAnswer' };

/** Asks one vacuum for its brush and filter wear. Never rejects. */
export async function readConsumables(
	roborockService: RoborockService | undefined,
	device: Device,
): Promise<ConsumableReading> {
	if (!isV1Device(device.pv, device.specs.model) && !isQ10Device(device.pv, device.specs.model)) {
		return { kind: 'notSupported' };
	}
	if (!roborockService || roborockService.getConnectionRoute(device.duid) === 'none') return { kind: 'notConnected' };

	try {
		const status = await roborockService.getConsumableStatus(device.duid);
		return status ? { kind: 'status', status } : { kind: 'noAnswer' };
	} catch {
		// The plugin has no message client for this vacuum. The error text is not used because it holds the device id.
		return { kind: 'notConnected' };
	}
}

const row = (label: string, value: string): string => `${label.padEnd(13)}${value}`;

const hours = (seconds: number): string => `${(seconds / 3600).toFixed(1).padStart(5)} h`;

export function formatConsumables(status: ConsumableStatus): string[] {
	const { mainBrushWorkTimeSec, sideBrushWorkTimeSec, sensorDirtyTimeSec } = status;
	const lines: string[] = [];

	if (mainBrushWorkTimeSec !== undefined) lines.push(row('Main brush', `${hours(mainBrushWorkTimeSec)} used`));
	if (sideBrushWorkTimeSec !== undefined) lines.push(row('Side brush', `${hours(sideBrushWorkTimeSec)} used`));
	if (status.filterWorkTimeSec !== undefined || status.filterConditionPercent !== undefined) {
		lines.push(row('Filter', `${String(resolveFilterConditionPercent(status)).padStart(4)}% left`));
	}
	if (sensorDirtyTimeSec !== undefined) lines.push(row('Sensors', `${hours(sensorDirtyTimeSec)} since cleaning`));
	if (status.filterConditionPercent !== undefined) {
		lines.push('This model reports only the filter. This number is not confirmed yet.');
	}

	return lines;
}
