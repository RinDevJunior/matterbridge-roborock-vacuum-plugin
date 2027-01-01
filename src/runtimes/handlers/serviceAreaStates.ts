import { RvcOperationalState } from 'matterbridge/matter/clusters';

import { OperationStatusCode } from '../../roborockCommunication/enums/index.js';
import { isB01Q10CleaningState, isB01Q10IdleState, isB01Q10Robot } from '../../share/b01Q10StatusResolver.js';
import type { RoborockVacuumCleaner } from '../../types/roborockVacuumCleaner.js';

const CLEANING_STATES = new Set<OperationStatusCode | number>([
	OperationStatusCode.RoomClean,
	OperationStatusCode.ZoneClean,
	OperationStatusCode.SpotCleaning,
	OperationStatusCode.RoomMopping,
	OperationStatusCode.ZoneMopping,
	OperationStatusCode.RoomCleanMopCleaning,
	OperationStatusCode.RoomCleanMopMopping,
	OperationStatusCode.ZoneCleanMopCleaning,
	OperationStatusCode.ZoneCleanMopMopping,
	OperationStatusCode.Paused,
	OperationStatusCode.Cleaning,
	OperationStatusCode.Mapping,
	OperationStatusCode.CleanMopCleaning,
	OperationStatusCode.CleanMopMopping,
]);

export function isRunEndOperationalState(operationalState: RvcOperationalState.OperationalState | undefined): boolean {
	return (
		operationalState === RvcOperationalState.OperationalState.Docked ||
		operationalState === RvcOperationalState.OperationalState.Charging
	);
}

export function isCleaningStateForServiceArea(
	robot: RoborockVacuumCleaner,
	state: OperationStatusCode | number,
): boolean {
	if (CLEANING_STATES.has(state)) return true;
	return isB01Q10Robot(robot) && isB01Q10CleaningState(state);
}

export function isIdleStateForServiceArea(robot: RoborockVacuumCleaner, state: OperationStatusCode | number): boolean {
	if (state === OperationStatusCode.Idle) return true;
	return isB01Q10Robot(robot) && isB01Q10IdleState(state);
}
