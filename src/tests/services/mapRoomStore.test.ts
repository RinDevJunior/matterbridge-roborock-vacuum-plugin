import type { AnsiLogger } from 'matterbridge/logger';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { RawRoomMappingData } from '../../roborockCommunication/models/index.js';
import { MapRoomStore, type SavedMapRoomsById } from '../../services/mapRoomStore.js';
import { asPartial, createMockLocalStorage, createMockLogger } from '../helpers/testUtils.js';

const DUID = 'duid-1';
const ROOMS: RawRoomMappingData = [
	[1, '11100845', 14],
	[2, '11100849'],
];
const SAVED: SavedMapRoomsById = { '0': { addTime: 42, rooms: ROOMS } };

describe('MapRoomStore', () => {
	let logger: AnsiLogger;
	let items: Map<string, unknown>;
	let persist: ReturnType<typeof createMockLocalStorage>;
	let store: MapRoomStore;

	beforeEach(() => {
		vi.clearAllMocks();
		logger = createMockLogger();
		items = new Map<string, unknown>();
		persist = createMockLocalStorage({
			getItem: vi.fn((key: string) => items.get(key) ?? null),
			setItem: vi.fn((key: string, value: unknown) => {
				items.set(key, value);
				return {};
			}),
		});
		store = new MapRoomStore(persist, logger);
	});

	describe('save and load', () => {
		it('should return the saved rooms when load follows save', async () => {
			// Arrange
			// Act
			await store.save(DUID, SAVED);
			const loaded = await store.load(DUID);
			// Assert
			expect(loaded).toEqual(SAVED);
			expect(persist.setItem).toHaveBeenCalledWith(`mapRooms-${DUID}`, SAVED);
		});

		it('should return an empty object when no key is stored', async () => {
			// Arrange
			// Act
			const loaded = await store.load(DUID);
			// Assert
			expect(loaded).toEqual({});
		});

		it('should return an empty object when the stored value is not an object', async () => {
			// Arrange
			items.set(`mapRooms-${DUID}`, 'garbage');
			// Act
			const loaded = await store.load(DUID);
			// Assert
			expect(loaded).toEqual({});
		});

		it('should drop invalid entries and keep valid ones when the stored data is mixed', async () => {
			// Arrange
			items.set(`mapRooms-${DUID}`, {
				'1': { addTime: 5, rooms: [[1, 'a', 2]] },
				'2': { addTime: 6, rooms: [] },
				'3': { addTime: 7, rooms: [['x', 'y']] },
				'4': null,
				'5': { addTime: 'bad', rooms: [[1, 'a']] },
			});
			// Act
			const loaded = await store.load(DUID);
			// Assert
			expect(loaded).toEqual({
				'1': { addTime: 5, rooms: [[1, 'a', 2]] },
				'5': { rooms: [[1, 'a']] },
			});
		});

		it('should return an empty object and warn when getItem rejects', async () => {
			// Arrange
			const failing = createMockLocalStorage({ getItem: vi.fn().mockRejectedValue(new Error('disk')) });
			const failingStore = new MapRoomStore(failing, logger);
			// Act
			const loaded = await failingStore.load(DUID);
			// Assert
			expect(loaded).toEqual({});
			expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('Failed to load saved map rooms'));
		});

		it('should not throw and warn when setItem rejects', async () => {
			// Arrange
			const failing = createMockLocalStorage({ setItem: vi.fn().mockRejectedValue(new Error('full')) });
			const failingStore = new MapRoomStore(failing, logger);
			// Act
			const saving = failingStore.save(DUID, SAVED);
			// Assert
			await expect(saving).resolves.toBeUndefined();
			expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('Failed to save map rooms'));
		});
	});

	describe('failed load', () => {
		it('should skip the save when the last load of that vacuum failed', async () => {
			// Arrange
			const failing = createMockLocalStorage({ getItem: vi.fn().mockRejectedValue(new Error('disk')) });
			const failingStore = new MapRoomStore(failing, logger);
			await failingStore.load(DUID);
			// Act
			await failingStore.save(DUID, SAVED);
			// Assert
			expect(failing.setItem).not.toHaveBeenCalled();
		});

		it('should save again when a later load of that vacuum succeeds', async () => {
			// Arrange
			const flaky = createMockLocalStorage({
				getItem: vi.fn().mockRejectedValueOnce(new Error('disk')).mockResolvedValue(null),
			});
			const flakyStore = new MapRoomStore(flaky, logger);
			await flakyStore.load(DUID);
			await flakyStore.load(DUID);
			// Act
			await flakyStore.save(DUID, SAVED);
			// Assert
			expect(flaky.setItem).toHaveBeenCalledWith(`mapRooms-${DUID}`, SAVED);
		});

		it('should still save another vacuum when one vacuum failed to load', async () => {
			// Arrange
			const mixed = createMockLocalStorage({
				getItem: vi.fn(async (key: string) => {
					if (key === `mapRooms-${DUID}`) throw new Error('disk');
					return null;
				}),
			});
			const mixedStore = new MapRoomStore(mixed, logger);
			await mixedStore.load(DUID);
			// Act
			await mixedStore.save('duid-2', SAVED);
			// Assert
			expect(mixed.setItem).toHaveBeenCalledWith('mapRooms-duid-2', SAVED);
		});
	});

	describe('non-Error failures', () => {
		it.each<'load' | 'save'>(['load', 'save'])(
			'should warn with the raw value when %s rejects with a string',
			async (action) => {
				// Arrange
				const failing = createMockLocalStorage({
					getItem: vi.fn().mockRejectedValue('disk gone'),
					setItem: vi.fn().mockRejectedValue('disk gone'),
				});
				const failingStore = new MapRoomStore(failing, logger);
				// Act
				await (action === 'load' ? failingStore.load(DUID) : failingStore.save(DUID, SAVED));
				// Assert
				expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining(`Failed to ${action}`));
				expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('disk gone'));
			},
		);
	});

	describe('restore marker', () => {
		const MARKER_KEY = `mapRestore-${DUID}`;
		const MARKER = { restoreMapId: 0, targetMapIds: [2, 3], savedAt: 1000 };

		it('should return the marker after save and undefined after clear', async () => {
			// Arrange
			vi.mocked(persist.removeItem).mockImplementation(async (key) => {
				items.delete(key);
				return asPartial<Awaited<ReturnType<typeof persist.removeItem>>>({});
			});
			// Act
			await store.saveRestoreMarker(DUID, MARKER);
			const saved = await store.loadRestoreMarker(DUID);
			await store.clearRestoreMarker(DUID);
			const cleared = await store.loadRestoreMarker(DUID);
			// Assert
			expect(saved).toEqual(MARKER);
			expect(persist.removeItem).toHaveBeenCalledWith(MARKER_KEY);
			expect(cleared).toBeUndefined();
		});

		it.each([
			'garbage',
			{},
			{ restoreMapId: 0 },
			{ restoreMapId: 0, targetMapIds: [2] },
			{ ...MARKER, restoreMapId: '0' },
			{ ...MARKER, targetMapIds: 2 },
			{ ...MARKER, targetMapIds: ['2'] },
			{ ...MARKER, targetMapIds: [2, null] },
			{ ...MARKER, savedAt: '1000' },
		])('should return undefined when the stored marker is %j', async (value) => {
			// Arrange
			items.set(MARKER_KEY, value);
			// Act
			const loaded = await store.loadRestoreMarker(DUID);
			// Assert
			expect(loaded).toBeUndefined();
		});

		it.each([new Error('disk gone'), 'disk gone'])(
			'should warn and never reject when storage fails with %s',
			async (failure) => {
				// Arrange
				const failing = createMockLocalStorage({
					getItem: vi.fn().mockRejectedValue(failure),
					setItem: vi.fn().mockRejectedValue(failure),
				});
				vi.mocked(failing.removeItem).mockRejectedValue(failure);
				const failingStore = new MapRoomStore(failing, logger);
				// Act
				const loaded = await failingStore.loadRestoreMarker(DUID);
				await failingStore.saveRestoreMarker(DUID, MARKER);
				await failingStore.clearRestoreMarker(DUID);
				// Assert
				expect(loaded).toBeUndefined();
				for (const action of ['load', 'save', 'clear']) {
					expect(logger.warn).toHaveBeenCalledWith(
						expect.stringMatching(new RegExp(`Failed to ${action} map restore marker: .*disk gone`)),
					);
				}
			},
		);
	});
});
