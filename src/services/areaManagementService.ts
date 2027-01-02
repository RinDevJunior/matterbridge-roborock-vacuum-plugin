import { isDeepStrictEqual } from 'node:util';

import type { AnsiLogger } from 'matterbridge/logger';
import { debugStringify } from 'matterbridge/logger';
import { ServiceArea } from 'matterbridge/matter/clusters';

import { ROUTINE_MAP_ID } from '../constants/ids.js';
import {
	MAP_RESTORE_MARKER_MAX_AGE_MS,
	MAP_SWITCH_CONFIRM_ATTEMPTS,
	MAP_SWITCH_CONFIRM_INTERVAL_MS,
	MAP_SWITCH_SETTLE_DELAY_MS,
	V1_MAP_REQUEST_MIN_INTERVAL_MS,
} from '../constants/index.js';
import { MapInfo, RoomIndexMap, RoomMap } from '../core/application/models/index.js';
import type { MapEntry } from '../core/application/models/MapInfo.js';
import { HomeEntity } from '../core/domain/entities/Home.js';
import { DeviceError } from '../errors/index.js';
import {
	type AreaInfo,
	getSupportedAreas,
	type SegmentInfo,
	type SupportedAreasResult,
	toSupportedMaps,
} from '../initialData/getSupportedAreas.js';
import { mergeSupportedAreasByMap } from '../initialData/mergeSupportedAreasByMap.js';
import type { DeviceMapState } from '../model/DeviceMapState.js';
import type { RoborockIoTApi } from '../roborockCommunication/api/iotClient.js';
import type { RawRoomMappingData, RoomDto } from '../roborockCommunication/models/home/index.js';
import { HomeModelMapper } from '../roborockCommunication/models/home/index.js';
import type { Scene } from '../roborockCommunication/models/index.js';
import type { ServiceAreaUpdateMessage } from '../types/index.js';
import type { MessageRoutingService } from './index.js';
import type { MapRoomStore, SavedMapRoomsById } from './mapRoomStore.js';

interface VacuumAreaState {
	supportedAreas?: ServiceArea.Area[];
	supportedMaps?: ServiceArea.Map[];
	supportedRoutines?: ServiceArea.Area[];
	selectedAreas?: number[];
	progress?: ServiceArea.Progress[];
	lastActivelyCleaning?: boolean;
	restoredRunPending?: boolean;
	areaIndexMap?: RoomIndexMap;
	areasListener?: (areas: ServiceArea.Area[], maps: ServiceArea.Map[]) => void;
	refreshTimer?: NodeJS.Timeout;
	deviceRooms?: RoomDto[];
	mapInfo?: MapInfo;
	v1Room?: { segmentId: number; resolvedAtMs: number };
	v1Pending?: { segmentId: number; consecutiveCount: number };
	pendingQ10?: { message: ServiceAreaUpdateMessage; cachedAtMs: number };
	v1MapRequestSentAt?: number;
}

interface UnverifiedRooms {
	map: MapEntry;
	rooms: RawRoomMappingData;
}

/** Manages cleaning areas, rooms, maps, and scenes. */
export class AreaManagementService {
	private readonly vacuums = new Map<string, VacuumAreaState>();
	private iotApi: RoborockIoTApi | undefined;

	private static readonly V1_SEGMENT_CONFIRMATION_THRESHOLD = 2;
	private static readonly PENDING_Q10_RESOLUTION_MAX_AGE_MS = 30_000;

	constructor(
		private readonly logger: AnsiLogger,
		private readonly serviceRouting: MessageRoutingService | undefined,
		private readonly liveMapUpdates = false,
		private readonly enableMultipleMap = true,
		private readonly mapRoomStore?: MapRoomStore,
	) {}

	private state(duid: string): VacuumAreaState {
		let state = this.vacuums.get(duid);
		if (!state) {
			state = {};
			this.vacuums.set(duid, state);
		}
		return state;
	}

	private getPrimaryMapId(duid: string): number | undefined {
		return this.vacuums.get(duid)?.mapInfo?.maps[0]?.id;
	}

	public isMultipleMapEnabled(): boolean {
		return this.enableMultipleMap;
	}

	public setIotApi(iotApi: RoborockIoTApi): void {
		this.iotApi = iotApi;
	}

	public setDeviceRooms(duid: string, rooms: RoomDto[]): void {
		this.state(duid).deviceRooms = rooms;
	}

	public setSelectedAreas(duid: string, selectedAreas: number[]): void {
		this.logger.debug('AreaManagementService - setSelectedAreas', debugStringify(selectedAreas));
		this.state(duid).selectedAreas = selectedAreas;
	}

	public getSelectedAreas(duid: string): number[] {
		return this.vacuums.get(duid)?.selectedAreas ?? [];
	}

	public setProgress(duid: string, progress: ServiceArea.Progress[]): void {
		this.logger.debug('AreaManagementService - setProgress', debugStringify(progress));
		this.state(duid).progress = progress;
	}

	public getProgress(duid: string): ServiceArea.Progress[] {
		return this.vacuums.get(duid)?.progress ?? [];
	}

	/** Store the "was actively cleaning" state for a device. */
	public setLastActivelyCleaningState(duid: string, isActivelyCleaning: boolean): void {
		this.logger.debug('AreaManagementService - setLastActivelyCleaningState', { duid, isActivelyCleaning });
		this.state(duid).lastActivelyCleaning = isActivelyCleaning;
	}

	public markRestoredRunPending(duid: string): void {
		this.state(duid).restoredRunPending = true;
	}

	public consumeRestoredRunPending(duid: string): boolean {
		const state = this.vacuums.get(duid);
		const pending = state?.restoredRunPending ?? false;
		if (state) state.restoredRunPending = false;
		return pending;
	}

	/** Retrieve the stored "was actively cleaning" state for a device. */
	public getLastActivelyCleaningState(duid: string): boolean {
		return this.vacuums.get(duid)?.lastActivelyCleaning ?? false;
	}

	public registerAreasListener(
		duid: string,
		callback: (areas: ServiceArea.Area[], maps: ServiceArea.Map[]) => void,
	): void {
		this.state(duid).areasListener = callback;
	}

	public setSupportedMaps(duid: string, maps: ServiceArea.Map[]): void {
		this.state(duid).supportedMaps = maps;
	}

	public getSupportedMaps(duid: string): ServiceArea.Map[] {
		return this.vacuums.get(duid)?.supportedMaps ?? [];
	}

	public setSupportedAreas(duid: string, supportedAreas: ServiceArea.Area[]): void {
		const state = this.state(duid);
		state.supportedAreas = supportedAreas;
		state.areasListener?.(supportedAreas, state.supportedMaps ?? []);
	}

	public setSupportedAreaIndexMap(duid: string, indexMap: RoomIndexMap): void {
		this.state(duid).areaIndexMap = indexMap;
	}

	public setSupportedRoutines(duid: string, routineAsRooms: ServiceArea.Area[]): void {
		this.state(duid).supportedRoutines = routineAsRooms;
	}

	public getSupportedAreas(duid: string): ServiceArea.Area[] {
		return this.vacuums.get(duid)?.supportedAreas ?? [];
	}

	public getSupportedAreasIndexMap(duid: string): RoomIndexMap | undefined {
		return this.vacuums.get(duid)?.areaIndexMap;
	}

	public mergeSupportedAreasForMap(
		duid: string,
		mapId: number,
		incomingAreas: ServiceArea.Area[],
		incomingIndexMap: RoomIndexMap,
	): void {
		const existingAreas = this.getSupportedAreas(duid);
		const existingIndexMap = this.getSupportedAreasIndexMap(duid);
		const { supportedAreas, roomIndexMap } = mergeSupportedAreasByMap(
			existingAreas,
			incomingAreas,
			mapId,
			existingIndexMap,
			incomingIndexMap,
		);
		this.setSupportedAreaIndexMap(duid, roomIndexMap);
		this.setSupportedAreas(duid, supportedAreas);
	}

	public getSupportedRoutines(duid: string): ServiceArea.Area[] | undefined {
		return this.vacuums.get(duid)?.supportedRoutines;
	}

	private async fetchAndApplyMapInfo(duid: string): Promise<MapInfo | undefined> {
		if (!this.serviceRouting) {
			throw new DeviceError('Service routing not initialized', duid);
		}

		const mapInfo = await this.serviceRouting.getMapInfo(duid);
		this.state(duid).mapInfo = mapInfo;
		if (mapInfo.hasRooms) {
			const rooms = this.vacuums.get(duid)?.deviceRooms ?? [];
			const roomMappings = mapInfo.allRooms.map((dto) => HomeModelMapper.toRoomMapping(dto, rooms));
			const homeEntity = new HomeEntity(0, '', new RoomMap(roomMappings), mapInfo, 0);
			this.applyAreasResult(duid, getSupportedAreas(homeEntity, this.logger, this.enableMultipleMap));
		} else if (mapInfo.maps.length > 0) {
			this.setSupportedMaps(duid, toSupportedMaps(mapInfo, this.enableMultipleMap));
		}
		return mapInfo;
	}

	private applyAreasResult(duid: string, result: SupportedAreasResult, mergeMapId?: number): void {
		this.setSupportedMaps(duid, result.supportedMaps);
		if (this.enableMultipleMap && mergeMapId !== undefined) {
			this.mergeSupportedAreasForMap(duid, mergeMapId, result.supportedAreas, result.roomIndexMap);
			return;
		}
		this.setSupportedAreaIndexMap(duid, result.roomIndexMap);
		this.setSupportedAreas(duid, result.supportedAreas);
	}

	/** Publish areas/maps from a computed {@link SupportedAreasResult} (live push path). */
	public applySupportedAreasResult(duid: string, result: SupportedAreasResult, mergeMapId?: number): void {
		this.applyAreasResult(duid, result, mergeMapId);
	}

	private isPhysicalMapId(mapId: number): boolean {
		return mapId >= 0 && mapId !== ROUTINE_MAP_ID;
	}

	private hasAreasForMap(duid: string, mapId: number): boolean {
		return this.getSupportedAreas(duid).some((a) => a.mapId === mapId);
	}

	private applyRoomMapData(duid: string, rawData: RawRoomMappingData, expectedMapId?: number): number | undefined {
		if (!rawData || rawData.length === 0) {
			return undefined;
		}

		const storedMapInfo = this.vacuums.get(duid)?.mapInfo ?? MapInfo.empty();
		const resolvedMapId = storedMapInfo.resolveMapIdForRoomData(rawData, expectedMapId);

		if (!this.enableMultipleMap) {
			const primaryMapId = this.getPrimaryMapId(duid);
			if (primaryMapId !== undefined && resolvedMapId !== primaryMapId) {
				return undefined;
			}
		}

		const rooms = this.vacuums.get(duid)?.deviceRooms ?? [];
		const roomMappings = HomeModelMapper.rawRoomDataToRoomMappings(rawData, resolvedMapId, storedMapInfo, rooms);
		const homeEntity = new HomeEntity(0, '', new RoomMap(roomMappings), storedMapInfo, 0);
		this.applyAreasResult(
			duid,
			getSupportedAreas(homeEntity, this.logger, this.enableMultipleMap),
			this.enableMultipleMap ? resolvedMapId : undefined,
		);
		return resolvedMapId;
	}

	private async fetchAndApplyRoomMap(
		duid: string,
		activeMap: number,
		expectedMapId?: number,
	): Promise<number | undefined> {
		if (!this.serviceRouting) {
			throw new DeviceError('Service routing not initialized', duid);
		}

		const rawData = await this.serviceRouting.getRoomMap(duid, activeMap);
		return this.applyRoomMapData(duid, rawData, expectedMapId);
	}

	public async ensureAreasForMap(duid: string, mapId: number, options?: { switchFirst?: boolean }): Promise<boolean> {
		if (!this.isPhysicalMapId(mapId)) {
			return true;
		}
		if (!this.enableMultipleMap) {
			const primaryMapId = this.getPrimaryMapId(duid);
			if (primaryMapId !== undefined && mapId !== primaryMapId) {
				return this.hasAreasForMap(duid, mapId);
			}
		}
		if (this.hasAreasForMap(duid, mapId)) {
			return true;
		}

		try {
			if (options?.switchFirst === true && this.serviceRouting) {
				await this.serviceRouting.switchMap(duid, mapId);
			}
			await this.fetchAndApplyRoomMap(duid, mapId, mapId);
		} catch (err) {
			this.logger.error(`AreaManagementService - ensureAreasForMap failed for ${duid} map ${mapId}: ${String(err)}`);
			return false;
		}

		return this.hasAreasForMap(duid, mapId);
	}

	public async getMapInfo(duid: string): Promise<MapInfo | undefined> {
		this.logger.debug('AreaManagementService - getMapInfo', duid);
		if (this.liveMapUpdates) {
			if (!this.serviceRouting) {
				throw new DeviceError('Service routing not initialized', duid);
			}
			await this.serviceRouting.getMapInfoV2(duid);
			return undefined;
		}
		return this.fetchAndApplyMapInfo(duid);
	}

	public async getRoomMap(duid: string, activeMap: number): Promise<RawRoomMappingData | undefined> {
		this.logger.debug('AreaManagementService - getRoomMap', duid);
		if (this.liveMapUpdates) {
			if (!this.serviceRouting) {
				throw new DeviceError('Service routing not initialized', duid);
			}
			await this.serviceRouting.getRoomMapV2(duid, activeMap);
			return undefined;
		}
		if (!this.serviceRouting) {
			throw new DeviceError('Service routing not initialized', duid);
		}
		const rawData = await this.serviceRouting.getRoomMap(duid, activeMap);
		this.applyRoomMapData(duid, rawData);
		return rawData;
	}

	public async resolveInitialAreas(
		duid: string,
	): Promise<{ supportedAreas: ServiceArea.Area[]; supportedMaps: ServiceArea.Map[] }> {
		this.logger.debug('AreaManagementService - resolveInitialAreas', duid);

		try {
			const canSwitch = await this.restoreInterruptedSwitch(duid);
			const mapInfo = await this.fetchAndApplyMapInfo(duid);
			const maps = mapInfo?.maps.filter((map) => this.isPhysicalMapId(map.id)) ?? [];

			if (this.enableMultipleMap && this.serviceRouting && maps.length > 1) {
				await this.resolveMultiMapAreas(duid, maps, canSwitch);
			} else {
				await this.fetchAndApplyRoomMap(duid, -1);
			}

			if (this.enableMultipleMap && mapInfo && this.serviceRouting) {
				this.sortSupportedAreasByMap(duid);
			}
		} catch (err) {
			this.logger.error(`AreaManagementService - resolveInitialAreas failed for ${duid}: ${String(err)}`);
		}

		const supportedAreas = this.getSupportedAreas(duid);
		const supportedMaps = this.getSupportedMaps(duid);

		return { supportedAreas, supportedMaps };
	}

	/** Switch back to the floor an earlier run left, when that run stopped while reading floors. */
	private async restoreInterruptedSwitch(duid: string): Promise<boolean> {
		const marker = await this.mapRoomStore?.loadRestoreMarker(duid);
		if (!marker) return true;

		const state = await this.readMapState(duid);
		if (state?.mapId === undefined) return false;

		// Only act when the robot is still exactly where the plugin left it
		if (marker.targetMapIds.includes(state.mapId) && Date.now() - marker.savedAt <= MAP_RESTORE_MARKER_MAX_AGE_MS) {
			if (!state.isIdle || !(await this.switchAndConfirm(duid, marker.restoreMapId))) {
				this.logger.warn(
					`[${duid}] Could not switch back to map ${marker.restoreMapId} yet, trying again at a later restart`,
				);
				return false;
			}
			this.logger.info(`[${duid}] Switched back to map ${marker.restoreMapId} after an interrupted map read`);
			// Rooms may still describe the floor just left
			await this.delay(MAP_SWITCH_SETTLE_DELAY_MS);
		}

		await this.mapRoomStore?.clearRestoreMarker(duid);
		return true;
	}

	/** Several maps: read the current one, reuse saved rooms, switch only for unknown or re-saved maps. */
	private async resolveMultiMapAreas(duid: string, maps: MapEntry[], canSwitch: boolean): Promise<void> {
		const state = await this.readMapState(duid);
		const currentMap = maps.find((map) => map.id === state?.mapId);
		const saved = (await this.mapRoomStore?.load(duid)) ?? {};
		const next: SavedMapRoomsById = {};

		const currentWasRead = currentMap !== undefined && (await this.readMapRooms(duid, currentMap, next));

		const pending: MapEntry[] = [];
		for (const map of maps) {
			if (map === currentMap && currentWasRead) continue;
			const entry = saved[map.id];
			if (entry) next[map.id] = entry;
			// Areas already present come from the robot's own map list
			if (this.hasAreasForMap(duid, map.id)) continue;
			if (entry) this.applyRoomMapData(duid, entry.rooms, map.id);
			if (map !== currentMap && (!entry || entry.addTime !== map.addTime)) pending.push(map);
		}

		// One more try, otherwise the floor the robot is on stays without rooms
		if (currentMap && !currentWasRead && !this.hasAreasForMap(duid, currentMap.id)) {
			await this.readMapRooms(duid, currentMap, next);
		}

		if (!currentMap && this.getSupportedAreas(duid).length === 0) {
			// Current map unknown: show what the robot returns, never save it
			await this.fetchAndApplyRoomMap(duid, -1);
		}

		if (canSwitch && currentMap && pending.length > 0) {
			await this.readMapsBySwitching(duid, pending, currentMap, next);
		}

		await this.mapRoomStore?.save(duid, next);
	}

	private async readMapState(duid: string): Promise<DeviceMapState | undefined> {
		try {
			return await this.serviceRouting?.getMapState(duid);
		} catch (err) {
			this.logger.debug(`AreaManagementService - readMapState failed for ${duid}: ${String(err)}`);
			return undefined;
		}
	}

	/** `previousRooms`: list of the floor the robot just left, to catch an answer that still describes it. */
	private async readMapRooms(
		duid: string,
		map: MapEntry,
		next: SavedMapRoomsById,
		previousRooms?: RawRoomMappingData,
	): Promise<boolean> {
		if (!this.serviceRouting) return false;
		try {
			let rooms = await this.serviceRouting.getRoomMap(duid, map.id);
			if (previousRooms && isDeepStrictEqual(rooms, previousRooms)) {
				await this.delay(MAP_SWITCH_SETTLE_DELAY_MS);
				rooms = await this.serviceRouting.getRoomMap(duid, map.id);
			}
			// An empty answer can also mean a timeout, so it is never saved
			if (!rooms || rooms.length === 0) return false;
			const sameAsPrevious = previousRooms !== undefined && isDeepStrictEqual(rooms, previousRooms);
			// A saved list of this floor is safer than one that may belong to the previous floor
			if (sameAsPrevious && next[map.id]) return false;
			this.applyRoomMapData(duid, rooms, map.id);
			if (sameAsPrevious) {
				this.logger.info(`[${duid}] Map ${map.id} reports the same rooms as the previous floor, not saving them`);
			} else {
				next[map.id] = { addTime: map.addTime, rooms };
			}
			return true;
		} catch (err) {
			this.logger.error(`AreaManagementService - reading rooms of map ${map.id} failed for ${duid}: ${String(err)}`);
			return false;
		}
	}

	/** One read with nothing to compare against; undefined when empty or failed. */
	private async readUncheckedRooms(duid: string, mapId: number): Promise<RawRoomMappingData | undefined> {
		try {
			const rooms = await this.serviceRouting?.getRoomMap(duid, mapId);
			return rooms && rooms.length > 0 ? rooms : undefined;
		} catch (err) {
			this.logger.error(`AreaManagementService - reading rooms of map ${mapId} failed for ${duid}: ${String(err)}`);
			return undefined;
		}
	}

	/**
	 * A list read with nothing to compare against may describe the floor just left.
	 * The starting floor is read after the switch back and used to check it.
	 */
	private async applyUnverifiedRooms(
		duid: string,
		unverified: UnverifiedRooms,
		currentMap: MapEntry,
		lastRooms: RawRoomMappingData,
		next: SavedMapRoomsById,
		canCheck: boolean,
	): Promise<void> {
		const { map, rooms } = unverified;
		let proven = false;
		if (canCheck && this.serviceRouting) {
			try {
				let currentRooms = await this.serviceRouting.getRoomMap(duid, currentMap.id);
				const describesTarget = (list: RawRoomMappingData | undefined): boolean =>
					isDeepStrictEqual(list, lastRooms) || isDeepStrictEqual(list, rooms);
				const firstMatched = describesTarget(currentRooms);
				if (firstMatched) {
					await this.delay(MAP_SWITCH_SETTLE_DELAY_MS);
					currentRooms = await this.serviceRouting.getRoomMap(duid, currentMap.id);
				}
				if (!currentRooms || currentRooms.length === 0) {
					// Starting floor reports no rooms, so there is no list to confuse this one with, unless it just answered one
					proven = !firstMatched;
				} else if (!describesTarget(currentRooms)) {
					next[currentMap.id] = { addTime: currentMap.addTime, rooms: currentRooms };
					this.applyRoomMapData(duid, currentRooms, currentMap.id);
					proven = true;
				}
			} catch (err) {
				this.logger.error(
					`AreaManagementService - reading rooms of map ${currentMap.id} failed for ${duid}: ${String(err)}`,
				);
			}
		}
		if (proven) {
			next[map.id] = { addTime: map.addTime, rooms };
		} else {
			// A saved list of this floor is safer than an unchecked one
			if (next[map.id]) return;
			this.logger.info(`[${duid}] Map ${map.id} rooms could not be checked against another floor, not saving them`);
		}
		this.applyRoomMapData(duid, rooms, map.id);
	}

	private async readMapsBySwitching(
		duid: string,
		maps: MapEntry[],
		currentMap: MapEntry,
		next: SavedMapRoomsById,
	): Promise<void> {
		const currentMapId = currentMap.id;
		let switched = false;
		let unconfirmed = false;
		let previousRooms = next[currentMapId]?.rooms;
		let unverified: UnverifiedRooms | undefined;
		let lastTargetListed = false;
		const targetMapIds: number[] = [];
		for (const map of maps) {
			const state = await this.readMapState(duid);
			if (!state?.isIdle) {
				this.logger.info(`[${duid}] Vacuum is not docked or idle, remaining maps will be read at a later restart`);
				break;
			}
			switched = true;
			targetMapIds.push(map.id);
			await this.mapRoomStore?.saveRestoreMarker(duid, {
				restoreMapId: currentMapId,
				targetMapIds: [...targetMapIds],
				savedAt: Date.now(),
			});
			if (!(await this.switchAndConfirm(duid, map.id))) {
				this.logger.warn(`[${duid}] Map ${map.id} did not load, remaining maps will be read at a later restart`);
				unconfirmed = true;
				break;
			}
			lastTargetListed = false;
			if (previousRooms === undefined) {
				const rooms = await this.readUncheckedRooms(duid, map.id);
				if (rooms) {
					unverified = { map, rooms };
					previousRooms = rooms;
					lastTargetListed = true;
				}
			} else if (await this.readMapRooms(duid, map, next, previousRooms)) {
				// Only an accepted read replaces the list of the floor just left
				previousRooms = next[map.id]?.rooms ?? previousRooms;
				lastTargetListed = true;
			}
		}

		if (!switched) return;
		if (unconfirmed) {
			await this.delay(MAP_SWITCH_SETTLE_DELAY_MS);
		}
		const switchedBack = await this.switchAndConfirm(duid, currentMapId);
		if (switchedBack) {
			await this.mapRoomStore?.clearRestoreMarker(duid);
		} else {
			this.logger.warn(
				unconfirmed
					? `[${duid}] Could not confirm switch back to map ${currentMapId}, the robot may be on a different floor`
					: `[${duid}] Could not switch back to map ${currentMapId}, please select it in the Roborock app`,
			);
		}
		if (unverified && previousRooms) {
			// A confirmation proves nothing while a target switch is still pending,
			// and without the last floor's list a late answer describing it cannot be recognised
			const canCheck = switchedBack && !unconfirmed && lastTargetListed;
			await this.applyUnverifiedRooms(duid, unverified, currentMap, previousRooms, next, canCheck);
		}
	}

	private delay(ms: number): Promise<void> {
		return new Promise<void>((resolve) => setTimeout(resolve, ms));
	}

	/** `switchMap` does not wait for the robot, so poll until it reports the target map. Never throws. */
	private async switchAndConfirm(duid: string, mapId: number): Promise<boolean> {
		try {
			await this.serviceRouting?.switchMap(duid, mapId);
		} catch (err) {
			this.logger.warn(`AreaManagementService - switchMap to ${mapId} failed for ${duid}: ${String(err)}`);
			return false;
		}
		for (let attempt = 0; attempt < MAP_SWITCH_CONFIRM_ATTEMPTS; attempt++) {
			await this.delay(MAP_SWITCH_CONFIRM_INTERVAL_MS);
			if ((await this.readMapState(duid))?.mapId === mapId) return true;
		}
		return false;
	}

	private sortSupportedAreasByMap(duid: string): void {
		const existingAreas = this.getSupportedAreas(duid);
		const existingIndexMap = this.getSupportedAreasIndexMap(duid);

		const indexedAreas = existingAreas.map((area, oldAreaId) => ({ area, oldAreaId }));
		const sortedIndexedAreas = [...indexedAreas].sort((a, b) => (a.area.mapId ?? 0) - (b.area.mapId ?? 0));

		const sortedAreas = sortedIndexedAreas.map(
			({ area }, newAreaId) => new ServiceArea.Area({ ...area, areaId: newAreaId }),
		);

		const areaInfos = new Map<number, AreaInfo>();
		const roomInfos = new Map<string, SegmentInfo>();

		sortedIndexedAreas.forEach(({ oldAreaId }, newAreaId) => {
			const info = existingIndexMap?.areaInfo.get(oldAreaId);
			if (!info) {
				return;
			}
			areaInfos.set(newAreaId, info);
			const mapId = info.mapId ?? 0;
			roomInfos.set(`${info.roomId}-${mapId}`, {
				areaId: newAreaId,
				mapId,
				roomName: info.roomName,
			});
		});

		const sortedIndexMap = new RoomIndexMap(areaInfos, roomInfos);
		this.setSupportedAreaIndexMap(duid, sortedIndexMap);
		this.setSupportedAreas(duid, sortedAreas);
	}

	public startPeriodicRefresh(duid: string, intervalMs = 5 * 60 * 1000): void {
		this.stopPeriodicRefresh(duid);
		const handle = setInterval(() => {
			this.logger.debug(`AreaManagementService - periodic area refresh for ${duid}`);
			this.getMapInfo(duid).catch((err: unknown) => {
				this.logger.error(`AreaManagementService - getMapInfo refresh failed for ${duid}: ${String(err)}`);
			});
		}, intervalMs);
		this.state(duid).refreshTimer = handle;
	}

	public stopPeriodicRefresh(duid: string): void {
		const state = this.vacuums.get(duid);
		if (state?.refreshTimer) {
			clearInterval(state.refreshTimer);
			state.refreshTimer = undefined;
		}
	}

	public async getScenes(homeId: number): Promise<Scene[] | undefined> {
		if (!this.iotApi) {
			throw new DeviceError('IoT API not initialized');
		}

		return this.iotApi.getScenes(homeId);
	}

	public async startScene(sceneId: number): Promise<unknown> {
		if (!this.iotApi) {
			throw new DeviceError('IoT API not initialized');
		}

		return this.iotApi.startScene(sceneId);
	}

	public setV1ResolvedSegment(duid: string, segmentId: number): void {
		const state = this.state(duid);
		const pending = state.v1Pending;
		const consecutiveCount = pending && pending.segmentId === segmentId ? pending.consecutiveCount + 1 : 1;
		state.v1Pending = { segmentId, consecutiveCount };

		const confirmed = consecutiveCount >= AreaManagementService.V1_SEGMENT_CONFIRMATION_THRESHOLD;
		this.logger.debug('AreaManagementService - setV1ResolvedSegment', { duid, segmentId, consecutiveCount, confirmed });

		if (confirmed) {
			state.v1Room = { segmentId, resolvedAtMs: Date.now() };
		}
	}

	public getV1ResolvedSegment(duid: string, maxAgeMs = 30_000): number | undefined {
		const cached = this.vacuums.get(duid)?.v1Room;
		if (!cached) return undefined;
		if (Date.now() - cached.resolvedAtMs > maxAgeMs) return undefined;
		return cached.segmentId;
	}

	/** Cache an unresolved Q10 room resolution so it can be retried once areas update. */
	public setPendingRoomResolution(duid: string, message: ServiceAreaUpdateMessage): void {
		this.state(duid).pendingQ10 = { message, cachedAtMs: Date.now() };
	}

	/** Consume (get + clear) a cached pending Q10 room resolution if it exists and is still fresh. */
	public consumePendingRoomResolution(duid: string): ServiceAreaUpdateMessage | undefined {
		const pending = this.vacuums.get(duid)?.pendingQ10;
		this.clearPendingRoomResolution(duid);
		if (!pending) return undefined;
		if (Date.now() - pending.cachedAtMs > AreaManagementService.PENDING_Q10_RESOLUTION_MAX_AGE_MS) return undefined;
		return pending.message;
	}

	/** Clear a cached pending Q10 room resolution for a device (no return value). */
	public clearPendingRoomResolution(duid: string): void {
		const state = this.vacuums.get(duid);
		if (state) state.pendingQ10 = undefined;
	}

	public async requestV1MapRefresh(duid: string): Promise<void> {
		if (!this.serviceRouting) return;
		const sentAt = this.vacuums.get(duid)?.v1MapRequestSentAt;
		if (sentAt !== undefined && Date.now() - sentAt < V1_MAP_REQUEST_MIN_INTERVAL_MS) return;
		this.state(duid).v1MapRequestSentAt = Date.now();
		try {
			await this.serviceRouting.requestHomeMapPush(duid);
		} catch (err: unknown) {
			this.logger.debug(`[${duid}] requestV1MapRefresh failed: ${err instanceof Error ? err.message : String(err)}`);
		}
	}

	/** Clear all area management data and stop all refresh timers. */
	public clearAll(): void {
		for (const duid of this.vacuums.keys()) {
			this.stopPeriodicRefresh(duid);
		}
		this.vacuums.clear();
		this.logger.debug('AreaManagementService - All data cleared');
	}
}
