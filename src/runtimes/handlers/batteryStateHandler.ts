import { debugStringify } from 'matterbridge/logger';
import { PowerSource, RvcOperationalState } from 'matterbridge/matter/clusters';

import { getBatteryState, getBatteryStatus } from '../../initialData/index.js';
import type { RoborockMatterbridgePlatform } from '../../module.js';
import { decodeFeatureSet } from '../../share/featureSetDecoder.js';
import type { BatteryUpdatePayload } from '../../types/MessagePayloads.js';
import type { RoborockVacuumCleaner } from '../../types/roborockVacuumCleaner.js';

export async function handleBatteryUpdate(
	robot: RoborockVacuumCleaner,
	message: BatteryUpdatePayload['data'],
	platform: RoborockMatterbridgePlatform,
): Promise<void> {
	platform.log.debug(`Handling battery update: ${debugStringify(message)}`);
	const batteryLevel = message.percentage;
	const deviceStatus = message.deviceStatus;
	const batteryChargeLevel = getBatteryStatus(batteryLevel);

	if (batteryLevel != null) {
		await Promise.all([
			robot.updateAttribute(PowerSource.id, 'batPercentRemaining', batteryLevel * 2, platform.log),
			robot.updateAttribute(PowerSource.id, 'batChargeLevel', batteryChargeLevel, platform.log),
		]);
	}

	if (batteryLevel != null && deviceStatus) {
		const valleyElectricitySupported = decodeFeatureSet(
			robot.device.featureSet,
			robot.device.newFeatureSet,
		).is_supported_valley_electricity;
		const batteryChargeState = getBatteryState(deviceStatus, batteryLevel, {
			chargeStatus: message.chargeStatus,
			valleyElectricitySupported,
		});
		await robot.updateAttribute(PowerSource.id, 'batChargeState', batteryChargeState, platform.log);

		const currentOperationState: RvcOperationalState.OperationalState = robot.getAttribute(
			RvcOperationalState.id,
			'operationalState',
			platform.log,
		);
		if (
			batteryChargeState === PowerSource.BatChargeState.IsCharging &&
			currentOperationState === RvcOperationalState.OperationalState.Docked
		) {
			await robot.updateAttribute(
				RvcOperationalState.id,
				'operationalState',
				RvcOperationalState.OperationalState.Charging,
				platform.log,
			);
		}

		if (
			batteryChargeState === PowerSource.BatChargeState.IsAtFullCharge &&
			currentOperationState === RvcOperationalState.OperationalState.Charging
		) {
			await robot.updateAttribute(
				RvcOperationalState.id,
				'operationalState',
				RvcOperationalState.OperationalState.Docked,
				platform.log,
			);
		}
	}
}
