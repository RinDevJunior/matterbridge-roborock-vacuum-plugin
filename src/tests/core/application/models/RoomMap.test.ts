import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { MapReference } from '../../../../core/application/models/RoomMap.js';
import { RoomMap } from '../../../../core/application/models/RoomMap.js';
import type { RoomMapping } from '../../../../core/application/models/RoomMapping.js';

function createRoomMapping(id: number, iot_map_id: number, overrides: Partial<RoomMapping> = {}): RoomMapping {
	return {
		id,
		iot_name_id: `room${id}`,
		tag: 0,
		iot_map_id,
		iot_name: `Room ${id}`,
		...overrides,
	};
}

describe('RoomMap', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	afterEach(() => {
		vi.clearAllMocks();
	});

	describe('hasRooms', () => {
		it('should return true when rooms exist', () => {
			const roomMap = new RoomMap([createRoomMapping(1, 0)]);
			expect(roomMap.hasRooms).toBe(true);
		});

		it('should return false when no rooms exist', () => {
			const roomMap = new RoomMap([]);
			expect(roomMap.hasRooms).toBe(false);
		});
	});

	describe('rooms', () => {
		it('should return all room mappings', () => {
			const mappings = [createRoomMapping(1, 0), createRoomMapping(2, 0)];
			const roomMap = new RoomMap(mappings);
			expect(roomMap.rooms).toEqual(mappings);
		});
	});

	describe('getRooms', () => {
		const mapRefs: MapReference[] = [{ id: 10, name: 'First Floor' }];

		it('should filter rooms by map id when enableMultipleMap is false', () => {
			const roomMap = new RoomMap([createRoomMapping(1, 10), createRoomMapping(2, 20), createRoomMapping(3, 10)]);
			const result = roomMap.getRooms(mapRefs, false);
			expect(result).toHaveLength(2);
			expect(result.map((r) => r.id)).toEqual([1, 3]);
		});

		it('should return all rooms when enableMultipleMap is true', () => {
			const roomMap = new RoomMap([createRoomMapping(1, 10), createRoomMapping(2, 20), createRoomMapping(3, 10)]);
			const result = roomMap.getRooms(mapRefs, true);
			expect(result).toHaveLength(3);
		});

		it('should include rooms with undefined iot_map_id when filtering', () => {
			const roomWithUndefinedMap = createRoomMapping(4, 0, { iot_map_id: undefined as unknown as number });
			const roomMap = new RoomMap([createRoomMapping(1, 10), roomWithUndefinedMap]);
			const result = roomMap.getRooms(mapRefs, false);
			expect(result.map((r) => r.id)).toContain(4);
		});

		it('should default to mapId 0 when map_info is empty', () => {
			const roomMap = new RoomMap([createRoomMapping(1, 0), createRoomMapping(2, 10)]);
			const result = roomMap.getRooms([], false);
			expect(result).toHaveLength(1);
			expect(result[0].id).toBe(1);
		});

		it('should default enableMultipleMap to false', () => {
			const roomMap = new RoomMap([createRoomMapping(1, 10), createRoomMapping(2, 20)]);
			const result = roomMap.getRooms(mapRefs);
			expect(result).toHaveLength(1);
			expect(result[0].id).toBe(1);
		});
	});

	describe('empty', () => {
		it('should return a RoomMap with no rooms', () => {
			const roomMap = RoomMap.empty();
			expect(roomMap.hasRooms).toBe(false);
			expect(roomMap.rooms).toHaveLength(0);
		});
	});
});
