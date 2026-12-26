import { debugStringify } from 'matterbridge/logger';
import { RvcOperationalState, ServiceArea } from 'matterbridge/matter/clusters';

import { INVALID_SEGMENT_ID, RUN_START_SEED_GRACE_MS } from '../../constants/index.js';
import type { RoborockMatterbridgePlatform } from '../../module.js';
import { OperationStatusCode, ProtocolVersion } from '../../roborockCommunication/enums/index.js';
import { isB01Q10CleaningState, isB01Q10IdleState, isB01Q10Robot } from '../../share/b01Q10StatusResolver.js';
import {
	buildAreaFingerprint,
	buildCleaningRunSnapshot,
	isCleaningRunPersistenceSupported,
} from '../../share/cleaningRunSnapshot.js';
import { computeAreaEstimatedTime, computeEstimatedEndTimeFromCleanProgress } from '../../share/estimatedEndTime.js';
import type { ServiceAreaUpdateMessage } from '../../types/MessagePayloads.js';
import type { RoborockVacuumCleaner } from '../../types/roborockVacuumCleaner.js';
import { resetOperationSessionTimers } from './operationCompletionTracker.js';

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

const ACTIVELY_CLEANING_OPERATIONAL_STATES: ReadonlySet<RvcOperationalState.OperationalState> = new Set([
	RvcOperationalState.OperationalState.Running,
	RvcOperationalState.OperationalState.Paused,
	RvcOperationalState.OperationalState.SeekingCharger,
	RvcOperationalState.OperationalState.EmptyingDustBin,
	RvcOperationalState.OperationalState.CleaningMop,
	RvcOperationalState.OperationalState.FillingWaterTank,
	RvcOperationalState.OperationalState.UpdatingMaps,
]);

export function isActivelyCleaningOperationalState(
	operationalState: RvcOperationalState.OperationalState | undefined,
): boolean {
	return operationalState !== undefined && ACTIVELY_CLEANING_OPERATIONAL_STATES.has(operationalState);
}

function isRunEndOperationalState(operationalState: RvcOperationalState.OperationalState | undefined): boolean {
	return (
		operationalState === RvcOperationalState.OperationalState.Docked ||
		operationalState === RvcOperationalState.OperationalState.Charging
	);
}

function isCleaningStateForServiceArea(robot: RoborockVacuumCleaner, state: OperationStatusCode | number): boolean {
	if (CLEANING_STATES.has(state)) return true;
	return isB01Q10Robot(robot) && isB01Q10CleaningState(state);
}

function isIdleStateForServiceArea(robot: RoborockVacuumCleaner, state: OperationStatusCode | number): boolean {
	if (state === OperationStatusCode.Idle) return true;
	return isB01Q10Robot(robot) && isB01Q10IdleState(state);
}

export function buildProgressUpdate(
	existing: ServiceArea.Progress[],
	selectedAreas: number[],
	activeAreaId: number | null,
	estimatedTimeForActiveArea?: number | null,
): ServiceArea.Progress[] {
	const progressMap = new Map<number, ServiceArea.Progress>(existing.map((p) => [p.areaId, p]));

	for (const areaId of selectedAreas) {
		if (!progressMap.has(areaId)) {
			const newEntry = new ServiceArea.Progress({
				areaId,
				status: ServiceArea.OperationalStatus.Pending,
			});
			if (areaId === activeAreaId && estimatedTimeForActiveArea !== undefined) {
				newEntry.estimatedTime = estimatedTimeForActiveArea ?? null;
			}
			progressMap.set(areaId, newEntry);
		}
	}

	for (const areaId of progressMap.keys()) {
		if (!selectedAreas.includes(areaId)) {
			progressMap.delete(areaId);
		}
	}

	if (activeAreaId !== null) {
		for (const [areaId, progress] of progressMap.entries()) {
			if (areaId === activeAreaId) {
				progress.status = ServiceArea.OperationalStatus.Operating;
			} else if (progress.status === ServiceArea.OperationalStatus.Operating) {
				progress.status = ServiceArea.OperationalStatus.Completed;
			}
		}
	}

	return Array.from(progressMap.values());
}

export function finalizeProgressOnRunEnd(existing: ServiceArea.Progress[]): ServiceArea.Progress[] {
	return existing.map((entry) => {
		if (entry.status === ServiceArea.OperationalStatus.Operating) {
			return new ServiceArea.Progress({ ...entry, status: ServiceArea.OperationalStatus.Completed });
		}
		if (entry.status === ServiceArea.OperationalStatus.Pending) {
			return new ServiceArea.Progress({ ...entry, status: ServiceArea.OperationalStatus.Skipped });
		}
		return new ServiceArea.Progress(entry);
	});
}

export function isProgressFinalized(progress: ServiceArea.Progress[]): boolean {
	return (
		progress.length > 0 &&
		progress.every(
			(entry) =>
				entry.status === ServiceArea.OperationalStatus.Completed ||
				entry.status === ServiceArea.OperationalStatus.Skipped,
		)
	);
}

export function getNextPendingArea(
	selectedAreas: number[],
	progress: ServiceArea.Progress[],
	afterSkippedId: number,
): number | null {
	const skippedIndex = selectedAreas.indexOf(afterSkippedId);
	if (skippedIndex === -1) {
		return null;
	}

	const progressMap = new Map(progress.map((entry) => [entry.areaId, entry.status]));

	for (let index = skippedIndex + 1; index < selectedAreas.length; index++) {
		const areaId = selectedAreas[index];
		const status = progressMap.get(areaId);
		if (status === undefined || status === ServiceArea.OperationalStatus.Pending) {
			return areaId;
		}
	}

	return null;
}

export function markAreaSkipped(
	progress: ServiceArea.Progress[],
	selectedAreas: number[],
	skippedAreaId: number,
	nextAreaId: number | null,
): ServiceArea.Progress[] {
	const progressMap = new Map<number, ServiceArea.Progress>(progress.map((entry) => [entry.areaId, { ...entry }]));

	for (const areaId of selectedAreas) {
		if (!progressMap.has(areaId)) {
			progressMap.set(
				areaId,
				new ServiceArea.Progress({
					areaId,
					status: ServiceArea.OperationalStatus.Pending,
				}),
			);
		}
	}

	const skippedEntry = progressMap.get(skippedAreaId);
	if (skippedEntry) {
		skippedEntry.status = ServiceArea.OperationalStatus.Skipped;
	}

	if (nextAreaId !== null) {
		const nextEntry = progressMap.get(nextAreaId);
		if (nextEntry) {
			nextEntry.status = ServiceArea.OperationalStatus.Operating;
		}
	}

	return Array.from(progressMap.values());
}

async function updateCurrentAreaAndEstimate(
	robot: RoborockVacuumCleaner,
	currentArea: number | null,
	message: ServiceAreaUpdateMessage,
	platform: RoborockMatterbridgePlatform,
): Promise<void> {
	const logger = platform.log;
	await robot.updateAttribute(ServiceArea.id, 'currentArea', currentArea, logger);

	const estimatedEndTime =
		currentArea === null
			? null
			: shouldPublishEstimatedEndTime(platform, robot, message.state)
				? (computeEstimatedEndTimeFromCleanProgress(
						message.cleaningProcess.clean_time,
						message.cleaningProcess.clean_percent,
						currentArea,
					) ?? null)
				: null;

	await robot.updateAttribute(ServiceArea.id, 'estimatedEndTime', estimatedEndTime, logger);
}

function shouldPublishEstimatedEndTime(
	platform: RoborockMatterbridgePlatform,
	robot: RoborockVacuumCleaner,
	state: OperationStatusCode | number,
): boolean {
	return platform.configManager.isEstimatedEndTimeEnabled && isCleaningStateForServiceArea(robot, state);
}

async function publishAreaProgress(
	robot: RoborockVacuumCleaner,
	message: ServiceAreaUpdateMessage,
	platform: RoborockMatterbridgePlatform,
	selectedAreas: number[],
	activeAreaId: number,
): Promise<void> {
	const logger = platform.log;
	await robot.updateAttribute(ServiceArea.id, 'selectedAreas', selectedAreas, logger);
	await updateCurrentAreaAndEstimate(robot, activeAreaId, message, platform);

	const estimatedTimeForActiveArea = shouldPublishEstimatedEndTime(platform, robot, message.state)
		? computeAreaEstimatedTime(message.cleaningProcess.clean_time, message.cleaningProcess.clean_percent)
		: null;
	const existingProgress = platform.roborockService?.getProgress(robot.device.duid) ?? [];
	const updatedProgress = buildProgressUpdate(
		existingProgress,
		selectedAreas,
		activeAreaId,
		estimatedTimeForActiveArea,
	);
	platform.roborockService?.setProgress(robot.device.duid, updatedProgress);
	await robot.updateAttribute(ServiceArea.id, 'progress', updatedProgress, logger);
}

function resolveV1CurrentArea(
	robot: RoborockVacuumCleaner,
	platform: RoborockMatterbridgePlatform,
	selectedAreas: number[],
): number | null {
	if (robot.device.pv !== ProtocolVersion.V1 || !platform.roborockService) {
		return null;
	}

	const roomIndexMap = platform.roborockService.getSupportedAreasIndexMap(robot.device.duid);
	if (!roomIndexMap) {
		return null;
	}

	const cachedSegmentId = platform.roborockService.getV1ResolvedSegment(robot.device.duid);
	if (cachedSegmentId === undefined) {
		void platform.roborockService.requestV1MapRefresh(robot.device.duid);
		return null;
	}

	const mappedArea =
		roomIndexMap.getAreaId(cachedSegmentId, robot.homeInFo.activeMapId) ??
		roomIndexMap.getAreaIdV2(cachedSegmentId) ??
		null;
	if (mappedArea === null || !selectedAreas.includes(mappedArea)) {
		return null;
	}

	return mappedArea;
}

export async function handleServiceAreaUpdate(
	robot: RoborockVacuumCleaner,
	message: ServiceAreaUpdateMessage,
	platform: RoborockMatterbridgePlatform,
): Promise<void> {
	try {
		await handleServiceAreaUpdateCore(robot, message, platform);
	} finally {
		await persistCleaningRunState(robot, message, platform);
	}
}

async function discardRestoredRun(robot: RoborockVacuumCleaner, platform: RoborockMatterbridgePlatform): Promise<void> {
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

async function resolveRestoredRunOnFirstUpdate(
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

async function persistCleaningRunState(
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

async function handleServiceAreaUpdateCore(
	robot: RoborockVacuumCleaner,
	message: ServiceAreaUpdateMessage,
	platform: RoborockMatterbridgePlatform,
): Promise<void> {
	const logger = platform.log;
	logger.debug(`Handling service area update: ${debugStringify(message)}`);

	// Detect transition from not-actively-cleaning to actively-cleaning and reset progress.
	const operationalState: RvcOperationalState.OperationalState | undefined = robot.getAttribute(
		RvcOperationalState.id,
		'operationalState',
		logger,
	);
	let isActivelyCleaningNow = isActivelyCleaningOperationalState(operationalState);
	if (platform.cleaningRunStateStore && platform.roborockService?.consumeRestoredRunPending(robot.device.duid)) {
		isActivelyCleaningNow = await resolveRestoredRunOnFirstUpdate(robot, message, platform, isActivelyCleaningNow);
	}
	const wasActivelyCleaning = platform.roborockService?.getLastActivelyCleaningState(robot.device.duid) ?? false;
	platform.roborockService?.setLastActivelyCleaningState(robot.device.duid, isActivelyCleaningNow);

	if (!wasActivelyCleaning && isActivelyCleaningNow) {
		logger.debug(
			`[${robot.device.duid}] Detected transition to actively cleaning (operationalState=${operationalState}), resetting progress`,
		);
		const seed = robot.buildPendingProgressSeed();
		platform.roborockService?.setProgress(robot.device.duid, seed);
		robot.runStartSeededAtMs = null;
		await robot.updateAttribute(ServiceArea.id, 'progress', seed, logger);
	}

	const isRunEnd =
		wasActivelyCleaning &&
		!isActivelyCleaningNow &&
		(isRunEndOperationalState(operationalState) || isIdleStateForServiceArea(robot, message.state));
	if (isRunEnd) {
		robot.runStartSeededAtMs = null;
		const existingProgress = platform.roborockService?.getProgress(robot.device.duid) ?? [];
		if (existingProgress.length > 0) {
			logger.debug(
				`[${robot.device.duid}] Detected run end (operationalState=${operationalState}), finalizing progress`,
			);
			const finalized = finalizeProgressOnRunEnd(existingProgress);
			platform.roborockService?.setProgress(robot.device.duid, finalized);
			await robot.updateAttribute(ServiceArea.id, 'progress', finalized, logger);
		}
		await robot.updateAttribute(ServiceArea.id, 'currentArea', null, logger);
		await robot.updateAttribute(ServiceArea.id, 'estimatedEndTime', null, logger);
		resetOperationSessionTimers(robot);
	}

	if (isIdleStateForServiceArea(robot, message.state)) {
		logger.debug('Robot is idle, updating selectedAreas from Roborock service');
		const selectedAreas = platform.roborockService?.getSelectedAreas(robot.device.duid) ?? [];
		await robot.updateAttribute(ServiceArea.id, 'selectedAreas', selectedAreas, logger);

		const seedGraceActive =
			robot.runStartSeededAtMs != null && Date.now() - robot.runStartSeededAtMs < RUN_START_SEED_GRACE_MS;
		if (!seedGraceActive) robot.runStartSeededAtMs = null;

		const progressNow = platform.roborockService?.getProgress(robot.device.duid) ?? [];
		if (!isProgressFinalized(progressNow) && seedGraceActive) {
			logger.debug(`[${robot.device.duid}] Idle status within run-start grace window, keeping pending seed`);
		} else if (!isProgressFinalized(progressNow)) {
			platform.roborockService?.setProgress(robot.device.duid, []);
			await robot.updateAttribute(ServiceArea.id, 'progress', [], logger);
		}
		await robot.updateAttribute(ServiceArea.id, 'currentArea', null, logger);
		await robot.updateAttribute(ServiceArea.id, 'estimatedEndTime', null, logger);
		platform.roborockService?.clearPendingRoomResolution(robot.device.duid);
		return;
	}

	if (isRunEndOperationalState(operationalState)) {
		logger.debug(
			`[${robot.device.duid}] Docked/charging (operationalState=${operationalState}), skipping service area publish to keep finalized progress`,
		);
		return;
	}

	if (!message.cleaningInfo && isCleaningStateForServiceArea(robot, message.state)) {
		await handleCleaningWithoutInfo(robot, message, platform);
		return;
	}

	if (!message.cleaningInfo) {
		logger.debug('No cleaning_info available, skipping service area update');
		return;
	}

	await resolveAreaFromCleaningInfo(robot, message, platform);
}

function getSelectedAreas(
	robot: RoborockVacuumCleaner,
	message: ServiceAreaUpdateMessage,
	platform: RoborockMatterbridgePlatform,
): number[] {
	return (
		robot.getAttribute(ServiceArea.id, 'selectedAreas', platform.log) ??
		platform.roborockService?.getSelectedAreas(message.duid) ??
		[]
	);
}

async function handleCleaningWithoutInfo(
	robot: RoborockVacuumCleaner,
	message: ServiceAreaUpdateMessage,
	platform: RoborockMatterbridgePlatform,
): Promise<void> {
	const logger = platform.log;
	logger.notice('Vacuum is cleaning with no cleaning_info');

	const selectedAreas = getSelectedAreas(robot, message, platform);

	if (message.cleaningProcess.clean_area === 0 || message.cleaningProcess.clean_time === 0) {
		await robot.updateAttribute(ServiceArea.id, 'selectedAreas', selectedAreas, logger);
		await updateCurrentAreaAndEstimate(robot, null, message, platform);
		return;
	}

	if (selectedAreas.length === 1) {
		await publishAreaProgress(robot, message, platform, selectedAreas, selectedAreas[0]);
		return;
	}

	if (selectedAreas.length > 1) {
		const resolvedAreaId = resolveV1CurrentArea(robot, platform, selectedAreas);
		if (resolvedAreaId !== null) {
			await publishAreaProgress(robot, message, platform, selectedAreas, resolvedAreaId);
			return;
		}

		if (message.cleaningProcess.clean_time > 0) {
			const lastKnownArea = robot.getAttribute(ServiceArea.id, 'currentArea', logger);
			const fallbackAreaId =
				typeof lastKnownArea === 'number' && selectedAreas.includes(lastKnownArea) ? lastKnownArea : selectedAreas[0];
			await publishAreaProgress(robot, message, platform, selectedAreas, fallbackAreaId);
			return;
		}
	}

	await robot.updateAttribute(ServiceArea.id, 'selectedAreas', [], logger);
	await updateCurrentAreaAndEstimate(robot, null, message, platform);
}

export async function handleActiveMapChanged(
	robot: RoborockVacuumCleaner,
	mapId: number,
	platform: RoborockMatterbridgePlatform,
): Promise<void> {
	const logger = platform.log;

	if (platform.cleaningRunStateStore && platform.roborockService?.consumeRestoredRunPending(robot.device.duid)) {
		await discardRestoredRun(robot, platform);
	}

	const operationalState: RvcOperationalState.OperationalState | undefined = robot.getAttribute(
		RvcOperationalState.id,
		'operationalState',
		logger,
	);
	if (isActivelyCleaningOperationalState(operationalState)) {
		logger.debug(
			`[${robot.device.duid}] ActiveMapChanged: ignoring map change to ${mapId} while actively cleaning (operationalState=${operationalState})`,
		);
		return;
	}

	let supportedAreas = platform.roborockService?.getSupportedAreas(robot.device.duid) ?? [];
	let areasOnMap = supportedAreas.filter((area) => area.mapId === mapId);

	if (areasOnMap.length === 0) {
		const loaded = await platform.roborockService?.ensureAreasForMap(robot.device.duid, mapId);
		if (loaded) {
			supportedAreas = platform.roborockService?.getSupportedAreas(robot.device.duid) ?? [];
			areasOnMap = supportedAreas.filter((area) => area.mapId === mapId);
		}
	}
	if (areasOnMap.length === 0) {
		logger.debug(`[${robot.device.duid}] ActiveMapChanged: no areas found for mapId ${mapId}`);
		return;
	}

	const allAreaIds = areasOnMap.map((area) => area.areaId);
	const matterAreas: ServiceArea.Area[] = robot.getAttribute(ServiceArea.id, 'supportedAreas', logger) ?? [];
	const validAreaIds = allAreaIds.filter((id) => matterAreas.some((a) => a.areaId === id));

	if (validAreaIds.length === 0) {
		logger.debug(
			`[${robot.device.duid}] ActiveMapChanged: no Matter-supported areas match mapId ${mapId} — skipping selectedAreas update`,
		);
		return;
	}

	logger.debug(
		`[${robot.device.duid}] ActiveMapChanged: setting selectedAreas to [${validAreaIds.join(', ')}] and currentArea to null (mapId ${mapId})`,
	);
	platform.roborockService?.clearPendingRoomResolution(robot.device.duid);
	await robot.updateAttribute(ServiceArea.id, 'selectedAreas', validAreaIds, logger);
	await robot.updateAttribute(ServiceArea.id, 'currentArea', null, logger);
	await robot.updateAttribute(ServiceArea.id, 'estimatedEndTime', null, logger);

	platform.roborockService?.setProgress(robot.device.duid, []);
	await robot.updateAttribute(ServiceArea.id, 'progress', [], logger);
}

async function resolveAreaFromCleaningInfo(
	robot: RoborockVacuumCleaner,
	message: ServiceAreaUpdateMessage,
	platform: RoborockMatterbridgePlatform,
): Promise<void> {
	const logger = platform.log;
	const cleaningInfo = message.cleaningInfo;
	if (!cleaningInfo) {
		return;
	}

	const roomIndexMap = platform.roborockService?.getSupportedAreasIndexMap(robot.device.duid);
	if (!roomIndexMap || !platform.roborockService) {
		logger.debug('Room map not yet available, skipping room area resolution');
		platform.roborockService?.setPendingRoomResolution(robot.device.duid, message);
		return;
	}

	const sourceSegmentId = cleaningInfo.segment_id ?? INVALID_SEGMENT_ID;
	const sourceTargetSegmentId = cleaningInfo.target_segment_id ?? INVALID_SEGMENT_ID;
	const segmentId = sourceSegmentId !== INVALID_SEGMENT_ID ? sourceSegmentId : sourceTargetSegmentId;

	if (segmentId === INVALID_SEGMENT_ID) {
		logger.debug('No active segment, skipping currentArea update');
		return;
	}
	const mappedArea =
		roomIndexMap.getAreaId(segmentId, robot.homeInFo.activeMapId) ?? roomIndexMap.getAreaIdV2(segmentId);

	if (mappedArea === undefined) {
		logger.debug(
			`No mapped area found, skipping area mapping.
        sourceSegmentId: ${sourceSegmentId},
        sourceTargetSegmentId: ${sourceTargetSegmentId},
        segmentId: ${segmentId},
        currentMappedAreas: ${debugStringify(roomIndexMap)}`,
		);
		platform.roborockService?.setPendingRoomResolution(robot.device.duid, message);
		await updateCurrentAreaAndEstimate(robot, null, message, platform);
		return;
	}

	platform.roborockService?.clearPendingRoomResolution(robot.device.duid);

	const supportedAreas = platform.roborockService.getSupportedAreas(robot.device.duid);
	logger.debug(
		`Mapped area found:
      sourceSegmentId: ${sourceSegmentId},
      sourceTargetSegmentId: ${sourceTargetSegmentId},
      segmentId: ${segmentId},
      currentMappedAreas: ${debugStringify(roomIndexMap)},
      activeArea: ${debugStringify(supportedAreas.find((x) => x.areaId === mappedArea))}`,
	);

	const selectedAreas = robot.getAttribute(ServiceArea.id, 'selectedAreas', logger) ?? [];
	await publishAreaProgress(robot, message, platform, selectedAreas, mappedArea);
}
