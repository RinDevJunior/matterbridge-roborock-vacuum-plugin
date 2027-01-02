import type { AnsiLogger } from 'matterbridge/logger';
import type NodePersist from 'node-persist';

import type { RawRoomMappingData } from '../roborockCommunication/models/home/index.js';

export interface SavedMapRooms {
	addTime?: number;
	rooms: RawRoomMappingData;
}

export type SavedMapRoomsById = Record<string, SavedMapRooms>;

/** Written before a floor switch and removed after the switch back, so an interrupted run can restore the floor. */
export interface MapRestoreMarker {
	restoreMapId: number;
	/** Every floor visited in the run so far, the robot may be on any of them when the run stopped. */
	targetMapIds: number[];
	savedAt: number;
}

const KEY_PREFIX = 'mapRooms-';
const RESTORE_KEY_PREFIX = 'mapRestore-';

function isRoomMappingData(value: unknown): value is RawRoomMappingData {
	return (
		Array.isArray(value) &&
		value.length > 0 &&
		value.every((item: unknown) => Array.isArray(item) && typeof item[0] === 'number' && typeof item[1] === 'string')
	);
}

function parseSavedMapRooms(raw: unknown): SavedMapRoomsById {
	const result: SavedMapRoomsById = {};
	if (!raw || typeof raw !== 'object') return result;
	for (const [mapId, entry] of Object.entries(raw)) {
		if (!entry || typeof entry !== 'object' || !('rooms' in entry) || !isRoomMappingData(entry.rooms)) continue;
		const addTime = 'addTime' in entry && typeof entry.addTime === 'number' ? entry.addTime : undefined;
		result[mapId] = { addTime, rooms: entry.rooms };
	}
	return result;
}

/** Safe wrapper over node-persist for each map's raw room mapping. No method ever rejects. */
export class MapRoomStore {
	// Devices whose last load failed: saving then would overwrite stored maps with only this run's rooms
	private readonly unreadable = new Set<string>();

	public constructor(
		private readonly persist: NodePersist.LocalStorage,
		private readonly log: AnsiLogger,
	) {}

	public async load(duid: string): Promise<SavedMapRoomsById> {
		try {
			const raw: unknown = await this.persist.getItem(`${KEY_PREFIX}${duid}`);
			this.unreadable.delete(duid);
			return parseSavedMapRooms(raw);
		} catch (error) {
			this.unreadable.add(duid);
			this.log.warn(
				`[${duid}] Failed to load saved map rooms: ${error instanceof Error ? error.message : String(error)}`,
			);
			return {};
		}
	}

	public async save(duid: string, maps: SavedMapRoomsById): Promise<void> {
		if (this.unreadable.has(duid)) return;
		try {
			await this.persist.setItem(`${KEY_PREFIX}${duid}`, maps);
		} catch (error) {
			this.log.warn(`[${duid}] Failed to save map rooms: ${error instanceof Error ? error.message : String(error)}`);
		}
	}

	public async loadRestoreMarker(duid: string): Promise<MapRestoreMarker | undefined> {
		try {
			const raw: unknown = await this.persist.getItem(`${RESTORE_KEY_PREFIX}${duid}`);
			if (!raw || typeof raw !== 'object') return undefined;
			if (!('restoreMapId' in raw) || !('targetMapIds' in raw) || !('savedAt' in raw)) return undefined;
			if (
				typeof raw.restoreMapId !== 'number' ||
				!Array.isArray(raw.targetMapIds) ||
				!raw.targetMapIds.every((id: unknown) => typeof id === 'number') ||
				typeof raw.savedAt !== 'number'
			) {
				return undefined;
			}
			return { restoreMapId: raw.restoreMapId, targetMapIds: raw.targetMapIds, savedAt: raw.savedAt };
		} catch (error) {
			this.log.warn(
				`[${duid}] Failed to load map restore marker: ${error instanceof Error ? error.message : String(error)}`,
			);
			return undefined;
		}
	}

	public async saveRestoreMarker(duid: string, marker: MapRestoreMarker): Promise<void> {
		try {
			await this.persist.setItem(`${RESTORE_KEY_PREFIX}${duid}`, marker);
		} catch (error) {
			this.log.warn(
				`[${duid}] Failed to save map restore marker: ${error instanceof Error ? error.message : String(error)}`,
			);
		}
	}

	public async clearRestoreMarker(duid: string): Promise<void> {
		try {
			await this.persist.removeItem(`${RESTORE_KEY_PREFIX}${duid}`);
		} catch (error) {
			this.log.warn(
				`[${duid}] Failed to clear map restore marker: ${error instanceof Error ? error.message : String(error)}`,
			);
		}
	}
}
