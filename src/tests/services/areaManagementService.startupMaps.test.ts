import type { AnsiLogger } from 'matterbridge/logger';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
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
});
