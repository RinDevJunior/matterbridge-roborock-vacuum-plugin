import type { AnsiLogger } from 'matterbridge/logger';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
	MAP_RESTORE_MARKER_MAX_AGE_MS,
	MAP_SWITCH_CONFIRM_ATTEMPTS,
	MAP_SWITCH_CONFIRM_INTERVAL_MS,
	MAP_SWITCH_SETTLE_DELAY_MS,
} from '../../constants/index.js';
import { MapInfo } from '../../core/application/models/index.js';
import type { MultipleMapDto, RoomDto } from '../../roborockCommunication/models/home/index.js';
import type { RawRoomMappingData } from '../../roborockCommunication/models/index.js';
import { AreaManagementService } from '../../services/areaManagementService.js';
import { MessageRoutingService } from '../../services/index.js';
import { MapRoomStore, type SavedMapRoomsById } from '../../services/mapRoomStore.js';
import { asPartial, createMockLocalStorage, createMockLogger } from '../helpers/testUtils.js';

const DUID = 'duid-1';
const STORE_KEY = `mapRooms-${DUID}`;

const ROOMS_MAP_0: RawRoomMappingData = [
	[1, '11100845', 14],
	[2, '11100849', 9],
];
const ROOMS_MAP_2: RawRoomMappingData = [
	[3, '11100842', 6],
	[4, '11100847', 1],
];
const ROOMS_OLD: RawRoomMappingData = [[9, '11100900', 1]];
const CLOUD_ROOMS: RoomDto[] = [{ id: 11100842, name: 'Kitchen cloud' }];
const LIST_ROOMS = [{ id: 1, tag: 14, iot_name_id: '11100845', iot_name: 'Living' }];

interface MapSpec {
	id: number;
	addTime: number;
	withRooms?: boolean;
}

/** Map list; maps without rooms are published as map entries only. */
function createMapInfo(specs: MapSpec[]): MapInfo {
	return new MapInfo({
		max_multi_map: specs.length,
		max_bak_map: 0,
		multi_map_count: specs.length,
		map_info: specs.map((spec) => ({
			mapFlag: spec.id,
			add_time: spec.addTime,
			length: 0,
			name: `Map ${spec.id}`,
			bak_maps: [],
			rooms: spec.withRooms === true ? LIST_ROOMS : [],
		})),
	} satisfies MultipleMapDto);
}

function twoMaps(): MapInfo {
	return createMapInfo([
		{ id: 0, addTime: 100 },
		{ id: 2, addTime: 100 },
	]);
}

function createMockRoutingService() {
	return asPartial<MessageRoutingService>({
		getMapInfo: vi.fn(),
		getRoomMap: vi.fn(),
		switchMap: vi.fn(),
		getMapState: vi.fn(),
	});
}

describe('AreaManagementService startup with several maps', () => {
	let logger: AnsiLogger;
	let routing: MessageRoutingService;
	let items: Map<string, unknown>;
	let store: MapRoomStore;
	let service: AreaManagementService;

	/** Robot whose active map follows each switchMap call; rooms are answered per map id. */
	function simulateRobot(activeMap: number, rooms: Partial<Record<number, RawRoomMappingData>>, idle = true): void {
		let active = activeMap;
		vi.mocked(routing.switchMap).mockImplementation(async (_duid, mapId) => {
			active = mapId;
		});
		vi.mocked(routing.getMapState).mockImplementation(async () => ({ mapId: active, isIdle: idle }));
		vi.mocked(routing.getRoomMap).mockImplementation(async (_duid, mapId) => rooms[mapId] ?? []);
	}

	function seedStore(saved: SavedMapRoomsById): void {
		items.set(STORE_KEY, saved);
	}

	function savedAfterStart(): unknown {
		return items.get(STORE_KEY);
	}

	/** Start without awaiting, flush the switch-confirm timers, then collect the result. */
	async function startService(target: AreaManagementService = service) {
		const pending = target.resolveInitialAreas(DUID);
		await vi.runAllTimersAsync();
		return pending;
	}

	beforeEach(() => {
		vi.clearAllMocks();
		vi.useFakeTimers();
		logger = createMockLogger();
		routing = createMockRoutingService();
		items = new Map<string, unknown>();
		const persist = createMockLocalStorage({
			getItem: vi.fn((key: string) => items.get(key) ?? null),
			setItem: vi.fn((key: string, value: unknown) => {
				items.set(key, value);
				return {};
			}),
		});
		vi.mocked(persist.removeItem).mockImplementation(async (key) => {
			items.delete(key);
			return asPartial<Awaited<ReturnType<typeof persist.removeItem>>>({});
		});
		store = new MapRoomStore(persist, logger);
		service = new AreaManagementService(logger, routing, false, true, store);
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.clearAllMocks();
	});

	describe('saved maps', () => {
		it('should not switch maps when every map is saved with the same addTime', async () => {
			// Arrange
			vi.mocked(routing.getMapInfo).mockResolvedValue(
				createMapInfo([
					{ id: 0, addTime: 100 },
					{ id: 1, addTime: 100 },
					{ id: 2, addTime: 100 },
				]),
			);
			seedStore({
				'0': { addTime: 100, rooms: ROOMS_MAP_0 },
				'1': { addTime: 100, rooms: ROOMS_MAP_2 },
				'2': { addTime: 100, rooms: ROOMS_MAP_0 },
			});
			simulateRobot(0, { 0: ROOMS_MAP_0 });
			// Act
			const result = await startService();
			// Assert
			expect(routing.switchMap).not.toHaveBeenCalled();
			expect(routing.getRoomMap).toHaveBeenCalledTimes(1);
			expect(routing.getRoomMap).toHaveBeenCalledWith(DUID, 0);
			expect(result.supportedAreas.map((area) => area.mapId)).toEqual(expect.arrayContaining([0, 1, 2]));
		});

		it('should switch to an unknown idle map, read and save it, then switch back to the current map', async () => {
			// Arrange
			vi.mocked(routing.getMapInfo).mockResolvedValue(
				createMapInfo([
					{ id: 0, addTime: 100 },
					{ id: 2, addTime: 100 },
				]),
			);
			simulateRobot(0, { 0: ROOMS_MAP_0, 2: ROOMS_MAP_2 });
			// Act
			await startService();
			// Assert
			expect(routing.switchMap).toHaveBeenCalledTimes(2);
			expect(routing.switchMap).toHaveBeenNthCalledWith(1, DUID, 2);
			expect(routing.switchMap).toHaveBeenLastCalledWith(DUID, 0);
			expect(savedAfterStart()).toEqual({
				'0': { addTime: 100, rooms: ROOMS_MAP_0 },
				'2': { addTime: 100, rooms: ROOMS_MAP_2 },
			});
		});

		it('should give the current map its own id when it is the second map in the list', async () => {
			// Arrange
			vi.mocked(routing.getMapInfo).mockResolvedValue(
				createMapInfo([
					{ id: 0, addTime: 100 },
					{ id: 2, addTime: 100 },
				]),
			);
			simulateRobot(2, { 0: ROOMS_MAP_0, 2: ROOMS_MAP_2 });
			// Act
			const result = await startService();
			// Assert
			expect(routing.getRoomMap).toHaveBeenCalledWith(DUID, 2);
			expect(result.supportedAreas.some((area) => area.mapId === 2)).toBe(true);
			expect(routing.switchMap).toHaveBeenLastCalledWith(DUID, 2);
		});

		it('should show saved rooms without switching when the robot is busy', async () => {
			// Arrange
			vi.mocked(routing.getMapInfo).mockResolvedValue(
				createMapInfo([
					{ id: 0, addTime: 100 },
					{ id: 2, addTime: 100 },
				]),
			);
			seedStore({ '2': { addTime: 100, rooms: ROOMS_MAP_2 } });
			simulateRobot(0, { 0: ROOMS_MAP_0 }, false);
			// Act
			const result = await startService();
			// Assert
			expect(routing.switchMap).not.toHaveBeenCalled();
			expect(result.supportedAreas.some((area) => area.mapId === 2)).toBe(true);
		});

		it('should leave an unknown map without rooms when the robot is busy', async () => {
			// Arrange
			vi.mocked(routing.getMapInfo).mockResolvedValue(
				createMapInfo([
					{ id: 0, addTime: 100 },
					{ id: 2, addTime: 100 },
				]),
			);
			simulateRobot(0, { 0: ROOMS_MAP_0 }, false);
			// Act
			const result = await startService();
			// Assert
			expect(routing.switchMap).not.toHaveBeenCalled();
			expect(result.supportedAreas.some((area) => area.mapId === 2)).toBe(false);
		});

		it('should re-read a map whose addTime changed when the robot is idle', async () => {
			// Arrange
			vi.mocked(routing.getMapInfo).mockResolvedValue(
				createMapInfo([
					{ id: 0, addTime: 100 },
					{ id: 2, addTime: 100 },
				]),
			);
			seedStore({ '2': { addTime: 50, rooms: ROOMS_OLD } });
			simulateRobot(0, { 0: ROOMS_MAP_0, 2: ROOMS_MAP_2 });
			// Act
			await startService();
			// Assert
			expect(routing.switchMap).toHaveBeenCalledWith(DUID, 2);
			expect(routing.getRoomMap).toHaveBeenCalledWith(DUID, 2);
			expect(savedAfterStart()).toMatchObject({ '2': { addTime: 100, rooms: ROOMS_MAP_2 } });
		});

		it('should use the saved list and keep the old addTime when the robot is busy', async () => {
			// Arrange
			vi.mocked(routing.getMapInfo).mockResolvedValue(
				createMapInfo([
					{ id: 0, addTime: 100 },
					{ id: 2, addTime: 100 },
				]),
			);
			seedStore({ '2': { addTime: 50, rooms: ROOMS_OLD } });
			simulateRobot(0, { 0: ROOMS_MAP_0 }, false);
			// Act
			const result = await startService();
			// Assert
			expect(routing.switchMap).not.toHaveBeenCalled();
			expect(result.supportedAreas.some((area) => area.mapId === 2)).toBe(true);
			expect(savedAfterStart()).toMatchObject({ '2': { addTime: 50, rooms: ROOMS_OLD } });
		});

		it('should read rooms from the map list without switching when the list already has rooms', async () => {
			// Arrange
			vi.mocked(routing.getMapInfo).mockResolvedValue(
				createMapInfo([
					{ id: 0, addTime: 100, withRooms: true },
					{ id: 2, addTime: 100, withRooms: true },
				]),
			);
			simulateRobot(0, { 0: ROOMS_MAP_0 });
			// Act
			const result = await startService();
			// Assert
			expect(routing.switchMap).not.toHaveBeenCalled();
			expect(routing.getRoomMap).not.toHaveBeenCalledWith(DUID, 2);
			expect(result.supportedAreas.some((area) => area.mapId === 2)).toBe(true);
		});

		it('should apply saved rooms and never switch when the current map is unknown', async () => {
			// Arrange
			vi.mocked(routing.getMapInfo).mockResolvedValue(
				createMapInfo([
					{ id: 0, addTime: 100 },
					{ id: 2, addTime: 100 },
				]),
			);
			seedStore({ '2': { addTime: 100, rooms: ROOMS_MAP_2 } });
			vi.mocked(routing.getMapState).mockResolvedValue({ mapId: undefined, isIdle: true });
			vi.mocked(routing.getRoomMap).mockResolvedValue([]);
			// Act
			const result = await startService();
			// Assert
			expect(routing.switchMap).not.toHaveBeenCalled();
			expect(result.supportedAreas.some((area) => area.mapId === 2)).toBe(true);
			expect(savedAfterStart()).not.toHaveProperty('0');
		});

		it('should not switch when getMapState is undefined', async () => {
			// Arrange
			vi.mocked(routing.getMapInfo).mockResolvedValue(
				createMapInfo([
					{ id: 0, addTime: 100 },
					{ id: 2, addTime: 100 },
				]),
			);
			seedStore({ '2': { addTime: 100, rooms: ROOMS_MAP_2 } });
			vi.mocked(routing.getRoomMap).mockResolvedValue([]);
			// Act
			const result = await startService();
			// Assert
			expect(routing.switchMap).not.toHaveBeenCalled();
			expect(result.supportedAreas.some((area) => area.mapId === 2)).toBe(true);
			expect(savedAfterStart()).not.toHaveProperty('0');
		});

		it('should not switch when getMapState throws', async () => {
			// Arrange
			vi.mocked(routing.getMapInfo).mockResolvedValue(
				createMapInfo([
					{ id: 0, addTime: 100 },
					{ id: 2, addTime: 100 },
				]),
			);
			seedStore({ '2': { addTime: 100, rooms: ROOMS_MAP_2 } });
			vi.mocked(routing.getMapState).mockRejectedValue(new Error('offline'));
			vi.mocked(routing.getRoomMap).mockResolvedValue([]);
			// Act
			const result = await startService();
			// Assert
			expect(routing.switchMap).not.toHaveBeenCalled();
			expect(result.supportedAreas.some((area) => area.mapId === 2)).toBe(true);
			expect(savedAfterStart()).not.toHaveProperty('0');
		});

		it('should not switch when getMapState has no mapId', async () => {
			// Arrange
			vi.mocked(routing.getMapInfo).mockResolvedValue(
				createMapInfo([
					{ id: 0, addTime: 100 },
					{ id: 2, addTime: 100 },
				]),
			);
			seedStore({ '2': { addTime: 100, rooms: ROOMS_MAP_2 } });
			vi.mocked(routing.getMapState).mockResolvedValue({ mapId: undefined, isIdle: true });
			vi.mocked(routing.getRoomMap).mockResolvedValue([]);
			// Act
			const result = await startService();
			// Assert
			expect(routing.switchMap).not.toHaveBeenCalled();
			expect(result.supportedAreas.some((area) => area.mapId === 2)).toBe(true);
			expect(savedAfterStart()).not.toHaveProperty('0');
		});

		it('should read a map only after map_status shows the target map', async () => {
			// Arrange
			vi.mocked(routing.getMapInfo).mockResolvedValue(
				createMapInfo([
					{ id: 0, addTime: 100 },
					{ id: 2, addTime: 100 },
				]),
			);
			vi.mocked(routing.getMapState)
				.mockResolvedValueOnce({ mapId: 0, isIdle: true })
				.mockResolvedValueOnce({ mapId: 0, isIdle: true })
				.mockResolvedValueOnce({ mapId: 0, isIdle: true })
				.mockResolvedValueOnce({ mapId: 2, isIdle: true })
				.mockResolvedValueOnce({ mapId: 2, isIdle: true })
				.mockResolvedValue({ mapId: 0, isIdle: true });
			vi.mocked(routing.getRoomMap).mockImplementation(async (_duid, mapId) =>
				mapId === 0 ? ROOMS_MAP_0 : ROOMS_MAP_2,
			);
			// Act
			await startService();
			// Assert
			const pollOrder = vi.mocked(routing.getMapState).mock.invocationCallOrder[3] ?? 0;
			const roomReadOrder = vi.mocked(routing.getRoomMap).mock.invocationCallOrder[1] ?? 0;
			expect(roomReadOrder).toBeGreaterThan(pollOrder);
		});

		it('should not read or save a map that never loads but still send the switch back', async () => {
			// Arrange
			vi.mocked(routing.getMapInfo).mockResolvedValue(
				createMapInfo([
					{ id: 0, addTime: 100 },
					{ id: 2, addTime: 100 },
				]),
			);
			let active = 0;
			vi.mocked(routing.switchMap).mockImplementation(async (_duid, mapId) => {
				if (mapId === 0) active = 0;
			});
			vi.mocked(routing.getMapState).mockImplementation(async () => ({ mapId: active, isIdle: true }));
			vi.mocked(routing.getRoomMap).mockImplementation(async (_duid, mapId) => (mapId === 0 ? ROOMS_MAP_0 : []));
			// Act
			await startService();
			// Assert
			expect(routing.getRoomMap).toHaveBeenCalledTimes(1);
			expect(routing.switchMap).toHaveBeenLastCalledWith(DUID, 0);
			expect(savedAfterStart()).not.toHaveProperty('2');
		});

		it('should warn when the switch back to the current map is not confirmed', async () => {
			// Arrange
			vi.mocked(routing.getMapInfo).mockResolvedValue(
				createMapInfo([
					{ id: 0, addTime: 100 },
					{ id: 2, addTime: 100 },
				]),
			);
			let active = 0;
			vi.mocked(routing.switchMap).mockImplementation(async (_duid, mapId) => {
				if (mapId === 2) active = 2;
			});
			vi.mocked(routing.getMapState).mockImplementation(async () => ({ mapId: active, isIdle: true }));
			vi.mocked(routing.getRoomMap).mockImplementation(async (_duid, mapId) =>
				mapId === 0 ? ROOMS_MAP_0 : ROOMS_MAP_2,
			);
			// Act
			await startService();
			// Assert
			expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('Could not switch back to map 0'));
		});

		it('should not save an empty room answer', async () => {
			// Arrange
			vi.mocked(routing.getMapInfo).mockResolvedValue(
				createMapInfo([
					{ id: 0, addTime: 100 },
					{ id: 2, addTime: 100 },
				]),
			);
			simulateRobot(0, { 0: ROOMS_MAP_0, 2: [] });
			// Act
			await startService();
			// Assert
			expect(savedAfterStart()).not.toHaveProperty('2');
		});

		it('should warn and complete startup when switchMap rejects', async () => {
			// Arrange
			vi.mocked(routing.getMapInfo).mockResolvedValue(
				createMapInfo([
					{ id: 0, addTime: 100 },
					{ id: 2, addTime: 100 },
				]),
			);
			simulateRobot(0, { 0: ROOMS_MAP_0 });
			vi.mocked(routing.switchMap).mockRejectedValue(new Error('refused'));
			// Act
			const result = await startService();
			// Assert
			expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('switchMap to 2 failed'));
			expect(result.supportedAreas.some((area) => area.mapId === 0)).toBe(true);
		});

		it('should drop a saved map that is no longer in the map list', async () => {
			// Arrange
			vi.mocked(routing.getMapInfo).mockResolvedValue(
				createMapInfo([
					{ id: 0, addTime: 100 },
					{ id: 2, addTime: 100 },
				]),
			);
			seedStore({ '7': { addTime: 1, rooms: ROOMS_OLD } });
			simulateRobot(0, { 0: ROOMS_MAP_0, 2: ROOMS_MAP_2 });
			// Act
			await startService();
			// Assert
			expect(savedAfterStart()).not.toHaveProperty('7');
			expect(savedAfterStart()).toHaveProperty('2');
		});

		it('should reuse the saved list and send no switch on a second start with a shared store', async () => {
			// Arrange
			vi.mocked(routing.getMapInfo).mockResolvedValue(
				createMapInfo([
					{ id: 0, addTime: 100 },
					{ id: 2, addTime: 100 },
				]),
			);
			simulateRobot(0, { 0: ROOMS_MAP_0, 2: ROOMS_MAP_2 });
			const first = await startService();
			vi.mocked(routing.switchMap).mockClear();
			simulateRobot(0, { 0: ROOMS_MAP_0, 2: ROOMS_MAP_2 });
			const secondService = new AreaManagementService(logger, routing, false, true, store);
			// Act
			const second = await startService(secondService);
			// Assert
			expect(routing.switchMap).not.toHaveBeenCalled();
			expect(second.supportedAreas.map((area) => [area.areaId, area.mapId])).toEqual(
				first.supportedAreas.map((area) => [area.areaId, area.mapId]),
			);
			expect(second.supportedAreas.map((area) => area.areaInfo?.locationInfo?.locationName)).toEqual(
				first.supportedAreas.map((area) => area.areaInfo?.locationInfo?.locationName),
			);
		});

		it('should show a new cloud room name for a non-current map at the second start', async () => {
			// Arrange
			vi.mocked(routing.getMapInfo).mockResolvedValue(
				createMapInfo([
					{ id: 0, addTime: 100 },
					{ id: 2, addTime: 100 },
				]),
			);
			seedStore({ '2': { addTime: 100, rooms: ROOMS_MAP_2 } });
			simulateRobot(0, { 0: ROOMS_MAP_0 });
			service.setDeviceRooms(DUID, CLOUD_ROOMS);
			// Act
			const result = await startService();
			// Assert
			const names = result.supportedAreas
				.filter((area) => area.mapId === 2)
				.map((area) => area.areaInfo?.locationInfo?.locationName);
			expect(names).toContain('Kitchen cloud');
		});

		it('should not switch for a single map', async () => {
			// Arrange
			vi.mocked(routing.getMapInfo).mockResolvedValue(createMapInfo([{ id: 0, addTime: 100 }]));
			simulateRobot(0, { 0: ROOMS_MAP_0 });
			// Act
			await startService();
			// Assert
			expect(routing.switchMap).not.toHaveBeenCalled();
			expect(routing.getMapState).not.toHaveBeenCalled();
		});

		it('should not switch or read the map state when multiple maps are off', async () => {
			// Arrange
			vi.mocked(routing.getMapInfo).mockResolvedValue(
				createMapInfo([
					{ id: 0, addTime: 100 },
					{ id: 2, addTime: 100 },
				]),
			);
			simulateRobot(0, { 0: ROOMS_MAP_0 });
			const singleService = new AreaManagementService(logger, routing, false, false, store);
			// Act
			await startService(singleService);
			// Assert
			expect(routing.switchMap).not.toHaveBeenCalled();
			expect(routing.getMapState).not.toHaveBeenCalled();
		});
	});

	describe('map switch confirmation', () => {
		/** Robot that gets stuck on a limbo map (9) after a switch to map 2, so neither map 2 nor map 0 is confirmed. */
		function simulateStuckRobot(onSwitch: (mapId: number) => void = () => undefined): void {
			vi.mocked(routing.getMapInfo).mockResolvedValue(
				createMapInfo([
					{ id: 0, addTime: 100 },
					{ id: 2, addTime: 100 },
					{ id: 4, addTime: 100 },
				]),
			);
			let active = 0;
			vi.mocked(routing.switchMap).mockImplementation(async (_duid, mapId) => {
				onSwitch(mapId);
				if (mapId === 2) active = 9;
			});
			vi.mocked(routing.getMapState).mockImplementation(async () => ({ mapId: active, isIdle: true }));
			vi.mocked(routing.getRoomMap).mockResolvedValue(ROOMS_MAP_0);
		}

		it('should stop the loop when a map switch is not confirmed', async () => {
			// Arrange
			simulateStuckRobot();
			// Act
			await startService();
			// Assert
			const switchedTo = vi.mocked(routing.switchMap).mock.calls.map((call) => call[1]);
			expect(switchedTo).toEqual([2, 0]);
			expect(switchedTo).not.toContain(4);
		});

		it('should send the switch back only after the settle delay when the map switch was not confirmed', async () => {
			// Arrange
			const switchTimes: { mapId: number; time: number }[] = [];
			simulateStuckRobot((mapId) => switchTimes.push({ mapId, time: Date.now() }));
			// Act
			await startService();
			// Assert
			const [toUnconfirmed, switchBack] = switchTimes;
			expect(toUnconfirmed?.mapId).toBe(2);
			expect(switchBack?.mapId).toBe(0);
			expect((switchBack?.time ?? 0) - (toUnconfirmed?.time ?? 0)).toBe(
				MAP_SWITCH_CONFIRM_ATTEMPTS * MAP_SWITCH_CONFIRM_INTERVAL_MS + MAP_SWITCH_SETTLE_DELAY_MS,
			);
		});

		it('should warn that the robot may be on another floor when the switch back is still unconfirmed', async () => {
			// Arrange
			simulateStuckRobot();
			// Act
			await startService();
			// Assert
			expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('Could not confirm switch back to map 0'));
		});
	});

	describe('failed and missing reads', () => {
		it('should read the active map when the map info lookup yields nothing', async () => {
			// Arrange
			service['fetchAndApplyMapInfo'] = vi.fn().mockResolvedValue(undefined);
			simulateRobot(0, {});
			// Act
			await startService();
			// Assert
			expect(routing.getRoomMap).toHaveBeenCalledWith(DUID, -1);
			expect(routing.switchMap).not.toHaveBeenCalled();
		});

		it('should read the active map without saving it when the current map is unknown and nothing has areas', async () => {
			// Arrange
			vi.mocked(routing.getMapInfo).mockResolvedValue(
				createMapInfo([
					{ id: 0, addTime: 100 },
					{ id: 2, addTime: 100 },
				]),
			);
			simulateRobot(5, {});
			// Act
			await startService();
			// Assert
			expect(routing.getRoomMap).toHaveBeenCalledWith(DUID, -1);
			expect(savedAfterStart()).toEqual({});
		});

		it('should log an error and report no rooms when reading a map rejects', async () => {
			// Arrange
			vi.mocked(routing.getRoomMap).mockRejectedValue(new Error('read failed'));
			const next: SavedMapRoomsById = {};
			// Act
			const result = await service['readMapRooms'](DUID, createMapInfo([{ id: 0, addTime: 100 }]).maps[0], next);
			// Assert
			expect(result).toBe(false);
			expect(next).toEqual({});
			expect(logger.error).toHaveBeenCalledWith(expect.stringContaining('reading rooms of map 0 failed'));
		});

		it('should report no rooms when service routing is missing', async () => {
			// Arrange
			const unrouted = new AreaManagementService(logger, undefined, false, true, store);
			// Act
			const result = await unrouted['readMapRooms'](DUID, createMapInfo([{ id: 0, addTime: 100 }]).maps[0], {});
			// Assert
			expect(result).toBe(false);
		});
	});

	describe('current floor read', () => {
		beforeEach(() => {
			vi.mocked(routing.getMapInfo).mockResolvedValue(twoMaps());
		});

		function readsOf(mapId: number): number {
			return vi.mocked(routing.getRoomMap).mock.calls.filter((call) => call[1] === mapId).length;
		}

		it('should read the current floor again and save it when the first answer is empty', async () => {
			// Arrange
			simulateRobot(0, { 0: ROOMS_MAP_0, 2: ROOMS_MAP_2 });
			vi.mocked(routing.getRoomMap).mockResolvedValueOnce([]);
			// Act
			const result = await startService();
			// Assert
			expect(result.supportedAreas.some((area) => area.mapId === 0)).toBe(true);
			expect(savedAfterStart()).toMatchObject({ '0': { addTime: 100, rooms: ROOMS_MAP_0 } });
		});

		it('should read the current floor twice, check it once after the switch back and save the other floor when all answers are empty', async () => {
			// Arrange
			simulateRobot(0, { 0: [], 2: ROOMS_MAP_2 });
			// Act
			await startService();
			// Assert
			expect(readsOf(0)).toBe(3);
			expect(readsOf(2)).toBe(1);
			expect(savedAfterStart()).toEqual({ '2': { addTime: 100, rooms: ROOMS_MAP_2 } });
		});

		it('should not read the current floor again when saved rooms exist', async () => {
			// Arrange
			seedStore({ '0': { addTime: 100, rooms: ROOMS_MAP_0 }, '2': { addTime: 100, rooms: ROOMS_MAP_2 } });
			simulateRobot(0, { 0: [] });
			// Act
			await startService();
			// Assert
			expect(readsOf(0)).toBe(1);
		});
	});

	describe('starting floor list unknown', () => {
		type Answer = RawRoomMappingData | Error;

		const NOT_CHECKED = 'could not be checked';

		/** Answers each room read of a map in order; the last answer repeats. */
		function answerRooms(answers: Partial<Record<number, Answer[]>>): void {
			const counts = new Map<number, number>();
			vi.mocked(routing.getRoomMap).mockImplementation(async (_duid, mapId) => {
				const list = answers[mapId] ?? [];
				const count = counts.get(mapId) ?? 0;
				counts.set(mapId, count + 1);
				const answer = list[Math.min(count, list.length - 1)] ?? [];
				if (answer instanceof Error) throw answer;
				return answer;
			});
		}

		function readsOf(mapId: number): number {
			return vi.mocked(routing.getRoomMap).mock.calls.filter((call) => call[1] === mapId).length;
		}

		function areasOf(areas: { mapId: number | null }[], mapId: number): unknown[] {
			return areas.filter((area) => area.mapId === mapId);
		}

		function threeMaps(): MapInfo {
			return createMapInfo([
				{ id: 0, addTime: 100 },
				{ id: 2, addTime: 100 },
				{ id: 3, addTime: 100 },
			]);
		}

		beforeEach(() => {
			vi.mocked(routing.getMapInfo).mockResolvedValue(twoMaps());
			simulateRobot(0, {});
		});

		it('should save both floors when the check read differs from the target list', async () => {
			// Arrange
			answerRooms({ 0: [[], [], ROOMS_MAP_0], 2: [ROOMS_MAP_2] });
			// Act
			const result = await startService();
			// Assert
			expect(savedAfterStart()).toEqual({
				'0': { addTime: 100, rooms: ROOMS_MAP_0 },
				'2': { addTime: 100, rooms: ROOMS_MAP_2 },
			});
			expect(areasOf(result.supportedAreas, 0)).toHaveLength(ROOMS_MAP_0.length);
			expect(areasOf(result.supportedAreas, 2)).toHaveLength(ROOMS_MAP_2.length);
		});

		it('should save the target floor when the check read is empty', async () => {
			// Arrange
			answerRooms({ 0: [[]], 2: [ROOMS_MAP_2] });
			// Act
			const result = await startService();
			// Assert
			expect(savedAfterStart()).toEqual({ '2': { addTime: 100, rooms: ROOMS_MAP_2 } });
			expect(areasOf(result.supportedAreas, 2)).toHaveLength(ROOMS_MAP_2.length);
		});

		it('should show but save neither floor when the check read matches the target list twice', async () => {
			// Arrange
			answerRooms({ 0: [[], [], ROOMS_MAP_2], 2: [ROOMS_MAP_2] });
			// Act
			const result = await startService();
			// Assert
			expect(readsOf(0)).toBe(4);
			expect(savedAfterStart()).toEqual({});
			expect(areasOf(result.supportedAreas, 2)).toHaveLength(ROOMS_MAP_2.length);
			expect(logger.info).toHaveBeenCalledWith(expect.stringContaining(NOT_CHECKED));
		});

		it('should read the starting floor again after the settle delay when the first check read is stale', async () => {
			// Arrange
			const readTimes: number[] = [];
			const startingFloor: RawRoomMappingData[] = [[], [], ROOMS_MAP_2, ROOMS_MAP_0];
			vi.mocked(routing.getRoomMap).mockImplementation(async (_duid, mapId) => {
				if (mapId !== 0) return ROOMS_MAP_2;
				readTimes.push(Date.now());
				return startingFloor[readTimes.length - 1] ?? [];
			});
			// Act
			await startService();
			// Assert
			expect((readTimes[3] ?? 0) - (readTimes[2] ?? 0)).toBe(MAP_SWITCH_SETTLE_DELAY_MS);
			expect(savedAfterStart()).toEqual({
				'0': { addTime: 100, rooms: ROOMS_MAP_0 },
				'2': { addTime: 100, rooms: ROOMS_MAP_2 },
			});
		});

		it('should save neither floor when the check read matches the target list and the re-read is empty', async () => {
			// Arrange
			answerRooms({ 0: [[], [], ROOMS_MAP_2, []], 2: [ROOMS_MAP_2] });
			// Act
			const result = await startService();
			// Assert
			expect(readsOf(0)).toBe(4);
			expect(savedAfterStart()).toEqual({});
			expect(areasOf(result.supportedAreas, 2)).toHaveLength(ROOMS_MAP_2.length);
			expect(logger.info).toHaveBeenCalledWith(expect.stringContaining(NOT_CHECKED));
		});

		it('should not save the starting floor when its check read keeps matching the last target list', async () => {
			// Arrange
			vi.mocked(routing.getMapInfo).mockResolvedValue(threeMaps());
			answerRooms({ 0: [[], [], ROOMS_OLD], 2: [ROOMS_MAP_2], 3: [ROOMS_OLD] });
			// Act
			await startService();
			// Assert
			expect(readsOf(0)).toBe(4);
			expect(savedAfterStart()).toEqual({ '3': { addTime: 100, rooms: ROOMS_OLD } });
		});

		it.each([
			{ label: 'is empty', answer: [] },
			{ label: 'rejects', answer: new Error('read failed') },
		])('should make no check read and save neither floor when the last target read $label', async ({ answer }) => {
			// Arrange
			vi.mocked(routing.getMapInfo).mockResolvedValue(threeMaps());
			answerRooms({ 0: [[], [], ROOMS_MAP_0], 2: [ROOMS_MAP_2], 3: [answer] });
			// Act
			const result = await startService();
			// Assert
			expect(readsOf(0)).toBe(2);
			expect(savedAfterStart()).toEqual({});
			expect(areasOf(result.supportedAreas, 2)).toHaveLength(ROOMS_MAP_2.length);
			expect(routing.switchMap).toHaveBeenLastCalledWith(DUID, 0);
		});

		it('should not save the first target or the starting floor when both keep answering the same list', async () => {
			// Arrange
			vi.mocked(routing.getMapInfo).mockResolvedValue(threeMaps());
			answerRooms({ 0: [[], [], ROOMS_MAP_0], 2: [ROOMS_MAP_0], 3: [ROOMS_OLD] });
			// Act
			await startService();
			// Assert
			expect(savedAfterStart()).toEqual({
				'3': { addTime: 100, rooms: ROOMS_OLD },
			});
		});

		it.each([
			{ label: 'is empty', answer: [] },
			{ label: 'rejects', answer: new Error('read failed') },
		])('should check the next target list when the first target read $label', async ({ answer }) => {
			// Arrange
			vi.mocked(routing.getMapInfo).mockResolvedValue(threeMaps());
			answerRooms({ 0: [[], [], ROOMS_MAP_0], 2: [answer], 3: [ROOMS_OLD] });
			// Act
			await startService();
			// Assert
			expect(savedAfterStart()).toEqual({
				'0': { addTime: 100, rooms: ROOMS_MAP_0 },
				'3': { addTime: 100, rooms: ROOMS_OLD },
			});
		});

		it('should log an error and save nothing when the check read rejects', async () => {
			// Arrange
			answerRooms({ 0: [[], [], new Error('read failed')], 2: [ROOMS_MAP_2] });
			// Act
			const result = await startService();
			// Assert
			expect(logger.error).toHaveBeenCalledWith(expect.stringContaining('reading rooms of map 0 failed'));
			expect(savedAfterStart()).toEqual({});
			expect(areasOf(result.supportedAreas, 2)).toHaveLength(ROOMS_MAP_2.length);
		});

		it('should keep the older saved entry when the check read fails', async () => {
			// Arrange
			seedStore({ '2': { addTime: 50, rooms: ROOMS_OLD } });
			answerRooms({ 0: [[], [], new Error('read failed')], 2: [ROOMS_MAP_2] });
			// Act
			const result = await startService();
			// Assert
			expect(savedAfterStart()).toEqual({ '2': { addTime: 50, rooms: ROOMS_OLD } });
			expect(areasOf(result.supportedAreas, 2)).toHaveLength(ROOMS_OLD.length);
			expect(logger.info).not.toHaveBeenCalledWith(expect.stringContaining(NOT_CHECKED));
		});

		it('should make no check read and not save the target when the switch back is not confirmed', async () => {
			// Arrange
			let active = 0;
			vi.mocked(routing.switchMap).mockImplementation(async (_duid, mapId) => {
				if (mapId === 2) active = 2;
			});
			vi.mocked(routing.getMapState).mockImplementation(async () => ({ mapId: active, isIdle: true }));
			answerRooms({ 0: [[]], 2: [ROOMS_MAP_2] });
			// Act
			await startService();
			// Assert
			expect(readsOf(0)).toBe(2);
			expect(savedAfterStart()).toEqual({});
			expect(logger.info).toHaveBeenCalledWith(expect.stringContaining(NOT_CHECKED));
		});

		it('should not save the target when a later map never loads although the switch back is confirmed', async () => {
			// Arrange
			vi.mocked(routing.getMapInfo).mockResolvedValue(threeMaps());
			let active = 0;
			vi.mocked(routing.switchMap).mockImplementation(async (_duid, mapId) => {
				if (mapId !== 3) active = mapId;
			});
			vi.mocked(routing.getMapState).mockImplementation(async () => ({ mapId: active, isIdle: true }));
			answerRooms({ 0: [[], [], ROOMS_MAP_0], 2: [ROOMS_MAP_2] });
			// Act
			await startService();
			// Assert
			expect(readsOf(0)).toBe(2);
			expect(savedAfterStart()).toEqual({});
			expect(logger.info).toHaveBeenCalledWith(expect.stringContaining(NOT_CHECKED));
		});

		it('should read no rooms without checking when service routing is missing', async () => {
			// Arrange
			const unrouted = new AreaManagementService(logger, undefined, false, true, store);
			const [currentMap, targetMap] = twoMaps().maps;
			const next: SavedMapRoomsById = {};
			// Act
			const rooms = await unrouted['readUncheckedRooms'](DUID, 2);
			await unrouted['applyUnverifiedRooms'](
				DUID,
				{ map: targetMap, rooms: ROOMS_MAP_2 },
				currentMap,
				ROOMS_MAP_2,
				next,
				true,
			);
			// Assert
			expect(rooms).toBeUndefined();
			expect(next).toEqual({});
		});
	});

	describe('rooms still describing the previous floor', () => {
		beforeEach(() => {
			vi.mocked(routing.getMapInfo).mockResolvedValue(twoMaps());
			simulateRobot(0, { 0: ROOMS_MAP_0, 2: ROOMS_MAP_0 });
		});

		it('should save the second answer when only the first one matches the previous floor', async () => {
			// Arrange
			vi.mocked(routing.getRoomMap)
				.mockResolvedValueOnce(ROOMS_MAP_0)
				.mockResolvedValueOnce(ROOMS_MAP_0)
				.mockResolvedValueOnce(ROOMS_MAP_2);
			// Act
			const result = await startService();
			// Assert
			expect(savedAfterStart()).toMatchObject({ '2': { addTime: 100, rooms: ROOMS_MAP_2 } });
			expect(result.supportedAreas.filter((area) => area.mapId === 2)).toHaveLength(ROOMS_MAP_2.length);
		});

		it('should show but not save rooms that still match the previous floor when nothing is saved', async () => {
			// Act
			const result = await startService();
			// Assert
			expect(result.supportedAreas.some((area) => area.mapId === 2)).toBe(true);
			expect(savedAfterStart()).not.toHaveProperty('2');
			expect(logger.info).toHaveBeenCalledWith(expect.stringContaining('same rooms as the previous floor'));
		});

		it('should keep comparing with the last accepted list when a repeated list is rejected', async () => {
			// Arrange
			vi.mocked(routing.getMapInfo).mockResolvedValue(
				createMapInfo([
					{ id: 0, addTime: 100 },
					{ id: 2, addTime: 100 },
					{ id: 3, addTime: 100 },
				]),
			);
			seedStore({ '2': { addTime: 50, rooms: ROOMS_OLD } });
			simulateRobot(0, { 0: ROOMS_MAP_0, 2: ROOMS_MAP_0, 3: ROOMS_MAP_0 });
			// Act
			await startService();
			// Assert
			expect(savedAfterStart()).toMatchObject({ '2': { addTime: 50, rooms: ROOMS_OLD } });
			expect(savedAfterStart()).not.toHaveProperty('3');
		});

		it('should keep the saved entry when both answers match the previous floor', async () => {
			// Arrange
			seedStore({ '2': { addTime: 50, rooms: ROOMS_OLD } });
			// Act
			const result = await startService();
			// Assert
			expect(savedAfterStart()).toMatchObject({ '2': { addTime: 50, rooms: ROOMS_OLD } });
			expect(result.supportedAreas.filter((area) => area.mapId === 2)).toHaveLength(ROOMS_OLD.length);
		});
	});

	describe('interrupted floor switch', () => {
		const MARKER_KEY = `mapRestore-${DUID}`;

		function seedMarker(ageMs = 0): void {
			items.set(MARKER_KEY, { restoreMapId: 0, targetMapIds: [2], savedAt: Date.now() - ageMs });
		}

		function seedBothFloors(): void {
			seedStore({ '0': { addTime: 100, rooms: ROOMS_MAP_0 }, '2': { addTime: 100, rooms: ROOMS_MAP_2 } });
		}

		beforeEach(() => {
			vi.mocked(routing.getMapInfo).mockResolvedValue(twoMaps());
		});

		it('should keep a marker while switching and remove it after the switch back is confirmed', async () => {
			// Arrange
			simulateRobot(0, { 0: ROOMS_MAP_0, 2: ROOMS_MAP_2 });
			const markers: unknown[] = [];
			let active = 0;
			vi.mocked(routing.switchMap).mockImplementation(async (_duid, mapId) => {
				markers.push(items.get(MARKER_KEY));
				active = mapId;
			});
			vi.mocked(routing.getMapState).mockImplementation(async () => ({ mapId: active, isIdle: true }));
			// Act
			await startService();
			// Assert
			expect(markers[0]).toMatchObject({ restoreMapId: 0, targetMapIds: [2] });
			expect(items.has(MARKER_KEY)).toBe(false);
		});

		it('should keep the marker when the switch back is not confirmed', async () => {
			// Arrange
			simulateRobot(0, { 0: ROOMS_MAP_0, 2: ROOMS_MAP_2 });
			let active = 0;
			vi.mocked(routing.switchMap).mockImplementation(async (_duid, mapId) => {
				if (mapId === 2) active = 2;
			});
			vi.mocked(routing.getMapState).mockImplementation(async () => ({ mapId: active, isIdle: true }));
			// Act
			await startService();
			// Assert
			expect(items.get(MARKER_KEY)).toMatchObject({ restoreMapId: 0, targetMapIds: [2] });
		});

		it.each([0, MAP_RESTORE_MARKER_MAX_AGE_MS])(
			'should switch back first and clear a marker aged %i ms when the robot is idle on the target floor',
			async (age) => {
				// Arrange
				seedMarker(age);
				seedBothFloors();
				simulateRobot(2, { 0: ROOMS_MAP_0, 2: ROOMS_MAP_2 });
				// Act
				await startService();
				// Assert
				expect(vi.mocked(routing.switchMap).mock.calls).toEqual([[DUID, 0]]);
				expect(vi.mocked(routing.switchMap).mock.invocationCallOrder[0]).toBeLessThan(
					vi.mocked(routing.getMapInfo).mock.invocationCallOrder[0] ?? 0,
				);
				expect(logger.info).toHaveBeenCalledWith(expect.stringContaining('Switched back to map 0'));
				expect(items.has(MARKER_KEY)).toBe(false);
			},
		);

		it.each([
			{ label: 'the robot is on another floor', activeMap: 0, age: 0 },
			{ label: 'the marker is too old', activeMap: 2, age: MAP_RESTORE_MARKER_MAX_AGE_MS + 1 },
		])('should clear the marker without switching when $label', async ({ activeMap, age }) => {
			// Arrange
			seedMarker(age);
			seedBothFloors();
			simulateRobot(activeMap, { 0: ROOMS_MAP_0, 2: ROOMS_MAP_2 });
			// Act
			await startService();
			// Assert
			expect(routing.switchMap).not.toHaveBeenCalled();
			expect(items.has(MARKER_KEY)).toBe(false);
		});

		it.each([
			{ label: 'the robot is busy', firstState: { mapId: 2, isIdle: false } },
			{ label: 'the robot state is unknown', firstState: undefined },
		])('should keep the marker and not switch floors in this run when $label', async ({ firstState }) => {
			// Arrange
			seedMarker();
			simulateRobot(2, { 0: ROOMS_MAP_0, 2: ROOMS_MAP_2 });
			vi.mocked(routing.getMapState).mockResolvedValueOnce(firstState);
			// Act
			await startService();
			// Assert
			expect(routing.switchMap).not.toHaveBeenCalled();
			expect(items.has(MARKER_KEY)).toBe(true);
		});

		it('should keep the marker and switch no further when the restoring switch is not confirmed', async () => {
			// Arrange
			seedMarker();
			simulateRobot(2, { 0: ROOMS_MAP_0, 2: ROOMS_MAP_2 });
			vi.mocked(routing.switchMap).mockResolvedValue(undefined);
			// Act
			await startService();
			// Assert
			expect(vi.mocked(routing.switchMap).mock.calls).toEqual([[DUID, 0]]);
			expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('Could not switch back to map 0 yet'));
			expect(items.has(MARKER_KEY)).toBe(true);
		});

		it('should restore the floor at the next start when a run stopped on an earlier target floor', async () => {
			// Arrange
			vi.mocked(routing.getMapInfo).mockResolvedValue(
				createMapInfo([
					{ id: 0, addTime: 100 },
					{ id: 2, addTime: 100 },
					{ id: 3, addTime: 100 },
				]),
			);
			simulateRobot(0, { 0: ROOMS_MAP_0, 2: ROOMS_MAP_2, 3: ROOMS_OLD });
			let active = 0;
			vi.mocked(routing.switchMap).mockImplementation(async (_duid, mapId) => {
				if (mapId === 2) active = 2;
			});
			vi.mocked(routing.getMapState).mockImplementation(async () => ({ mapId: active, isIdle: true }));
			await startService();
			const leftMarker = items.get(MARKER_KEY);
			vi.mocked(routing.switchMap).mockClear();
			vi.mocked(routing.switchMap).mockImplementation(async (_duid, mapId) => {
				active = mapId;
			});
			// Act
			await startService(new AreaManagementService(logger, routing, false, true, store));
			// Assert
			expect(leftMarker).toMatchObject({ restoreMapId: 0, targetMapIds: [2, 3] });
			expect(vi.mocked(routing.switchMap).mock.calls[0]).toEqual([DUID, 0]);
			expect(active).toBe(0);
			expect(items.has(MARKER_KEY)).toBe(false);
		});

		it('should still switch floors and back when there is no room store', async () => {
			// Arrange
			simulateRobot(0, { 0: ROOMS_MAP_0, 2: ROOMS_MAP_2 });
			const storeless = new AreaManagementService(logger, routing, false, true);
			// Act
			await startService(storeless);
			// Assert
			expect(vi.mocked(routing.switchMap).mock.calls.map((call) => call[1])).toEqual([2, 0]);
		});
	});
});
