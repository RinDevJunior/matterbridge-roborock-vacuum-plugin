import { RvcOperationalState, ServiceArea } from 'matterbridge/matter/clusters';

import { isActivelyCleaningOperationalState } from '../../core/application/areaProgress.js';
import type { RoborockMatterbridgePlatform } from '../../module.js';
import {
	buildAreaFingerprint,
	buildCleaningRunSnapshot,
	isCleaningRunPersistenceSupported,
} from '../../share/cleaningRunSnapshot.js';
import type { ServiceAreaUpdateMessage } from '../../types/MessagePayloads.js';
import type { RoborockVacuumCleaner } from '../../types/roborockVacuumCleaner.js';
import {
	isCleaningStateForServiceArea,
	isIdleStateForServiceArea,
	isRunEndOperationalState,
} from './serviceAreaStates.js';

export async function discardRestoredRun(
	robot: RoborockVacuumCleaner,
	platform: RoborockMatterbridgePlatform,
): Promise<void> {
	const logger = platform.log;
	const duid = robot.device.duid;
	platform.roborockService?.setLastActivelyCleaningState(duid, false);
	platform.roborockService?.setProgress(duid, []);
	platform.roborockService?.setSelectedAreas(duid, []);
	await robot.updateAttribute(ServiceArea.id, 'progress', [], logger);
	await robot.updateAttribute(ServiceArea.id, 'selectedAreas', [], logger);
	await robot.updateAttribute(ServiceArea.id, 'currentArea', null, logger);
	await platform.cleaningRunStateStore?.clear(duid);
	logger.info(`[${duid}] Restored cleaning run discarded`);
}

export async function resolveRestoredRunOnFirstUpdate(
	robot: RoborockVacuumCleaner,
	message: ServiceAreaUpdateMessage,
	platform: RoborockMatterbridgePlatform,
	isActivelyCleaningNow: boolean,
): Promise<boolean> {
	const confirmed = isActivelyCleaningNow || isCleaningStateForServiceArea(robot, message.state);
	if (confirmed) {
		platform.log.debug(`[${robot.device.duid}] Robot is still cleaning, keeping restored run`);
		return true;
	}
	await discardRestoredRun(robot, platform);
	return false;
}

export async function persistCleaningRunState(
	robot: RoborockVacuumCleaner,
	message: ServiceAreaUpdateMessage,
	platform: RoborockMatterbridgePlatform,
): Promise<void> {
	const store = platform.cleaningRunStateStore;
	const service = platform.roborockService;
	if (!store || !service || !isCleaningRunPersistenceSupported(robot.device.pv)) return;

	try {
		const duid = robot.device.duid;
		const operationalState: RvcOperationalState.OperationalState | undefined = robot.getAttribute(
			RvcOperationalState.id,
			'operationalState',
			platform.log,
		);

		if (isActivelyCleaningOperationalState(operationalState)) {
			const fingerprint = buildAreaFingerprint(
				service.getSupportedAreas(duid),
				service.getSupportedAreasIndexMap(duid),
			);
			if (fingerprint === undefined) return;

			const selectedAreas = robot.getAttribute(ServiceArea.id, 'selectedAreas', platform.log) ?? [];
			const currentArea = robot.getAttribute(ServiceArea.id, 'currentArea', platform.log) ?? null;
			const progress = service.getProgress(duid);
			if (selectedAreas.length === 0 && progress.length === 0) {
				void store.clear(duid);
				return;
			}
			void store.save(
				duid,
				buildCleaningRunSnapshot({
					duid,
					nowMs: Date.now(),
					activeMapId: robot.homeInFo.activeMapId,
					areaFingerprint: fingerprint,
					selectedAreas,
					currentArea,
					progress,
				}),
			);
			return;
		}

		if (
			(isRunEndOperationalState(operationalState) || isIdleStateForServiceArea(robot, message.state)) &&
			!isCleaningStateForServiceArea(robot, message.state)
		) {
			void store.clear(duid);
		}
	} catch (error) {
		platform.log.debug(
			`[${robot.device.duid}] Failed to persist cleaning state: ${error instanceof Error ? error.message : String(error)}`,
		);
	}
}
