import { MatterbridgeServiceAreaServer } from 'matterbridge';
import { RvcOperationalState, ServiceArea } from 'matterbridge/matter/clusters';

import { isActivelyCleaningOperationalState } from '../runtimes/handlers/serviceAreaHandler.js';
import type { RoborockVacuumCleaner } from '../types/roborockVacuumCleaner.js';

const SKIP_ALLOWED_OPERATIONAL_STATES = new Set<RvcOperationalState.OperationalState>([
	RvcOperationalState.OperationalState.Running,
	RvcOperationalState.OperationalState.Paused,
]);

function hasSameAreaSet(current: readonly number[], requested: readonly number[]): boolean {
	const currentSet = new Set(current);
	const requestedSet = new Set(requested);
	return currentSet.size === requestedSet.size && [...requestedSet].every((areaId) => currentSet.has(areaId));
}

export class RoborockServiceAreaServer extends MatterbridgeServiceAreaServer {
	override async selectAreas(request: ServiceArea.SelectAreasRequest): Promise<ServiceArea.SelectAreasResponse> {
		const device = this.endpoint as unknown as RoborockVacuumCleaner;
		const requestedAreas = request.newAreas ?? [];
		const effectiveAreas = requestedAreas.length === 0 ? device.resolveAllRoomsForActiveMap() : requestedAreas;

		const operationalState = device.getAttribute(RvcOperationalState.id, 'operationalState', device.log) as
			RvcOperationalState.OperationalState | undefined;

		// Apple Home may re-send the unchanged list mid-run; resetting progress here would wipe the live run.
		if (
			isActivelyCleaningOperationalState(operationalState) &&
			hasSameAreaSet(this.state.selectedAreas, effectiveAreas)
		) {
			device.log.info(
				`Ignoring SelectAreas: areas unchanged while the robot is running (${effectiveAreas.join(', ')})`,
			);
			return new ServiceArea.SelectAreasResponse({ status: ServiceArea.SelectAreasStatus.Success, statusText: '' });
		}

		const duid = device.device.duid;
		device.roborockService.setProgress(duid, []);
		this.state.progress = [];

		if (requestedAreas.length === 0) {
			if (effectiveAreas.length > 0) {
				device.log.info(
					`Populating selected areas with all rooms of active map for global cleaning: ${effectiveAreas.join(', ')}`,
				);
			} else {
				device.log.info('Clearing selected areas (global cleaning on next start)');
			}
			// No trySwitchMap here: these rooms were resolved FROM the active map, so there is
			// never a map to switch to (see roborockVacuumCleaner.ts trySwitchMap doc / memory.md
			// V10/V1 activeMapId=-1 pitfall).
			return super.selectAreas(new ServiceArea.SelectAreasRequest({ newAreas: effectiveAreas }));
		}

		await device.trySwitchMap(requestedAreas);
		return super.selectAreas(request);
	}

	override async skipArea(request: ServiceArea.SkipAreaRequest): Promise<ServiceArea.SkipAreaResponse> {
		const device = this.endpoint as unknown as RoborockVacuumCleaner;
		const { skippedArea } = request;
		const selectedAreas = this.state.selectedAreas;

		if (selectedAreas.length === 0) {
			return new ServiceArea.SkipAreaResponse({ status: ServiceArea.SkipAreaStatus.InvalidAreaList, statusText: '' });
		}

		if (!selectedAreas.includes(skippedArea)) {
			return new ServiceArea.SkipAreaResponse({
				status: ServiceArea.SkipAreaStatus.InvalidSkippedArea,
				statusText: `AreaID ${skippedArea} is not in the selected areas list`,
			});
		}

		const operationalState = device.getAttribute(
			RvcOperationalState.id,
			'operationalState',
			device.log,
		) as RvcOperationalState.OperationalState;

		if (!SKIP_ALLOWED_OPERATIONAL_STATES.has(operationalState)) {
			return new ServiceArea.SkipAreaResponse({ status: ServiceArea.SkipAreaStatus.InvalidInMode, statusText: '' });
		}

		const currentArea = this.state.currentArea ?? null;
		const progress = (device.getAttribute(ServiceArea.id, 'progress', device.log) ?? []) as ServiceArea.Progress[];
		if (currentArea === null && progress.length === 0) {
			return new ServiceArea.SkipAreaResponse({ status: ServiceArea.SkipAreaStatus.InvalidInMode, statusText: '' });
		}

		if (currentArea !== null && skippedArea !== currentArea) {
			return new ServiceArea.SkipAreaResponse({
				status: ServiceArea.SkipAreaStatus.InvalidInMode,
				statusText: `AreaID ${skippedArea} is not the area currently being cleaned`,
			});
		}

		// All validation must precede super.skipArea: the native implementation forwards to the
		// skipArea handler BEFORE validating, so the robot would be commanded for invalid requests.
		let response: ServiceArea.SkipAreaResponse;
		try {
			response = await super.skipArea(request);
		} catch {
			return new ServiceArea.SkipAreaResponse({ status: ServiceArea.SkipAreaStatus.InvalidInMode, statusText: '' });
		}

		if (response.status !== ServiceArea.SkipAreaStatus.Success) return response;

		const { updatedProgress, nextAreaId } = await device.finalizeSkipArea(skippedArea);
		// matter.js stores class instances by reference on direct state writes
		this.state.progress = structuredClone(updatedProgress);
		this.state.currentArea = nextAreaId;
		return response;
	}
}
