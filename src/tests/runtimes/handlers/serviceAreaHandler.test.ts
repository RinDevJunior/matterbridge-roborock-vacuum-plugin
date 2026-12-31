import { RvcOperationalState, ServiceArea } from 'matterbridge/matter/clusters';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { INVALID_SEGMENT_ID } from '../../../constants/index.js';
import { RoomIndexMap } from '../../../core/application/models/index.js';
import { HomeEntity } from '../../../core/domain/entities/Home.js';
import { AreaInfo, SegmentInfo } from '../../../initialData/getSupportedAreas.js';
import { RoborockMatterbridgePlatform } from '../../../module.js';
import { PlatformConfigManager } from '../../../platform/platformConfigManager.js';
import {
	B01Q10OperationStatusCode,
	OperationStatusCode,
	ProtocolVersion,
} from '../../../roborockCommunication/enums/index.js';
import { CleanInformation, Device, DeviceModel } from '../../../roborockCommunication/models/index.js';
import {
	buildProgressUpdate,
	finalizeProgressOnRunEnd,
	getNextPendingArea,
	handleActiveMapChanged,
	handleServiceAreaUpdate,
	isProgressFinalized,
	markAreaSkipped,
} from '../../../runtimes/handlers/serviceAreaHandler.js';
import { RoborockService } from '../../../services/roborockService.js';
import type { ServiceAreaUpdateMessage } from '../../../types/MessagePayloads.js';
import { RoborockVacuumCleaner } from '../../../types/roborockVacuumCleaner.js';
import { asPartial, asType, createMockLogger } from '../../helpers/testUtils.js';

function createMockConfigManager(estimatedEndTimeEnabled = false): PlatformConfigManager {
	return asPartial<PlatformConfigManager>({
		isEstimatedEndTimeEnabled: estimatedEndTimeEnabled,
	});
}

function createMockPlatform(
	areas: ServiceArea.Area[] = [],
	indexMap?: RoomIndexMap,
	estimatedEndTimeEnabled = false,
): RoborockMatterbridgePlatform {
	return asPartial<RoborockMatterbridgePlatform>({
		log: createMockLogger(),
		configManager: createMockConfigManager(estimatedEndTimeEnabled),
		roborockService: createDefaultMockRoborockService({
			getSupportedAreas: vi.fn().mockReturnValue(areas),
			getSupportedAreasIndexMap: vi.fn().mockReturnValue(indexMap),
			getSelectedAreas: vi.fn().mockReturnValue([]),
			getProgress: vi.fn().mockReturnValue([]),
			setProgress: vi.fn(),
			getLastActivelyCleaningState: vi.fn().mockReturnValue(false),
			setLastActivelyCleaningState: vi.fn(),
			ensureAreasForMap: vi.fn().mockResolvedValue(false),
		}),
	});
}

function createDefaultMockRoborockService(overrides: Partial<RoborockService> = {}): RoborockService {
	return asPartial<RoborockService>({
		setPendingRoomResolution: vi.fn(),
		consumePendingRoomResolution: vi.fn().mockReturnValue(undefined),
		clearPendingRoomResolution: vi.fn(),
		...overrides,
	});
}

function createRoomIndexMapForSegment(segmentId: number, areaId: number, mapId = 100): RoomIndexMap {
	const roomMapData = new Map<number, AreaInfo>([[areaId, { roomId: segmentId, mapId, roomName: `Room ${areaId}` }]]);
	const roomInfo = new Map<string, SegmentInfo>([
		[`${segmentId}-${mapId}`, { areaId, mapId, roomName: `Room ${areaId}` }],
	]);
	return new RoomIndexMap(roomMapData, roomInfo);
}

function createMockRobot(
	duid: string,
	activeMapId = 0,
	matterSupportedAreas?: ServiceArea.Area[],
	operationalState?: RvcOperationalState.OperationalState,
): RoborockVacuumCleaner {
	return asPartial<RoborockVacuumCleaner>({
		device: asPartial<Device>({ duid }),
		homeInFo: asPartial<HomeEntity>({ activeMapId }),
		updateAttribute: vi.fn().mockResolvedValue(undefined),
		buildPendingProgressSeed: vi.fn().mockReturnValue([]),
		getAttribute: vi.fn().mockImplementation((_clusterId, attrName) => {
			if (attrName === 'supportedAreas') {
				return matterSupportedAreas;
			}
			if (attrName === 'operationalState') {
				return operationalState;
			}
			return undefined;
		}),
	});
}

describe('handleActiveMapChanged', () => {
	let robot: RoborockVacuumCleaner;

	beforeEach(() => {
		vi.clearAllMocks();
		robot = createMockRobot('test-duid', 100);
	});

	it('does nothing when no areas found for mapId', async () => {
		const platform = createMockPlatform([]); // no areas
		await handleActiveMapChanged(robot, 100, platform);
		expect(robot.updateAttribute).not.toHaveBeenCalled();

		// Verify pending resolution was NOT cleared on early return (no areas found)
		expect(platform.roborockService?.clearPendingRoomResolution).not.toHaveBeenCalled();
	});

	it('sets selectedAreas to all area IDs on the active map', async () => {
		const areas: ServiceArea.Area[] = [
			new ServiceArea.Area({ areaId: 1, mapId: 100 }) as ServiceArea.Area,
			new ServiceArea.Area({ areaId: 2, mapId: 100 }) as ServiceArea.Area,
			new ServiceArea.Area({ areaId: 3, mapId: 999 }) as ServiceArea.Area, // different map
		];
		robot = createMockRobot('test-duid', 100, [
			new ServiceArea.Area({ areaId: 1, mapId: 100 }) as ServiceArea.Area,
			new ServiceArea.Area({ areaId: 2, mapId: 100 }) as ServiceArea.Area,
		]);
		const platform = createMockPlatform(areas);
		await handleActiveMapChanged(robot, 100, platform);

		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'selectedAreas', [1, 2], expect.anything());

		// Verify pending resolution was cleared on successful map change
		expect(platform.roborockService?.clearPendingRoomResolution).toHaveBeenCalledWith(robot.device.duid);
	});

	it('sets currentArea to null', async () => {
		const areas: ServiceArea.Area[] = [new ServiceArea.Area({ areaId: 5, mapId: 100 }) as ServiceArea.Area];
		robot = createMockRobot('test-duid', 100, [new ServiceArea.Area({ areaId: 5, mapId: 100 }) as ServiceArea.Area]);
		const platform = createMockPlatform(areas);
		await handleActiveMapChanged(robot, 100, platform);

		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'currentArea', null, expect.anything());
	});

	it('should clear estimatedEndTime to null on map change', async () => {
		const areas: ServiceArea.Area[] = [new ServiceArea.Area({ areaId: 5, mapId: 100 }) as ServiceArea.Area];
		robot = createMockRobot('test-duid', 100, [new ServiceArea.Area({ areaId: 5, mapId: 100 }) as ServiceArea.Area]);
		const platform = createMockPlatform(areas);
		await handleActiveMapChanged(robot, 100, platform);

		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'estimatedEndTime', null, expect.anything());
	});

	it('resets progress to empty array on map change', async () => {
		const areas: ServiceArea.Area[] = [
			new ServiceArea.Area({ areaId: 1, mapId: 100 }) as ServiceArea.Area,
			new ServiceArea.Area({ areaId: 2, mapId: 100 }) as ServiceArea.Area,
		];
		robot = createMockRobot('test-duid', 100, [
			new ServiceArea.Area({ areaId: 1, mapId: 100 }) as ServiceArea.Area,
			new ServiceArea.Area({ areaId: 2, mapId: 100 }) as ServiceArea.Area,
		]);
		const platform = createMockPlatform(areas);
		await handleActiveMapChanged(robot, 100, platform);

		expect(platform.roborockService?.setProgress).toHaveBeenCalledWith(robot.device.duid, []);
		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'progress', [], expect.anything());
	});

	it('should skip selectedAreas when Matter supportedAreas is routines-only', async () => {
		const areas: ServiceArea.Area[] = [
			new ServiceArea.Area({ areaId: 0, mapId: 0 }) as ServiceArea.Area,
			new ServiceArea.Area({ areaId: 1, mapId: 0 }) as ServiceArea.Area,
			new ServiceArea.Area({ areaId: 2, mapId: 0 }) as ServiceArea.Area,
			new ServiceArea.Area({ areaId: 3, mapId: 0 }) as ServiceArea.Area,
		];
		robot = createMockRobot('test-duid', 0, [new ServiceArea.Area({ areaId: 100, mapId: 999 }) as ServiceArea.Area]);
		const platform = createMockPlatform(areas);
		await handleActiveMapChanged(robot, 0, platform);

		expect(robot.updateAttribute).not.toHaveBeenCalledWith(
			ServiceArea.id,
			'selectedAreas',
			expect.anything(),
			expect.anything(),
		);
	});

	it('should set selectedAreas when Matter supportedAreas contains matching IDs', async () => {
		const areas: ServiceArea.Area[] = [
			new ServiceArea.Area({ areaId: 0, mapId: 0 }) as ServiceArea.Area,
			new ServiceArea.Area({ areaId: 1, mapId: 0 }) as ServiceArea.Area,
			new ServiceArea.Area({ areaId: 2, mapId: 0 }) as ServiceArea.Area,
			new ServiceArea.Area({ areaId: 3, mapId: 0 }) as ServiceArea.Area,
		];
		robot = createMockRobot('test-duid', 0, areas);
		const platform = createMockPlatform(areas);
		await handleActiveMapChanged(robot, 0, platform);

		expect(robot.updateAttribute).toHaveBeenCalledWith(
			ServiceArea.id,
			'selectedAreas',
			[0, 1, 2, 3],
			expect.anything(),
		);
	});

	it('handles empty roborockService (no supportedAreas)', async () => {
		const platform = asPartial<RoborockMatterbridgePlatform>({
			log: createMockLogger(),
			configManager: createMockConfigManager(),
			roborockService: undefined,
		});
		await expect(handleActiveMapChanged(robot, 100, platform)).resolves.toBeUndefined();
		expect(robot.updateAttribute).not.toHaveBeenCalled();
	});
});

describe('handleServiceAreaUpdate with progress', () => {
	let robot: RoborockVacuumCleaner;

	beforeEach(() => {
		vi.clearAllMocks();
		robot = createMockRobot('test-duid-progress', 100);
	});

	it('should clear progress when state is Idle with Operating area', async () => {
		const selectedAreas = [1, 2];
		const initialProgress: ServiceArea.Progress[] = [
			new ServiceArea.Progress({ areaId: 1, status: ServiceArea.OperationalStatus.Pending }),
			new ServiceArea.Progress({ areaId: 2, status: ServiceArea.OperationalStatus.Operating }),
		];

		const mockRoborockService = createDefaultMockRoborockService({
			getSelectedAreas: vi.fn().mockReturnValue(selectedAreas),
			getProgress: vi.fn().mockReturnValue(initialProgress),
			setProgress: vi.fn(),
			getLastActivelyCleaningState: vi.fn().mockReturnValue(false),
			setLastActivelyCleaningState: vi.fn(),
		});

		const platform = asPartial<RoborockMatterbridgePlatform>({
			log: createMockLogger(),
			configManager: createMockConfigManager(),
			roborockService: mockRoborockService,
		});

		const message: ServiceAreaUpdateMessage = {
			duid: 'test-duid-progress',
			state: OperationStatusCode.Idle,
			cleaningInfo: undefined,
			cleaningProcess: { clean_area: 0, clean_time: 0 },
		};

		await handleServiceAreaUpdate(robot, message, platform);

		expect(mockRoborockService?.setProgress).toHaveBeenCalledWith(robot.device.duid, []);
		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'progress', [], expect.anything());
	});

	it('should initialize progress when cleaning starts with single selected area', async () => {
		const selectedAreas = [5];
		const mockRoborockService = createDefaultMockRoborockService({
			getSelectedAreas: vi.fn().mockReturnValue(selectedAreas),
			getProgress: vi.fn().mockReturnValue([]),
			setProgress: vi.fn(),
			getLastActivelyCleaningState: vi.fn().mockReturnValue(false),
			setLastActivelyCleaningState: vi.fn(),
		});

		const platform = asPartial<RoborockMatterbridgePlatform>({
			log: createMockLogger(),
			configManager: createMockConfigManager(),
			roborockService: mockRoborockService,
		});

		vi.mocked(robot.getAttribute).mockReturnValue(selectedAreas);

		const message: ServiceAreaUpdateMessage = {
			duid: 'test-duid-progress',
			state: OperationStatusCode.Cleaning,
			cleaningInfo: undefined,
			cleaningProcess: { clean_area: 100, clean_time: 50 },
		};

		await handleServiceAreaUpdate(robot, message, platform);

		// Verify progress was set with Operating status for the single area
		expect(mockRoborockService?.setProgress).toHaveBeenCalledWith(
			robot.device.duid,
			expect.arrayContaining([
				expect.objectContaining({
					areaId: 5,
					status: ServiceArea.OperationalStatus.Operating,
				}),
			]),
		);

		expect(robot.updateAttribute).toHaveBeenCalledWith(
			ServiceArea.id,
			'progress',
			expect.arrayContaining([
				expect.objectContaining({
					areaId: 5,
					status: ServiceArea.OperationalStatus.Operating,
				}),
			]),
			expect.anything(),
		);
	});

	it('should handle progress when no prior progress exists on clean start', async () => {
		const selectedAreas = [10];
		const mockRoborockService = createDefaultMockRoborockService({
			getSelectedAreas: vi.fn().mockReturnValue(selectedAreas),
			getProgress: vi.fn().mockReturnValue([]),
			setProgress: vi.fn(),
			getLastActivelyCleaningState: vi.fn().mockReturnValue(true),
			setLastActivelyCleaningState: vi.fn(),
		});

		const platform = asPartial<RoborockMatterbridgePlatform>({
			log: createMockLogger(),
			configManager: createMockConfigManager(),
			roborockService: mockRoborockService,
		});

		vi.mocked(robot.getAttribute).mockReturnValue(selectedAreas);

		const message: ServiceAreaUpdateMessage = {
			duid: 'test-duid-progress',
			state: OperationStatusCode.RoomClean,
			cleaningInfo: undefined,
			cleaningProcess: { clean_area: 50, clean_time: 30 },
		};

		await handleServiceAreaUpdate(robot, message, platform);

		// With empty prior progress, should initialize with Pending and set to Operating
		const setProgressCall = vi.mocked(mockRoborockService?.setProgress).mock.calls[0];
		expect(setProgressCall).toBeDefined();
		// estimatedTime is null because estimatedEndTimeEnabled is false in createMockConfigManager()
		expect(setProgressCall[1]).toEqual([
			{ areaId: 10, status: ServiceArea.OperationalStatus.Operating, estimatedTime: null },
		]);
	});

	it('should clear progress when state is Idle without Operating areas', async () => {
		const selectedAreas = [1, 2];
		const initialProgress: ServiceArea.Progress[] = [
			new ServiceArea.Progress({ areaId: 1, status: ServiceArea.OperationalStatus.Pending }),
			new ServiceArea.Progress({ areaId: 2, status: ServiceArea.OperationalStatus.Pending }),
		];

		const mockRoborockService = createDefaultMockRoborockService({
			getSelectedAreas: vi.fn().mockReturnValue(selectedAreas),
			getProgress: vi.fn().mockReturnValue(initialProgress),
			setProgress: vi.fn(),
			getLastActivelyCleaningState: vi.fn().mockReturnValue(false),
			setLastActivelyCleaningState: vi.fn(),
		});

		const platform = asPartial<RoborockMatterbridgePlatform>({
			log: createMockLogger(),
			configManager: createMockConfigManager(),
			roborockService: mockRoborockService,
		});

		const message: ServiceAreaUpdateMessage = {
			duid: 'test-duid-progress',
			state: OperationStatusCode.Idle,
			cleaningInfo: undefined,
			cleaningProcess: { clean_area: 0, clean_time: 0 },
		};

		await handleServiceAreaUpdate(robot, message, platform);

		expect(mockRoborockService?.setProgress).toHaveBeenCalledWith(robot.device.duid, []);
		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'progress', [], expect.anything());
	});

	it('should not update progress when cleaning_info is undefined and clean_area is 0', async () => {
		const selectedAreas = [1];
		const mockRoborockService = createDefaultMockRoborockService({
			getSelectedAreas: vi.fn().mockReturnValue(selectedAreas),
			getProgress: vi.fn().mockReturnValue([]),
			setProgress: vi.fn(),
			getLastActivelyCleaningState: vi.fn().mockReturnValue(true),
			setLastActivelyCleaningState: vi.fn(),
		});

		const platform = asPartial<RoborockMatterbridgePlatform>({
			log: createMockLogger(),
			configManager: createMockConfigManager(),
			roborockService: mockRoborockService,
		});

		vi.mocked(robot.getAttribute).mockReturnValue(selectedAreas);

		const message: ServiceAreaUpdateMessage = {
			duid: 'test-duid-progress',
			state: OperationStatusCode.Cleaning,
			cleaningInfo: undefined,
			cleaningProcess: { clean_area: 0, clean_time: 0 },
		};

		await handleServiceAreaUpdate(robot, message, platform);

		// Progress should not be set when clean hasn't started (clean_area === 0)
		expect(mockRoborockService?.setProgress).not.toHaveBeenCalled();
	});
});

describe('handleServiceAreaUpdate idle clears currentArea', () => {
	let robot: RoborockVacuumCleaner;

	beforeEach(() => {
		vi.clearAllMocks();
		robot = createMockRobot('test-duid-idle-clear', 100);
	});

	it('should clear currentArea and estimatedEndTime when state is Idle', async () => {
		const platform = asPartial<RoborockMatterbridgePlatform>({
			log: createMockLogger(),
			configManager: createMockConfigManager(),
			roborockService: createDefaultMockRoborockService({
				getSelectedAreas: vi.fn().mockReturnValue([1]),
				getProgress: vi.fn().mockReturnValue([]),
				setProgress: vi.fn(),
				getLastActivelyCleaningState: vi.fn().mockReturnValue(false),
				setLastActivelyCleaningState: vi.fn(),
			}),
		});

		const message: ServiceAreaUpdateMessage = {
			duid: 'test-duid-idle-clear',
			state: OperationStatusCode.Idle,
			cleaningInfo: undefined,
			cleaningProcess: { clean_area: 0, clean_time: 0 },
		};

		await handleServiceAreaUpdate(robot, message, platform);

		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'currentArea', null, expect.anything());
		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'estimatedEndTime', null, expect.anything());

		// Verify pending resolution was cleared on idle
		const mockRoborockService = platform.roborockService as any;
		expect(mockRoborockService?.clearPendingRoomResolution).toHaveBeenCalledWith(robot.device.duid);
	});
});

describe('handleServiceAreaUpdate multi-room without cleaning_info', () => {
	let robot: RoborockVacuumCleaner;

	beforeEach(() => {
		vi.clearAllMocks();
		robot = createMockRobot('test-duid-multi', 100);
	});

	it('should keep selectedAreas and set currentArea to first selected when clean_time > 0', async () => {
		const selectedAreas = [10, 20];
		const mockRoborockService = createDefaultMockRoborockService({
			getSelectedAreas: vi.fn().mockReturnValue(selectedAreas),
			getProgress: vi.fn().mockReturnValue([]),
			setProgress: vi.fn(),
			getLastActivelyCleaningState: vi.fn().mockReturnValue(false),
			setLastActivelyCleaningState: vi.fn(),
		});
		const platform = asPartial<RoborockMatterbridgePlatform>({
			log: createMockLogger(),
			configManager: createMockConfigManager(),
			roborockService: mockRoborockService,
		});

		vi.mocked(robot.getAttribute).mockReturnValue(selectedAreas);

		const message: ServiceAreaUpdateMessage = {
			duid: 'test-duid-multi',
			state: OperationStatusCode.Cleaning,
			cleaningInfo: undefined,
			cleaningProcess: { clean_area: 100, clean_time: 50 },
		};

		await handleServiceAreaUpdate(robot, message, platform);

		expect(robot.updateAttribute).toHaveBeenCalledWith(
			ServiceArea.id,
			'selectedAreas',
			selectedAreas,
			expect.anything(),
		);
		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'currentArea', 10, expect.anything());
	});

	it('should fall back to selectedAreas[0] on first no-info update when no last-known currentArea exists', async () => {
		const selectedAreas = [0, 1, 2];
		const mockRoborockService = createDefaultMockRoborockService({
			getSelectedAreas: vi.fn().mockReturnValue(selectedAreas),
			getProgress: vi.fn().mockReturnValue([]),
			setProgress: vi.fn(),
			getLastActivelyCleaningState: vi.fn().mockReturnValue(false),
			setLastActivelyCleaningState: vi.fn(),
		});
		const platform = asPartial<RoborockMatterbridgePlatform>({
			log: createMockLogger(),
			configManager: createMockConfigManager(),
			roborockService: mockRoborockService,
		});

		// getAttribute returns undefined for currentArea (no prior value)
		vi.mocked(robot.getAttribute).mockImplementation((_clusterId, attrName) => {
			if (attrName === 'selectedAreas') {
				return selectedAreas;
			}
			if (attrName === 'currentArea') {
				return undefined;
			}
			return undefined;
		});

		const message: ServiceAreaUpdateMessage = {
			duid: 'test-duid-multi-first',
			state: OperationStatusCode.Cleaning,
			cleaningInfo: undefined,
			cleaningProcess: { clean_area: 100, clean_time: 50 },
		};

		await handleServiceAreaUpdate(robot, message, platform);

		// Should fall back to selectedAreas[0] = 0 when no last-known area exists
		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'currentArea', 0, expect.anything());
	});

	it('should use last-known currentArea when it exists and is in selectedAreas', async () => {
		const selectedAreas = [0, 1, 2];
		const lastKnownArea = 2;
		const mockRoborockService = createDefaultMockRoborockService({
			getSelectedAreas: vi.fn().mockReturnValue(selectedAreas),
			getProgress: vi.fn().mockReturnValue([]),
			setProgress: vi.fn(),
			getLastActivelyCleaningState: vi.fn().mockReturnValue(false),
			setLastActivelyCleaningState: vi.fn(),
		});
		const platform = asPartial<RoborockMatterbridgePlatform>({
			log: createMockLogger(),
			configManager: createMockConfigManager(),
			roborockService: mockRoborockService,
		});

		// getAttribute returns the last-known currentArea
		vi.mocked(robot.getAttribute).mockImplementation((_clusterId, attrName) => {
			if (attrName === 'selectedAreas') {
				return selectedAreas;
			}
			if (attrName === 'currentArea') {
				return lastKnownArea;
			}
			return undefined;
		});

		const message: ServiceAreaUpdateMessage = {
			duid: 'test-duid-multi-lastknown',
			state: OperationStatusCode.Cleaning,
			cleaningInfo: undefined,
			cleaningProcess: { clean_area: 100, clean_time: 50 },
		};

		await handleServiceAreaUpdate(robot, message, platform);

		// Should republish the last-known area, NOT selectedAreas[0]
		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'currentArea', lastKnownArea, expect.anything());
	});

	it('should use last-known currentArea = 0 when it is falsy but valid and in selectedAreas', async () => {
		const selectedAreas = [0, 1, 2];
		const lastKnownArea = 0;
		const mockRoborockService = createDefaultMockRoborockService({
			getSelectedAreas: vi.fn().mockReturnValue(selectedAreas),
			getProgress: vi.fn().mockReturnValue([]),
			setProgress: vi.fn(),
			getLastActivelyCleaningState: vi.fn().mockReturnValue(false),
			setLastActivelyCleaningState: vi.fn(),
		});
		const platform = asPartial<RoborockMatterbridgePlatform>({
			log: createMockLogger(),
			configManager: createMockConfigManager(),
			roborockService: mockRoborockService,
		});

		// getAttribute returns 0 (the falsy-zero edge case)
		vi.mocked(robot.getAttribute).mockImplementation((_clusterId, attrName) => {
			if (attrName === 'selectedAreas') {
				return selectedAreas;
			}
			if (attrName === 'currentArea') {
				return lastKnownArea;
			}
			return undefined;
		});

		const message: ServiceAreaUpdateMessage = {
			duid: 'test-duid-multi-zero',
			state: OperationStatusCode.Cleaning,
			cleaningInfo: undefined,
			cleaningProcess: { clean_area: 100, clean_time: 50 },
		};

		await handleServiceAreaUpdate(robot, message, platform);

		// Should republish 0, not selectedAreas[0] and not treat it as "missing"
		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'currentArea', lastKnownArea, expect.anything());
	});

	it('should fall back to selectedAreas[0] when last-known currentArea is stale (not in selectedAreas)', async () => {
		const selectedAreas = [1, 2];
		const staleArea = 5;
		const mockRoborockService = createDefaultMockRoborockService({
			getSelectedAreas: vi.fn().mockReturnValue(selectedAreas),
			getProgress: vi.fn().mockReturnValue([]),
			setProgress: vi.fn(),
			getLastActivelyCleaningState: vi.fn().mockReturnValue(false),
			setLastActivelyCleaningState: vi.fn(),
		});
		const platform = asPartial<RoborockMatterbridgePlatform>({
			log: createMockLogger(),
			configManager: createMockConfigManager(),
			roborockService: mockRoborockService,
		});

		// getAttribute returns a stale area value not in selectedAreas
		vi.mocked(robot.getAttribute).mockImplementation((_clusterId, attrName) => {
			if (attrName === 'selectedAreas') {
				return selectedAreas;
			}
			if (attrName === 'currentArea') {
				return staleArea;
			}
			return undefined;
		});

		const message: ServiceAreaUpdateMessage = {
			duid: 'test-duid-multi-stale',
			state: OperationStatusCode.Cleaning,
			cleaningInfo: undefined,
			cleaningProcess: { clean_area: 100, clean_time: 50 },
		};

		await handleServiceAreaUpdate(robot, message, platform);

		// Should fall back to selectedAreas[0] when last-known area is stale
		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'currentArea', 1, expect.anything());
	});
});

describe('markAreaSkipped and getNextPendingArea', () => {
	it('should mark skipped area Skipped and advance next pending area to Operating', () => {
		const selectedAreas = [1, 2, 3];
		const progress: ServiceArea.Progress[] = [
			new ServiceArea.Progress({ areaId: 1, status: ServiceArea.OperationalStatus.Completed }),
			new ServiceArea.Progress({ areaId: 2, status: ServiceArea.OperationalStatus.Operating }),
			new ServiceArea.Progress({ areaId: 3, status: ServiceArea.OperationalStatus.Pending }),
		];

		const nextAreaId = getNextPendingArea(selectedAreas, progress, 2);
		const updated = markAreaSkipped(progress, selectedAreas, 2, nextAreaId);

		expect(nextAreaId).toBe(3);
		expect(updated).toEqual(
			expect.arrayContaining([
				expect.objectContaining({ areaId: 2, status: ServiceArea.OperationalStatus.Skipped }),
				expect.objectContaining({ areaId: 3, status: ServiceArea.OperationalStatus.Operating }),
			]),
		);
	});
});

describe('resolveAreaFromCleaningInfo — progress updates with area resolution', () => {
	let robot: RoborockVacuumCleaner;

	beforeEach(() => {
		vi.clearAllMocks();
		robot = createMockRobot('test-duid-resolve', 100);
	});

	it('should transition area from Pending to Operating when cleaningInfo resolves a new area', async () => {
		const selectedAreas = [1, 2];
		const initialProgress: ServiceArea.Progress[] = [
			new ServiceArea.Progress({ areaId: 1, status: ServiceArea.OperationalStatus.Pending }),
			new ServiceArea.Progress({ areaId: 2, status: ServiceArea.OperationalStatus.Pending }),
		];

		const roomMapData = new Map<number, AreaInfo>([
			[1, { roomId: 10, mapId: 100, roomName: 'Room 1' }],
			[2, { roomId: 20, mapId: 100, roomName: 'Room 2' }],
		]);
		const roomInfo = new Map<string, SegmentInfo>([
			['10-100', { areaId: 1, mapId: 100, roomName: 'Room 1' }],
			['20-100', { areaId: 2, mapId: 100, roomName: 'Room 2' }],
		]);
		const indexMap = new RoomIndexMap(roomMapData, roomInfo);

		const mockRoborockService = createDefaultMockRoborockService({
			getSupportedAreas: vi.fn().mockReturnValue([]),
			getSupportedAreasIndexMap: vi.fn().mockReturnValue(indexMap),
			getSelectedAreas: vi.fn().mockReturnValue(selectedAreas),
			getProgress: vi.fn().mockReturnValue(initialProgress),
			setProgress: vi.fn(),
			getLastActivelyCleaningState: vi.fn().mockReturnValue(false),
			setLastActivelyCleaningState: vi.fn(),
		});

		const platform = asPartial<RoborockMatterbridgePlatform>({
			log: createMockLogger(),
			configManager: createMockConfigManager(),
			roborockService: mockRoborockService,
		});

		vi.mocked(robot.getAttribute).mockReturnValue(selectedAreas);

		const cleaningInfo: CleanInformation = {
			segment_id: 10,
			target_segment_id: INVALID_SEGMENT_ID,
			fan_power: 0,
			water_box_status: 0,
			mop_mode: 0,
		};

		const message: ServiceAreaUpdateMessage = {
			duid: 'test-duid-resolve',
			state: OperationStatusCode.RoomClean,
			cleaningInfo,
			cleaningProcess: { clean_area: 100, clean_time: 60 },
		};

		await handleServiceAreaUpdate(robot, message, platform);

		// Verify area 1 transitioned to Operating
		expect(mockRoborockService?.setProgress).toHaveBeenCalledWith(
			robot.device.duid,
			expect.arrayContaining([
				expect.objectContaining({
					areaId: 1,
					status: ServiceArea.OperationalStatus.Operating,
				}),
			]),
		);

		// Verify pending resolution was cleared on successful resolution
		expect(mockRoborockService?.clearPendingRoomResolution).toHaveBeenCalledWith(robot.device.duid);
		expect(mockRoborockService?.setPendingRoomResolution).not.toHaveBeenCalled();
	});

	it('should mark previous Operating area as Completed when new area becomes Operating', async () => {
		const selectedAreas = [1, 2];
		const initialProgress: ServiceArea.Progress[] = [
			new ServiceArea.Progress({ areaId: 1, status: ServiceArea.OperationalStatus.Operating }),
			new ServiceArea.Progress({ areaId: 2, status: ServiceArea.OperationalStatus.Pending }),
		];

		const roomMapData = new Map<number, AreaInfo>([
			[1, { roomId: 10, mapId: 100, roomName: 'Room 1' }],
			[2, { roomId: 20, mapId: 100, roomName: 'Room 2' }],
		]);
		const roomInfo = new Map<string, SegmentInfo>([
			['10-100', { areaId: 1, mapId: 100, roomName: 'Room 1' }],
			['20-100', { areaId: 2, mapId: 100, roomName: 'Room 2' }],
		]);
		const indexMap = new RoomIndexMap(roomMapData, roomInfo);

		const mockRoborockService = createDefaultMockRoborockService({
			getSupportedAreas: vi.fn().mockReturnValue([]),
			getSupportedAreasIndexMap: vi.fn().mockReturnValue(indexMap),
			getSelectedAreas: vi.fn().mockReturnValue(selectedAreas),
			getProgress: vi.fn().mockReturnValue(initialProgress),
			setProgress: vi.fn(),
			getLastActivelyCleaningState: vi.fn().mockReturnValue(false),
			setLastActivelyCleaningState: vi.fn(),
		});

		const platform = asPartial<RoborockMatterbridgePlatform>({
			log: createMockLogger(),
			configManager: createMockConfigManager(),
			roborockService: mockRoborockService,
		});

		vi.mocked(robot.getAttribute).mockReturnValue(selectedAreas);

		const cleaningInfo: CleanInformation = {
			segment_id: 20,
			target_segment_id: INVALID_SEGMENT_ID,
			fan_power: 0,
			water_box_status: 0,
			mop_mode: 0,
		};

		const message: ServiceAreaUpdateMessage = {
			duid: 'test-duid-resolve',
			state: OperationStatusCode.RoomClean,
			cleaningInfo,
			cleaningProcess: { clean_area: 100, clean_time: 60 },
		};

		await handleServiceAreaUpdate(robot, message, platform);

		// Verify area 1 → Completed and area 2 → Operating
		expect(mockRoborockService?.setProgress).toHaveBeenCalledWith(
			robot.device.duid,
			expect.arrayContaining([
				expect.objectContaining({ areaId: 1, status: ServiceArea.OperationalStatus.Completed }),
				expect.objectContaining({ areaId: 2, status: ServiceArea.OperationalStatus.Operating }),
			]),
		);

		// Verify pending resolution was cleared on successful resolution
		expect(mockRoborockService?.clearPendingRoomResolution).toHaveBeenCalledWith(robot.device.duid);
		expect(mockRoborockService?.setPendingRoomResolution).not.toHaveBeenCalled();
	});

	it('should publish areaId 0 as currentArea when segment resolves to 0 (falsy-zero fix)', async () => {
		const selectedAreas = [0, 1, 2];
		const initialProgress: ServiceArea.Progress[] = [
			new ServiceArea.Progress({ areaId: 0, status: ServiceArea.OperationalStatus.Pending }),
			new ServiceArea.Progress({ areaId: 1, status: ServiceArea.OperationalStatus.Pending }),
			new ServiceArea.Progress({ areaId: 2, status: ServiceArea.OperationalStatus.Pending }),
		];

		const roomMapData = new Map<number, AreaInfo>([
			[0, { roomId: 5, mapId: 100, roomName: 'Room 0' }],
			[1, { roomId: 10, mapId: 100, roomName: 'Room 1' }],
			[2, { roomId: 20, mapId: 100, roomName: 'Room 2' }],
		]);
		const roomInfo = new Map<string, SegmentInfo>([
			['5-100', { areaId: 0, mapId: 100, roomName: 'Room 0' }],
			['10-100', { areaId: 1, mapId: 100, roomName: 'Room 1' }],
			['20-100', { areaId: 2, mapId: 100, roomName: 'Room 2' }],
		]);
		const indexMap = new RoomIndexMap(roomMapData, roomInfo);

		const mockRoborockService = createDefaultMockRoborockService({
			getSupportedAreas: vi.fn().mockReturnValue([]),
			getSupportedAreasIndexMap: vi.fn().mockReturnValue(indexMap),
			getSelectedAreas: vi.fn().mockReturnValue(selectedAreas),
			getProgress: vi.fn().mockReturnValue(initialProgress),
			setProgress: vi.fn(),
			getLastActivelyCleaningState: vi.fn().mockReturnValue(false),
			setLastActivelyCleaningState: vi.fn(),
		});

		const platform = asPartial<RoborockMatterbridgePlatform>({
			log: createMockLogger(),
			configManager: createMockConfigManager(),
			roborockService: mockRoborockService,
		});

		vi.mocked(robot.getAttribute).mockReturnValue(selectedAreas);

		const cleaningInfo: CleanInformation = {
			segment_id: 5,
			target_segment_id: INVALID_SEGMENT_ID,
			fan_power: 0,
			water_box_status: 0,
			mop_mode: 0,
		};

		const message: ServiceAreaUpdateMessage = {
			duid: 'test-duid-zero-area',
			state: OperationStatusCode.RoomClean,
			cleaningInfo,
			cleaningProcess: { clean_area: 100, clean_time: 60 },
		};

		await handleServiceAreaUpdate(robot, message, platform);

		// Verify currentArea is set to 0, not null
		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'currentArea', 0, expect.anything());
	});

	it('should clear currentArea when segment resolves to undefined (genuinely no match)', async () => {
		const selectedAreas = [1, 2];
		const roomMapData = new Map<number, AreaInfo>([
			[1, { roomId: 10, mapId: 100, roomName: 'Room 1' }],
			[2, { roomId: 20, mapId: 100, roomName: 'Room 2' }],
		]);
		const roomInfo = new Map<string, SegmentInfo>([
			['10-100', { areaId: 1, mapId: 100, roomName: 'Room 1' }],
			['20-100', { areaId: 2, mapId: 100, roomName: 'Room 2' }],
		]);
		const indexMap = new RoomIndexMap(roomMapData, roomInfo);
		// No mapping for segment 999

		const mockRoborockService = createDefaultMockRoborockService({
			getSupportedAreas: vi.fn().mockReturnValue([]),
			getSupportedAreasIndexMap: vi.fn().mockReturnValue(indexMap),
			getSelectedAreas: vi.fn().mockReturnValue(selectedAreas),
			getProgress: vi.fn().mockReturnValue([]),
			setProgress: vi.fn(),
			getLastActivelyCleaningState: vi.fn().mockReturnValue(true),
			setLastActivelyCleaningState: vi.fn(),
		});

		const platform = asPartial<RoborockMatterbridgePlatform>({
			log: createMockLogger(),
			configManager: createMockConfigManager(),
			roborockService: mockRoborockService,
		});

		vi.mocked(robot.getAttribute).mockReturnValue(selectedAreas);

		const cleaningInfo: CleanInformation = {
			segment_id: 999,
			target_segment_id: INVALID_SEGMENT_ID,
			fan_power: 0,
			water_box_status: 0,
			mop_mode: 0,
		};

		const message: ServiceAreaUpdateMessage = {
			duid: 'test-duid-undefined-area',
			state: OperationStatusCode.RoomClean,
			cleaningInfo,
			cleaningProcess: { clean_area: 100, clean_time: 60 },
		};

		await handleServiceAreaUpdate(robot, message, platform);

		// Verify currentArea is cleared to null
		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'currentArea', null, expect.anything());
	});

	it('should not update progress when cleaningInfo resolves to null mappedArea', async () => {
		const selectedAreas = [1];
		const roomMapData = new Map<number, AreaInfo>([[10, { roomId: 10, mapId: 100, roomName: 'Room 1' }]]);
		const roomInfo = new Map<string, SegmentInfo>([]);
		const indexMap = new RoomIndexMap(roomMapData, roomInfo);
		// No mapping for segment 99

		const mockRoborockService = createDefaultMockRoborockService({
			getSupportedAreas: vi.fn().mockReturnValue([]),
			getSupportedAreasIndexMap: vi.fn().mockReturnValue(indexMap),
			getSelectedAreas: vi.fn().mockReturnValue(selectedAreas),
			getProgress: vi.fn().mockReturnValue([]),
			setProgress: vi.fn(),
			getLastActivelyCleaningState: vi.fn().mockReturnValue(true),
			setLastActivelyCleaningState: vi.fn(),
		});

		const platform = asPartial<RoborockMatterbridgePlatform>({
			log: createMockLogger(),
			configManager: createMockConfigManager(),
			roborockService: mockRoborockService,
		});

		vi.mocked(robot.getAttribute).mockReturnValue(selectedAreas);

		const cleaningInfo: CleanInformation = {
			segment_id: 99,
			target_segment_id: INVALID_SEGMENT_ID,
			fan_power: 0,
			water_box_status: 0,
			mop_mode: 0,
		};

		const message: ServiceAreaUpdateMessage = {
			duid: 'test-duid-resolve',
			state: OperationStatusCode.RoomClean,
			cleaningInfo,
			cleaningProcess: { clean_area: 100, clean_time: 60 },
		};

		await handleServiceAreaUpdate(robot, message, platform);

		// Progress should not be set when mapped area is not found
		expect(mockRoborockService?.setProgress).not.toHaveBeenCalled();
	});

	it('should cache message when roomIndexMap is undefined (map not yet available)', async () => {
		const selectedAreas = [1, 2];
		const mockRoborockService = createDefaultMockRoborockService({
			getSupportedAreas: vi.fn().mockReturnValue([]),
			getSupportedAreasIndexMap: vi.fn().mockReturnValue(undefined), // Map not yet available
			getSelectedAreas: vi.fn().mockReturnValue(selectedAreas),
			getProgress: vi.fn().mockReturnValue([]),
			setProgress: vi.fn(),
			getLastActivelyCleaningState: vi.fn().mockReturnValue(false),
			setLastActivelyCleaningState: vi.fn(),
		});

		const platform = asPartial<RoborockMatterbridgePlatform>({
			log: createMockLogger(),
			configManager: createMockConfigManager(),
			roborockService: mockRoborockService,
		});

		vi.mocked(robot.getAttribute).mockReturnValue(selectedAreas);

		const cleaningInfo: CleanInformation = {
			segment_id: 42,
			target_segment_id: INVALID_SEGMENT_ID,
			fan_power: 0,
			water_box_status: 0,
			mop_mode: 0,
		};

		const message: ServiceAreaUpdateMessage = {
			duid: 'test-duid-resolve',
			state: OperationStatusCode.RoomClean,
			cleaningInfo,
			cleaningProcess: { clean_area: 100, clean_time: 60 },
		};

		await handleServiceAreaUpdate(robot, message, platform);

		// Should cache the message for later retry
		expect(mockRoborockService?.setPendingRoomResolution).toHaveBeenCalledWith(robot.device.duid, message);
		// Should not clear since we're caching on failure
		expect(mockRoborockService?.clearPendingRoomResolution).not.toHaveBeenCalled();
	});

	it('should cache message when mappedArea resolves to undefined (stale index)', async () => {
		const selectedAreas = [1, 2];
		const roomMapData = new Map<number, AreaInfo>([[1, { roomId: 10, mapId: 100, roomName: 'Room 1' }]]);
		const roomInfo = new Map<string, SegmentInfo>([['10-100', { areaId: 1, mapId: 100, roomName: 'Room 1' }]]);
		const indexMap = new RoomIndexMap(roomMapData, roomInfo);
		// No mapping for segment 999

		const mockRoborockService = createDefaultMockRoborockService({
			getSupportedAreas: vi.fn().mockReturnValue([]),
			getSupportedAreasIndexMap: vi.fn().mockReturnValue(indexMap),
			getSelectedAreas: vi.fn().mockReturnValue(selectedAreas),
			getProgress: vi.fn().mockReturnValue([]),
			setProgress: vi.fn(),
			getLastActivelyCleaningState: vi.fn().mockReturnValue(false),
			setLastActivelyCleaningState: vi.fn(),
		});

		const platform = asPartial<RoborockMatterbridgePlatform>({
			log: createMockLogger(),
			configManager: createMockConfigManager(),
			roborockService: mockRoborockService,
		});

		vi.mocked(robot.getAttribute).mockReturnValue(selectedAreas);

		const cleaningInfo: CleanInformation = {
			segment_id: 999, // Unmapped segment
			target_segment_id: INVALID_SEGMENT_ID,
			fan_power: 0,
			water_box_status: 0,
			mop_mode: 0,
		};

		const message: ServiceAreaUpdateMessage = {
			duid: 'test-duid-resolve',
			state: OperationStatusCode.RoomClean,
			cleaningInfo,
			cleaningProcess: { clean_area: 100, clean_time: 60 },
		};

		await handleServiceAreaUpdate(robot, message, platform);

		// Should cache the message for later retry
		expect(mockRoborockService?.setPendingRoomResolution).toHaveBeenCalledWith(robot.device.duid, message);
		// Should still write currentArea to null (existing behavior)
		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'currentArea', null, expect.anything());
		// Should not clear since we're caching on failure
		expect(mockRoborockService?.clearPendingRoomResolution).not.toHaveBeenCalled();
	});
});

describe('handleServiceAreaUpdate estimatedEndTime', () => {
	let robot: RoborockVacuumCleaner;

	beforeEach(() => {
		vi.clearAllMocks();
		robot = createMockRobot('test-duid-eta', 100);
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	function createResolvePlatform(
		indexMap: RoomIndexMap,
		estimatedEndTimeEnabled: boolean,
		selectedAreas: number[] = [1],
	): RoborockMatterbridgePlatform {
		const mockRoborockService = createDefaultMockRoborockService({
			getSupportedAreas: vi.fn().mockReturnValue([]),
			getSupportedAreasIndexMap: vi.fn().mockReturnValue(indexMap),
			getSelectedAreas: vi.fn().mockReturnValue(selectedAreas),
			getProgress: vi.fn().mockReturnValue([]),
			setProgress: vi.fn(),
			getLastActivelyCleaningState: vi.fn().mockReturnValue(false),
			setLastActivelyCleaningState: vi.fn(),
		});

		return asPartial<RoborockMatterbridgePlatform>({
			log: createMockLogger(),
			configManager: createMockConfigManager(estimatedEndTimeEnabled),
			roborockService: mockRoborockService,
		});
	}

	it('should publish null estimatedEndTime when config is disabled', async () => {
		const indexMap = createRoomIndexMapForSegment(10, 1);
		const platform = createResolvePlatform(indexMap, false);
		vi.mocked(robot.getAttribute).mockReturnValue([1]);

		const message: ServiceAreaUpdateMessage = {
			duid: 'test-duid-eta',
			state: OperationStatusCode.RoomClean,
			cleaningInfo: {
				segment_id: 10,
				target_segment_id: INVALID_SEGMENT_ID,
				fan_power: 0,
				water_box_status: 0,
				mop_mode: 0,
			},
			cleaningProcess: { clean_area: 100, clean_time: 60, clean_percent: 25 },
		};

		await handleServiceAreaUpdate(robot, message, platform);

		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'currentArea', 1, expect.anything());
		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'estimatedEndTime', null, expect.anything());
	});

	it('should publish computed estimatedEndTime via resolveAreaFromCleaningInfo when config is enabled', async () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2020-01-01T00:00:00Z'));
		const expectedNow = Math.floor(Date.now() / 1000);

		const indexMap = createRoomIndexMapForSegment(10, 1);
		const platform = createResolvePlatform(indexMap, true);
		vi.mocked(robot.getAttribute).mockReturnValue([1]);

		const message: ServiceAreaUpdateMessage = {
			duid: 'test-duid-eta',
			state: OperationStatusCode.RoomClean,
			cleaningInfo: {
				segment_id: 10,
				target_segment_id: INVALID_SEGMENT_ID,
				fan_power: 0,
				water_box_status: 0,
				mop_mode: 0,
			},
			cleaningProcess: { clean_area: 100, clean_time: 60, clean_percent: 25 },
		};

		await handleServiceAreaUpdate(robot, message, platform);

		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'currentArea', 1, expect.anything());
		expect(robot.updateAttribute).toHaveBeenCalledWith(
			ServiceArea.id,
			'estimatedEndTime',
			expectedNow + 180,
			expect.anything(),
		);
	});

	it('should publish computed estimatedEndTime via handleCleaningWithoutInfo for multi-room', async () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2020-01-01T00:00:00Z'));
		const expectedNow = Math.floor(Date.now() / 1000);

		const selectedAreas = [10, 20];
		const mockRoborockService = createDefaultMockRoborockService({
			getSelectedAreas: vi.fn().mockReturnValue(selectedAreas),
			getProgress: vi.fn().mockReturnValue([]),
			setProgress: vi.fn(),
			getLastActivelyCleaningState: vi.fn().mockReturnValue(false),
			setLastActivelyCleaningState: vi.fn(),
		});
		const platform = asPartial<RoborockMatterbridgePlatform>({
			log: createMockLogger(),
			configManager: createMockConfigManager(true),
			roborockService: mockRoborockService,
		});
		vi.mocked(robot.getAttribute).mockReturnValue(selectedAreas);

		const message: ServiceAreaUpdateMessage = {
			duid: 'test-duid-eta',
			state: OperationStatusCode.Cleaning,
			cleaningInfo: undefined,
			cleaningProcess: { clean_area: 100, clean_time: 60, clean_percent: 25 },
		};

		await handleServiceAreaUpdate(robot, message, platform);

		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'currentArea', 10, expect.anything());
		expect(robot.updateAttribute).toHaveBeenCalledWith(
			ServiceArea.id,
			'estimatedEndTime',
			expectedNow + 180,
			expect.anything(),
		);
	});

	it('should publish null estimatedEndTime when clean_percent is 0', async () => {
		const indexMap = createRoomIndexMapForSegment(10, 1);
		const platform = createResolvePlatform(indexMap, true);
		vi.mocked(robot.getAttribute).mockReturnValue([1]);

		const message: ServiceAreaUpdateMessage = {
			duid: 'test-duid-eta',
			state: OperationStatusCode.RoomClean,
			cleaningInfo: {
				segment_id: 10,
				target_segment_id: INVALID_SEGMENT_ID,
				fan_power: 0,
				water_box_status: 0,
				mop_mode: 0,
			},
			cleaningProcess: { clean_area: 100, clean_time: 60, clean_percent: 0 },
		};

		await handleServiceAreaUpdate(robot, message, platform);

		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'currentArea', 1, expect.anything());
		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'estimatedEndTime', null, expect.anything());
	});

	it('should publish null estimatedEndTime when clean_percent is omitted', async () => {
		const indexMap = createRoomIndexMapForSegment(10, 1);
		const platform = createResolvePlatform(indexMap, true);
		vi.mocked(robot.getAttribute).mockReturnValue([1]);

		const message: ServiceAreaUpdateMessage = {
			duid: 'test-duid-eta',
			state: OperationStatusCode.RoomClean,
			cleaningInfo: {
				segment_id: 10,
				target_segment_id: INVALID_SEGMENT_ID,
				fan_power: 0,
				water_box_status: 0,
				mop_mode: 0,
			},
			cleaningProcess: { clean_area: 100, clean_time: 60 },
		};

		await handleServiceAreaUpdate(robot, message, platform);

		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'currentArea', 1, expect.anything());
		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'estimatedEndTime', null, expect.anything());
	});

	it('should clear currentArea and estimatedEndTime when traveling with clean_time 0', async () => {
		const selectedAreas = [10];
		const mockRoborockService = createDefaultMockRoborockService({
			getSelectedAreas: vi.fn().mockReturnValue(selectedAreas),
			getProgress: vi.fn().mockReturnValue([]),
			setProgress: vi.fn(),
			getLastActivelyCleaningState: vi.fn().mockReturnValue(false),
			setLastActivelyCleaningState: vi.fn(),
		});
		const platform = asPartial<RoborockMatterbridgePlatform>({
			log: createMockLogger(),
			configManager: createMockConfigManager(true),
			roborockService: mockRoborockService,
		});
		vi.mocked(robot.getAttribute).mockReturnValue(selectedAreas);

		const message: ServiceAreaUpdateMessage = {
			duid: 'test-duid-eta',
			state: OperationStatusCode.Cleaning,
			cleaningInfo: undefined,
			cleaningProcess: { clean_area: 0, clean_time: 0 },
		};

		await handleServiceAreaUpdate(robot, message, platform);

		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'currentArea', null, expect.anything());
		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'estimatedEndTime', null, expect.anything());
	});

	it('should publish null estimatedEndTime when state is outside CLEANING_STATES', async () => {
		const indexMap = createRoomIndexMapForSegment(10, 1);
		const platform = createResolvePlatform(indexMap, true);
		vi.mocked(robot.getAttribute).mockReturnValue([1]);

		const message: ServiceAreaUpdateMessage = {
			duid: 'test-duid-eta',
			state: OperationStatusCode.Charging,
			cleaningInfo: {
				segment_id: 10,
				target_segment_id: INVALID_SEGMENT_ID,
				fan_power: 0,
				water_box_status: 0,
				mop_mode: 0,
			},
			cleaningProcess: { clean_area: 100, clean_time: 60, clean_percent: 25 },
		};

		await handleServiceAreaUpdate(robot, message, platform);

		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'currentArea', 1, expect.anything());
		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'estimatedEndTime', null, expect.anything());
	});
});

describe('handleActiveMapChanged — operational state guard (Bug 3)', () => {
	let robot: RoborockVacuumCleaner;

	beforeEach(() => {
		vi.clearAllMocks();
	});

	it('should skip updateAttribute when robot is actively running', async () => {
		robot = createMockRobot(
			'test-duid-guard',
			100,
			[new ServiceArea.Area({ areaId: 5, mapId: 100 }) as ServiceArea.Area],
			RvcOperationalState.OperationalState.Running,
		);
		const areas: ServiceArea.Area[] = [new ServiceArea.Area({ areaId: 5, mapId: 100 }) as ServiceArea.Area];
		const platform = createMockPlatform(areas, undefined, false);

		await handleActiveMapChanged(robot, 100, platform);

		expect(robot.updateAttribute).not.toHaveBeenCalled();
		expect(platform.roborockService?.setProgress).not.toHaveBeenCalled();
	});

	it('should skip updateAttribute when robot is paused', async () => {
		robot = createMockRobot(
			'test-duid-guard-paused',
			100,
			[new ServiceArea.Area({ areaId: 5, mapId: 100 }) as ServiceArea.Area],
			RvcOperationalState.OperationalState.Paused,
		);
		const areas: ServiceArea.Area[] = [new ServiceArea.Area({ areaId: 5, mapId: 100 }) as ServiceArea.Area];
		const platform = createMockPlatform(areas, undefined, false);

		await handleActiveMapChanged(robot, 100, platform);

		expect(robot.updateAttribute).not.toHaveBeenCalled();
		expect(platform.roborockService?.setProgress).not.toHaveBeenCalled();
	});

	it('should skip updateAttribute when robot is seeking charger', async () => {
		robot = createMockRobot(
			'test-duid-guard-seeking',
			100,
			[new ServiceArea.Area({ areaId: 5, mapId: 100 }) as ServiceArea.Area],
			RvcOperationalState.OperationalState.SeekingCharger,
		);
		const areas: ServiceArea.Area[] = [new ServiceArea.Area({ areaId: 5, mapId: 100 }) as ServiceArea.Area];
		const platform = createMockPlatform(areas, undefined, false);

		await handleActiveMapChanged(robot, 100, platform);

		expect(robot.updateAttribute).not.toHaveBeenCalled();
		expect(platform.roborockService?.setProgress).not.toHaveBeenCalled();
	});

	it('should allow updateAttribute when robot is docked', async () => {
		robot = createMockRobot(
			'test-duid-guard-docked',
			100,
			[new ServiceArea.Area({ areaId: 5, mapId: 100 }) as ServiceArea.Area],
			RvcOperationalState.OperationalState.Docked,
		);
		const areas: ServiceArea.Area[] = [new ServiceArea.Area({ areaId: 5, mapId: 100 }) as ServiceArea.Area];
		const platform = createMockPlatform(areas, undefined, false);

		await handleActiveMapChanged(robot, 100, platform);

		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'selectedAreas', [5], expect.anything());
		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'currentArea', null, expect.anything());
	});

	it('should allow updateAttribute when robot is stopped', async () => {
		robot = createMockRobot(
			'test-duid-guard-stopped',
			100,
			[new ServiceArea.Area({ areaId: 5, mapId: 100 }) as ServiceArea.Area],
			RvcOperationalState.OperationalState.Stopped,
		);
		const areas: ServiceArea.Area[] = [new ServiceArea.Area({ areaId: 5, mapId: 100 }) as ServiceArea.Area];
		const platform = createMockPlatform(areas, undefined, false);

		await handleActiveMapChanged(robot, 100, platform);

		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'selectedAreas', [5], expect.anything());
		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'currentArea', null, expect.anything());
	});

	it('should allow updateAttribute when robot is in error state', async () => {
		robot = createMockRobot(
			'test-duid-guard-error',
			100,
			[new ServiceArea.Area({ areaId: 5, mapId: 100 }) as ServiceArea.Area],
			RvcOperationalState.OperationalState.Error,
		);
		const areas: ServiceArea.Area[] = [new ServiceArea.Area({ areaId: 5, mapId: 100 }) as ServiceArea.Area];
		const platform = createMockPlatform(areas, undefined, false);

		await handleActiveMapChanged(robot, 100, platform);

		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'selectedAreas', [5], expect.anything());
		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'currentArea', null, expect.anything());
	});

	it('should allow updateAttribute when operationalState is undefined', async () => {
		robot = createMockRobot(
			'test-duid-guard-undefined',
			100,
			[new ServiceArea.Area({ areaId: 5, mapId: 100 }) as ServiceArea.Area],
			undefined,
		);
		const areas: ServiceArea.Area[] = [new ServiceArea.Area({ areaId: 5, mapId: 100 }) as ServiceArea.Area];
		const platform = createMockPlatform(areas, undefined, false);

		await handleActiveMapChanged(robot, 100, platform);

		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'selectedAreas', [5], expect.anything());
		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'currentArea', null, expect.anything());
	});

	it('should still respect Matter supportedAreas filter when guard does not trip (idle case)', async () => {
		robot = createMockRobot(
			'test-duid-guard-matter-filter',
			100,
			[new ServiceArea.Area({ areaId: 5, mapId: 100 }) as ServiceArea.Area],
			RvcOperationalState.OperationalState.Docked,
		);
		const roborockServiceAreas: ServiceArea.Area[] = [
			new ServiceArea.Area({ areaId: 5, mapId: 100 }) as ServiceArea.Area,
			new ServiceArea.Area({ areaId: 6, mapId: 100 }) as ServiceArea.Area,
		];
		const platform = createMockPlatform(roborockServiceAreas, undefined, false);

		await handleActiveMapChanged(robot, 100, platform);

		// Should only set area 5 (which is in Matter supportedAreas), not area 6
		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'selectedAreas', [5], expect.anything());
	});
});

describe('resolveAreaFromCleaningInfo — fallback to getAreaIdV2 (Bug 1)', () => {
	let robot: RoborockVacuumCleaner;

	beforeEach(() => {
		vi.clearAllMocks();
		robot = createMockRobot('test-duid-fallback', 0);
	});

	it('should use composite-key lookup when activeMapId matches existing entry (no regression)', async () => {
		// Composite key "10-100" exists in roomInfo
		const roomMapData = new Map<number, AreaInfo>([[1, { roomId: 10, mapId: 100, roomName: 'Room 1' }]]);
		const roomInfo = new Map<string, SegmentInfo>([['10-100', { areaId: 1, mapId: 100, roomName: 'Room 1' }]]);
		const indexMap = new RoomIndexMap(roomMapData, roomInfo);

		robot = createMockRobot('test-duid-composite', 100); // activeMapId = 100 matches
		const mockRoborockService = createDefaultMockRoborockService({
			getSupportedAreas: vi.fn().mockReturnValue([new ServiceArea.Area({ areaId: 1, mapId: 100 }) as ServiceArea.Area]),
			getSupportedAreasIndexMap: vi.fn().mockReturnValue(indexMap),
			getSelectedAreas: vi.fn().mockReturnValue([1]),
			getProgress: vi.fn().mockReturnValue([]),
			setProgress: vi.fn(),
			getLastActivelyCleaningState: vi.fn().mockReturnValue(false),
			setLastActivelyCleaningState: vi.fn(),
		});

		const platform = asPartial<RoborockMatterbridgePlatform>({
			log: createMockLogger(),
			configManager: createMockConfigManager(),
			roborockService: mockRoborockService,
		});

		vi.mocked(robot.getAttribute).mockReturnValue([1]);

		const message: ServiceAreaUpdateMessage = {
			duid: 'test-duid-composite',
			state: OperationStatusCode.RoomClean,
			cleaningInfo: {
				segment_id: 10,
				target_segment_id: INVALID_SEGMENT_ID,
				fan_power: 0,
				water_box_status: 0,
				mop_mode: 0,
			},
			cleaningProcess: { clean_area: 100, clean_time: 60 },
		};

		await handleServiceAreaUpdate(robot, message, platform);

		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'currentArea', 1, expect.anything());
	});

	it('should fall back to getAreaIdV2 when composite-key lookup misses (Bug 1 fix)', async () => {
		// Composite key "10--1" does not exist (activeMapId = -1)
		// But "10-0" exists under a different mapId, which getAreaIdV2 should find
		const roomMapData = new Map<number, AreaInfo>([[1, { roomId: 10, mapId: 0, roomName: 'Room 1' }]]);
		const roomInfo = new Map<string, SegmentInfo>([['10-0', { areaId: 1, mapId: 0, roomName: 'Room 1' }]]);
		const indexMap = new RoomIndexMap(roomMapData, roomInfo);

		robot = createMockRobot('test-duid-fallback', -1); // activeMapId = -1 (V10/V1 case)
		const mockRoborockService = createDefaultMockRoborockService({
			getSupportedAreas: vi.fn().mockReturnValue([new ServiceArea.Area({ areaId: 1, mapId: 0 }) as ServiceArea.Area]),
			getSupportedAreasIndexMap: vi.fn().mockReturnValue(indexMap),
			getSelectedAreas: vi.fn().mockReturnValue([1]),
			getProgress: vi.fn().mockReturnValue([]),
			setProgress: vi.fn(),
			getLastActivelyCleaningState: vi.fn().mockReturnValue(false),
			setLastActivelyCleaningState: vi.fn(),
		});

		const platform = asPartial<RoborockMatterbridgePlatform>({
			log: createMockLogger(),
			configManager: createMockConfigManager(),
			roborockService: mockRoborockService,
		});

		vi.mocked(robot.getAttribute).mockReturnValue([1]);

		const message: ServiceAreaUpdateMessage = {
			duid: 'test-duid-fallback',
			state: OperationStatusCode.RoomClean,
			cleaningInfo: {
				segment_id: 10,
				target_segment_id: INVALID_SEGMENT_ID,
				fan_power: 0,
				water_box_status: 0,
				mop_mode: 0,
			},
			cleaningProcess: { clean_area: 100, clean_time: 60 },
		};

		await handleServiceAreaUpdate(robot, message, platform);

		// Despite activeMapId=-1 mismatch, fallback should resolve area 1 via getAreaIdV2
		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'currentArea', 1, expect.anything());
	});

	it('should set currentArea to null when both composite and fallback lookups miss', async () => {
		// No entry for roomId 99 under any mapId
		const roomMapData = new Map<number, AreaInfo>([[1, { roomId: 10, mapId: 0, roomName: 'Room 1' }]]);
		const roomInfo = new Map<string, SegmentInfo>([['10-0', { areaId: 1, mapId: 0, roomName: 'Room 1' }]]);
		const indexMap = new RoomIndexMap(roomMapData, roomInfo);

		robot = createMockRobot('test-duid-both-miss', -1);
		const mockRoborockService = createDefaultMockRoborockService({
			getSupportedAreas: vi.fn().mockReturnValue([new ServiceArea.Area({ areaId: 1, mapId: 0 }) as ServiceArea.Area]),
			getSupportedAreasIndexMap: vi.fn().mockReturnValue(indexMap),
			getSelectedAreas: vi.fn().mockReturnValue([1]),
			getProgress: vi.fn().mockReturnValue([]),
			setProgress: vi.fn(),
			getLastActivelyCleaningState: vi.fn().mockReturnValue(false),
			setLastActivelyCleaningState: vi.fn(),
		});

		const platform = asPartial<RoborockMatterbridgePlatform>({
			log: createMockLogger(),
			configManager: createMockConfigManager(),
			roborockService: mockRoborockService,
		});

		vi.mocked(robot.getAttribute).mockReturnValue([1]);

		const message: ServiceAreaUpdateMessage = {
			duid: 'test-duid-both-miss',
			state: OperationStatusCode.RoomClean,
			cleaningInfo: {
				segment_id: 99, // This segment does not exist in the map
				target_segment_id: INVALID_SEGMENT_ID,
				fan_power: 0,
				water_box_status: 0,
				mop_mode: 0,
			},
			cleaningProcess: { clean_area: 100, clean_time: 60 },
		};

		await handleServiceAreaUpdate(robot, message, platform);

		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'currentArea', null, expect.anything());
	});

	it('should preserve existing Pending/Completed progress when using fallback', async () => {
		const selectedAreas = [1, 2];
		const initialProgress: ServiceArea.Progress[] = [
			new ServiceArea.Progress({ areaId: 1, status: ServiceArea.OperationalStatus.Pending }),
			new ServiceArea.Progress({ areaId: 2, status: ServiceArea.OperationalStatus.Pending }),
		];

		const roomMapData = new Map<number, AreaInfo>([
			[1, { roomId: 10, mapId: 0, roomName: 'Room 1' }],
			[2, { roomId: 20, mapId: 0, roomName: 'Room 2' }],
		]);
		const roomInfo = new Map<string, SegmentInfo>([
			['10-0', { areaId: 1, mapId: 0, roomName: 'Room 1' }],
			['20-0', { areaId: 2, mapId: 0, roomName: 'Room 2' }],
		]);
		const indexMap = new RoomIndexMap(roomMapData, roomInfo);

		robot = createMockRobot('test-duid-progress-fallback', -1);
		const mockRoborockService = createDefaultMockRoborockService({
			getSupportedAreas: vi
				.fn()
				.mockReturnValue([
					new ServiceArea.Area({ areaId: 1, mapId: 0 }) as ServiceArea.Area,
					new ServiceArea.Area({ areaId: 2, mapId: 0 }) as ServiceArea.Area,
				]),
			getSupportedAreasIndexMap: vi.fn().mockReturnValue(indexMap),
			getSelectedAreas: vi.fn().mockReturnValue(selectedAreas),
			getProgress: vi.fn().mockReturnValue(initialProgress),
			setProgress: vi.fn(),
			getLastActivelyCleaningState: vi.fn().mockReturnValue(false),
			setLastActivelyCleaningState: vi.fn(),
		});

		const platform = asPartial<RoborockMatterbridgePlatform>({
			log: createMockLogger(),
			configManager: createMockConfigManager(),
			roborockService: mockRoborockService,
		});

		vi.mocked(robot.getAttribute).mockReturnValue(selectedAreas);

		const message: ServiceAreaUpdateMessage = {
			duid: 'test-duid-progress-fallback',
			state: OperationStatusCode.RoomClean,
			cleaningInfo: {
				segment_id: 10,
				target_segment_id: INVALID_SEGMENT_ID,
				fan_power: 0,
				water_box_status: 0,
				mop_mode: 0,
			},
			cleaningProcess: { clean_area: 100, clean_time: 60 },
		};

		await handleServiceAreaUpdate(robot, message, platform);

		// Verify area 1 transitioned to Operating, area 2 remained Pending
		expect(mockRoborockService?.setProgress).toHaveBeenCalledWith(
			robot.device.duid,
			expect.arrayContaining([
				expect.objectContaining({
					areaId: 1,
					status: ServiceArea.OperationalStatus.Operating,
				}),
				expect.objectContaining({
					areaId: 2,
					status: ServiceArea.OperationalStatus.Pending,
				}),
			]),
		);
	});
});

describe('buildProgressUpdate', () => {
	describe('with estimatedTimeForActiveArea', () => {
		it('should create new Pending entry for activeAreaId with estimatedTime=180 when estimatedTimeForActiveArea=180 passed', () => {
			const existing: ServiceArea.Progress[] = [];
			const selectedAreas = [1];
			const activeAreaId = 1;
			const estimatedTimeForActiveArea = 180;

			const result = buildProgressUpdate(existing, selectedAreas, activeAreaId, estimatedTimeForActiveArea);

			expect(result).toHaveLength(1);
			expect(result[0]).toMatchObject({
				areaId: 1,
				status: ServiceArea.OperationalStatus.Operating,
				estimatedTime: 180,
			});
		});

		it('should set estimatedTime=null on new active area entry when estimatedTimeForActiveArea=null', () => {
			const existing: ServiceArea.Progress[] = [];
			const selectedAreas = [1];
			const activeAreaId = 1;
			const estimatedTimeForActiveArea = null;

			const result = buildProgressUpdate(existing, selectedAreas, activeAreaId, estimatedTimeForActiveArea);

			expect(result).toHaveLength(1);
			expect(result[0]).toMatchObject({
				areaId: 1,
				status: ServiceArea.OperationalStatus.Operating,
				estimatedTime: null,
			});
		});

		it('should not set estimatedTime key on new entry for activeAreaId when estimatedTimeForActiveArea is undefined', () => {
			const existing: ServiceArea.Progress[] = [];
			const selectedAreas = [1];
			const activeAreaId = 1;

			const result = buildProgressUpdate(existing, selectedAreas, activeAreaId, undefined);

			expect(result).toHaveLength(1);
			expect(result[0]).toMatchObject({
				areaId: 1,
				status: ServiceArea.OperationalStatus.Operating,
			});
			expect(result[0]).not.toHaveProperty('estimatedTime');
		});
	});

	describe('without estimatedTimeForActiveArea on non-active areas', () => {
		it('should NOT set estimatedTime on new Pending entries for non-active areas', () => {
			const existing: ServiceArea.Progress[] = [];
			const selectedAreas = [1, 2, 3];
			const activeAreaId = 1;
			const estimatedTimeForActiveArea = 180;

			const result = buildProgressUpdate(existing, selectedAreas, activeAreaId, estimatedTimeForActiveArea);

			// Active area (areaId=1) gets estimatedTime
			const activeEntry = result.find((p) => p.areaId === 1);
			expect(activeEntry).toMatchObject({
				areaId: 1,
				status: ServiceArea.OperationalStatus.Operating,
				estimatedTime: 180,
			});

			// Non-active areas (areaId=2,3) should NOT have estimatedTime property
			const nonActiveEntry2 = result.find((p) => p.areaId === 2);
			const nonActiveEntry3 = result.find((p) => p.areaId === 3);
			expect(nonActiveEntry2).toMatchObject({
				areaId: 2,
				status: ServiceArea.OperationalStatus.Pending,
			});
			expect(nonActiveEntry2).not.toHaveProperty('estimatedTime');
			expect(nonActiveEntry3).toMatchObject({
				areaId: 3,
				status: ServiceArea.OperationalStatus.Pending,
			});
			expect(nonActiveEntry3).not.toHaveProperty('estimatedTime');
		});
	});

	describe('existing entry preservation', () => {
		it('should NOT overwrite estimatedTime on existing Progress entry when called again', () => {
			// First call creates entry with estimatedTime: 180
			const existing: ServiceArea.Progress[] = [
				new ServiceArea.Progress({
					areaId: 1,
					status: ServiceArea.OperationalStatus.Pending,
					estimatedTime: 180,
				}),
			];
			const selectedAreas = [1];
			const activeAreaId = 1;
			// Second call with different value
			const newEstimatedTime = 200;

			const result = buildProgressUpdate(existing, selectedAreas, activeAreaId, newEstimatedTime);

			// Should preserve original estimatedTime (180), not update to 200
			expect(result).toHaveLength(1);
			expect(result[0]).toMatchObject({
				areaId: 1,
				estimatedTime: 180,
			});
		});

		it('should preserve estimatedTime when existing entry transitions from Pending to Operating', () => {
			const existing: ServiceArea.Progress[] = [
				new ServiceArea.Progress({
					areaId: 1,
					status: ServiceArea.OperationalStatus.Pending,
					estimatedTime: 120,
				}),
			];
			const selectedAreas = [1];
			const activeAreaId = 1; // Transitioning to Operating
			const newEstimatedTime = 150; // Different value passed

			const result = buildProgressUpdate(existing, selectedAreas, activeAreaId, newEstimatedTime);

			// Status should change to Operating, but estimatedTime should remain unchanged
			expect(result).toHaveLength(1);
			expect(result[0]).toMatchObject({
				areaId: 1,
				status: ServiceArea.OperationalStatus.Operating,
				estimatedTime: 120,
			});
		});
	});

	describe('status transitions', () => {
		it('should set new entry status to Pending and activeAreaId to Operating', () => {
			const existing: ServiceArea.Progress[] = [];
			const selectedAreas = [1, 2];
			const activeAreaId = 1;

			const result = buildProgressUpdate(existing, selectedAreas, activeAreaId, null);

			expect(result.find((p) => p.areaId === 1)).toMatchObject({
				status: ServiceArea.OperationalStatus.Operating,
			});
			expect(result.find((p) => p.areaId === 2)).toMatchObject({
				status: ServiceArea.OperationalStatus.Pending,
			});
		});

		it('should transition previously Operating area to Completed when activeAreaId changes', () => {
			const existing: ServiceArea.Progress[] = [
				new ServiceArea.Progress({ areaId: 1, status: ServiceArea.OperationalStatus.Operating }),
				new ServiceArea.Progress({ areaId: 2, status: ServiceArea.OperationalStatus.Pending }),
			];
			const selectedAreas = [1, 2];
			const newActiveAreaId = 2; // Switching active area

			const result = buildProgressUpdate(existing, selectedAreas, newActiveAreaId, null);

			expect(result.find((p) => p.areaId === 1)).toMatchObject({
				status: ServiceArea.OperationalStatus.Completed,
			});
			expect(result.find((p) => p.areaId === 2)).toMatchObject({
				status: ServiceArea.OperationalStatus.Operating,
			});
		});

		it('should handle activeAreaId=null by leaving all entries unchanged in status', () => {
			const existing: ServiceArea.Progress[] = [
				new ServiceArea.Progress({ areaId: 1, status: ServiceArea.OperationalStatus.Pending }),
				new ServiceArea.Progress({ areaId: 2, status: ServiceArea.OperationalStatus.Operating }),
			];
			const selectedAreas = [1, 2];

			const result = buildProgressUpdate(existing, selectedAreas, null, null);

			// Status should remain unchanged when activeAreaId is null
			expect(result.find((p) => p.areaId === 1)).toMatchObject({
				status: ServiceArea.OperationalStatus.Pending,
			});
			expect(result.find((p) => p.areaId === 2)).toMatchObject({
				status: ServiceArea.OperationalStatus.Operating,
			});
		});
	});

	describe('selectedAreas filtering', () => {
		it('should remove entries not in selectedAreas', () => {
			const existing: ServiceArea.Progress[] = [
				new ServiceArea.Progress({ areaId: 1, status: ServiceArea.OperationalStatus.Operating }),
				new ServiceArea.Progress({ areaId: 2, status: ServiceArea.OperationalStatus.Pending }),
			];
			const selectedAreas = [1]; // Only area 1 is selected

			const result = buildProgressUpdate(existing, selectedAreas, 1, null);

			expect(result).toHaveLength(1);
			expect(result[0]).toMatchObject({ areaId: 1 });
		});

		it('should add new entries for selectedAreas not in existing', () => {
			const existing: ServiceArea.Progress[] = [
				new ServiceArea.Progress({ areaId: 1, status: ServiceArea.OperationalStatus.Operating }),
			];
			const selectedAreas = [1, 2, 3]; // Adding 2 and 3

			const result = buildProgressUpdate(existing, selectedAreas, 1, null);

			expect(result).toHaveLength(3);
			expect(result.map((p) => p.areaId).sort()).toEqual([1, 2, 3]);
		});
	});

	describe('call-site integration with shouldPublishEstimatedEndTime gate', () => {
		it('should be called with estimatedTimeForActiveArea=null when estimatedEndTimeDisabled', () => {
			// This test documents the expected behavior at the call site
			// When configManager.isEstimatedEndTimeEnabled = false,
			// the caller should pass estimatedTimeForActiveArea = null
			const existing: ServiceArea.Progress[] = [];
			const selectedAreas = [1];
			const activeAreaId = 1;

			// Simulating disabled config: caller passes null
			const result = buildProgressUpdate(existing, selectedAreas, activeAreaId, null);

			// Entry should have estimatedTime: null
			expect(result[0]).toMatchObject({
				estimatedTime: null,
			});
		});

		it('should be called with estimatedTimeForActiveArea=computed value when estimatedEndTimeEnabled', () => {
			// This test documents the expected behavior at the call site
			// When configManager.isEstimatedEndTimeEnabled = true,
			// the caller should pass the value from computeAreaEstimatedTime()
			const existing: ServiceArea.Progress[] = [];
			const selectedAreas = [1];
			const activeAreaId = 1;
			const computedEstimatedTime = 180; // From computeAreaEstimatedTime(60, 25)

			// Simulating enabled config: caller passes computed value
			const result = buildProgressUpdate(existing, selectedAreas, activeAreaId, computedEstimatedTime);

			// Entry should have estimatedTime: 180
			expect(result[0]).toMatchObject({
				estimatedTime: 180,
			});
		});
	});
});

describe('resolveAreaFromCleaningInfo — V1 fallback when cleaningInfo is absent', () => {
	let robot: RoborockVacuumCleaner;

	beforeEach(() => {
		vi.clearAllMocks();
		robot = createMockRobot('test-duid-v1', 0);
	});

	it('should resolve currentArea from cached segment when V1 device has no cleaningInfo and cache is fresh', async () => {
		// Arrange
		const indexMap = createRoomIndexMapForSegment(42, 5, 0);
		const mockRoborockService = createDefaultMockRoborockService({
			getSupportedAreas: vi.fn().mockReturnValue([new ServiceArea.Area({ areaId: 5, mapId: 0 }) as ServiceArea.Area]),
			getSupportedAreasIndexMap: vi.fn().mockReturnValue(indexMap),
			getSelectedAreas: vi.fn().mockReturnValue([5, 6, 7]), // Multi-room realistic scenario (includes resolved area 5)
			getProgress: vi.fn().mockReturnValue([]),
			setProgress: vi.fn(),
			getLastActivelyCleaningState: vi.fn().mockReturnValue(false),
			setLastActivelyCleaningState: vi.fn(),
			getV1ResolvedSegment: vi.fn().mockReturnValue(42), // Cache hit with segmentId 42
			requestV1MapRefresh: vi.fn(),
		});

		const platform = asPartial<RoborockMatterbridgePlatform>({
			log: createMockLogger(),
			configManager: createMockConfigManager(),
			roborockService: mockRoborockService,
		});

		// Create robot with V1 protocol
		const robotV1 = asPartial<RoborockVacuumCleaner>({
			device: asPartial<Device>({ duid: 'test-duid-v1', pv: ProtocolVersion.V1 }),
			homeInFo: asPartial<HomeEntity>({ activeMapId: 0 }),
			updateAttribute: vi.fn().mockResolvedValue(undefined),
			getAttribute: vi.fn().mockReturnValue(undefined),
		});

		const message: ServiceAreaUpdateMessage = {
			duid: 'test-duid-v1',
			state: OperationStatusCode.Cleaning, // A CLEANING_STATE
			cleaningInfo: undefined, // Absent
			cleaningProcess: { clean_area: 100, clean_time: 60 }, // Non-zero required by line 211
		};

		// Act
		await handleServiceAreaUpdate(robotV1, message, platform);

		// Assert — getSupportedAreasIndexMap should be called first
		expect(mockRoborockService.getSupportedAreasIndexMap).toHaveBeenCalledWith('test-duid-v1');
		// getV1ResolvedSegment should be called to check cache
		expect(mockRoborockService.getV1ResolvedSegment).toHaveBeenCalledWith('test-duid-v1');
		// Refresh should NOT be called because cache is fresh
		expect(mockRoborockService.requestV1MapRefresh).not.toHaveBeenCalled();
		// updateAttribute should have been called with currentArea = 5 (resolved from segment)
		expect(
			vi.mocked(robotV1.updateAttribute).mock.calls.some((call) => call[1] === 'currentArea' && call[2] === 5),
		).toBe(true);
		// selectedAreas should remain [5, 6, 7] (not empty)
		expect(
			vi
				.mocked(robotV1.updateAttribute)
				.mock.calls.some(
					(call) => call[1] === 'selectedAreas' && JSON.stringify(call[2]) === JSON.stringify([5, 6, 7]),
				),
		).toBe(true);
	});

	it('should call requestV1MapRefresh when V1 device has no cleaningInfo and cache is empty', async () => {
		// Arrange
		const indexMap = createRoomIndexMapForSegment(42, 5, 0);
		const mockRoborockService = createDefaultMockRoborockService({
			getSupportedAreas: vi.fn().mockReturnValue([new ServiceArea.Area({ areaId: 5, mapId: 0 }) as ServiceArea.Area]),
			getSupportedAreasIndexMap: vi.fn().mockReturnValue(indexMap),
			getSelectedAreas: vi.fn().mockReturnValue([5, 6, 7]), // Multi-room realistic scenario
			getProgress: vi.fn().mockReturnValue([]),
			setProgress: vi.fn(),
			getLastActivelyCleaningState: vi.fn().mockReturnValue(false),
			setLastActivelyCleaningState: vi.fn(),
			getV1ResolvedSegment: vi.fn().mockReturnValue(undefined), // Cache miss
			requestV1MapRefresh: vi.fn(),
		});

		const platform = asPartial<RoborockMatterbridgePlatform>({
			log: createMockLogger(),
			configManager: createMockConfigManager(),
			roborockService: mockRoborockService,
		});

		// Create robot with V1 protocol
		const robotV1 = asPartial<RoborockVacuumCleaner>({
			device: asPartial<Device>({ duid: 'test-duid-v1-empty', pv: ProtocolVersion.V1 }),
			homeInFo: asPartial<HomeEntity>({ activeMapId: 0 }),
			updateAttribute: vi.fn().mockResolvedValue(undefined),
			getAttribute: vi.fn().mockReturnValue(undefined),
		});

		const message: ServiceAreaUpdateMessage = {
			duid: 'test-duid-v1-empty',
			state: OperationStatusCode.Cleaning, // A CLEANING_STATE
			cleaningInfo: undefined, // Absent
			cleaningProcess: { clean_area: 100, clean_time: 60 }, // Non-zero required by line 211
		};

		// Act
		await handleServiceAreaUpdate(robotV1, message, platform);

		// Assert — getV1ResolvedSegment should be called and return undefined (cache miss)
		expect(mockRoborockService.getV1ResolvedSegment).toHaveBeenCalledWith('test-duid-v1-empty');
		// Refresh should be called to populate the cache for next tick
		expect(mockRoborockService.requestV1MapRefresh).toHaveBeenCalledWith('test-duid-v1-empty');
		// currentArea should fall back to selectedAreas[0] (5) when cache is empty but clean_time > 0
		expect(
			vi.mocked(robotV1.updateAttribute).mock.calls.some((call) => call[1] === 'currentArea' && call[2] === 5),
		).toBe(true);
	});

	it('should NOT call requestV1MapRefresh when V1 device has valid cleaningInfo (regression guard)', async () => {
		// Arrange
		const indexMap = createRoomIndexMapForSegment(42, 5, 0);
		const mockRoborockService = createDefaultMockRoborockService({
			getSupportedAreas: vi.fn().mockReturnValue([new ServiceArea.Area({ areaId: 5, mapId: 0 }) as ServiceArea.Area]),
			getSupportedAreasIndexMap: vi.fn().mockReturnValue(indexMap),
			getSelectedAreas: vi.fn().mockReturnValue([5]),
			getProgress: vi.fn().mockReturnValue([]),
			setProgress: vi.fn(),
			getLastActivelyCleaningState: vi.fn().mockReturnValue(false),
			setLastActivelyCleaningState: vi.fn(),
			getV1ResolvedSegment: vi.fn(), // Should not be called
			requestV1MapRefresh: vi.fn(),
		});

		const platform = asPartial<RoborockMatterbridgePlatform>({
			log: createMockLogger(),
			configManager: createMockConfigManager(),
			roborockService: mockRoborockService,
		});

		robot.device.pv = ProtocolVersion.V1;
		const message: ServiceAreaUpdateMessage = {
			duid: 'test-duid-v1',
			state: OperationStatusCode.RoomClean,
			cleaningInfo: {
				segment_id: 42,
				target_segment_id: INVALID_SEGMENT_ID,
				fan_power: 0,
				water_box_status: 0,
				mop_mode: 0,
			},
			cleaningProcess: { clean_area: 100, clean_time: 60 },
		};

		// Act
		await handleServiceAreaUpdate(robot, message, platform);

		// Assert — V1 fallback should be completely skipped when cleaningInfo is present
		expect(mockRoborockService.getV1ResolvedSegment).not.toHaveBeenCalled();
		expect(mockRoborockService.requestV1MapRefresh).not.toHaveBeenCalled();
		// Normal path should execute (area resolved from cleaningInfo)
		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'currentArea', 5, expect.anything());
	});

	it('should NOT call V1 fallback when device is not V1 (protocol gate)', async () => {
		// Arrange
		const indexMap = createRoomIndexMapForSegment(42, 5, 0);
		const mockRoborockService = createDefaultMockRoborockService({
			getSupportedAreas: vi.fn().mockReturnValue([new ServiceArea.Area({ areaId: 5, mapId: 0 }) as ServiceArea.Area]),
			getSupportedAreasIndexMap: vi.fn().mockReturnValue(indexMap),
			getSelectedAreas: vi.fn().mockReturnValue([5, 6, 7]), // Multi-room realistic scenario
			getProgress: vi.fn().mockReturnValue([]),
			setProgress: vi.fn(),
			getLastActivelyCleaningState: vi.fn().mockReturnValue(false),
			setLastActivelyCleaningState: vi.fn(),
			getV1ResolvedSegment: vi.fn(),
			requestV1MapRefresh: vi.fn(),
		});

		const platform = asPartial<RoborockMatterbridgePlatform>({
			log: createMockLogger(),
			configManager: createMockConfigManager(),
			roborockService: mockRoborockService,
		});

		// Create robot with B01 protocol (not V1)
		const robotB01 = asPartial<RoborockVacuumCleaner>({
			device: asPartial<Device>({
				duid: 'test-duid-b01',
				pv: ProtocolVersion.B01,
				specs: asPartial<any>({
					model: DeviceModel.Q7,
				}),
			}),
			homeInFo: asPartial<HomeEntity>({ activeMapId: 0 }),
			updateAttribute: vi.fn().mockResolvedValue(undefined),
			getAttribute: vi.fn().mockReturnValue(undefined),
		});

		const message: ServiceAreaUpdateMessage = {
			duid: 'test-duid-b01',
			state: OperationStatusCode.Cleaning, // A CLEANING_STATE
			cleaningInfo: undefined, // Absent
			cleaningProcess: { clean_area: 100, clean_time: 60 }, // Non-zero values required
		};

		// Act
		await handleServiceAreaUpdate(robotB01, message, platform);

		// Assert — V1 fallback should not be called for non-V1 devices
		expect(mockRoborockService.getV1ResolvedSegment).not.toHaveBeenCalled();
		expect(mockRoborockService.requestV1MapRefresh).not.toHaveBeenCalled();
		// Non-V1 multi-room clean with clean_time > 0 should fall back to pinning currentArea to selectedAreas[0]
		expect(
			vi.mocked(robotB01.updateAttribute).mock.calls.some((call) => call[1] === 'currentArea' && call[2] === 5),
		).toBe(true);
	});

	it('should set currentArea to null when segment maps to no area (unmapped segment)', async () => {
		// Arrange
		const indexMap = createRoomIndexMapForSegment(42, 5, 0);
		const mockRoborockService = createDefaultMockRoborockService({
			getSupportedAreas: vi.fn().mockReturnValue([new ServiceArea.Area({ areaId: 5, mapId: 0 }) as ServiceArea.Area]),
			getSupportedAreasIndexMap: vi.fn().mockReturnValue(indexMap),
			getSelectedAreas: vi.fn().mockReturnValue([5, 6, 7]), // Multi-room realistic scenario
			getProgress: vi.fn().mockReturnValue([]),
			setProgress: vi.fn(),
			getLastActivelyCleaningState: vi.fn().mockReturnValue(false),
			setLastActivelyCleaningState: vi.fn(),
			getV1ResolvedSegment: vi.fn().mockReturnValue(999), // Unmapped segment ID
			requestV1MapRefresh: vi.fn(),
		});

		const platform = asPartial<RoborockMatterbridgePlatform>({
			log: createMockLogger(),
			configManager: createMockConfigManager(),
			roborockService: mockRoborockService,
		});

		// Create robot with V1 protocol
		const robotV1 = asPartial<RoborockVacuumCleaner>({
			device: asPartial<Device>({ duid: 'test-duid-v1-unmapped', pv: ProtocolVersion.V1 }),
			homeInFo: asPartial<HomeEntity>({ activeMapId: 0 }),
			updateAttribute: vi.fn().mockResolvedValue(undefined),
			getAttribute: vi.fn().mockReturnValue(undefined),
		});

		const message: ServiceAreaUpdateMessage = {
			duid: 'test-duid-v1-unmapped',
			state: OperationStatusCode.Cleaning, // A CLEANING_STATE
			cleaningInfo: undefined,
			cleaningProcess: { clean_area: 100, clean_time: 60 }, // Non-zero required by line 211
		};

		// Act
		await handleServiceAreaUpdate(robotV1, message, platform);

		// Assert — unmapped segment (999) does not map to any area via roomIndexMap (which only has segment 42), so resolved area is null
		// When V1 resolution returns null and clean_time > 0, fallback to pin-to-first-area (selectedAreas[0] = 5)
		expect(
			vi.mocked(robotV1.updateAttribute).mock.calls.some((call) => call[1] === 'currentArea' && call[2] === 5),
		).toBe(true);
		// Refresh should NOT be called because we got a valid (but unmapped) segment from cache
		expect(mockRoborockService.requestV1MapRefresh).not.toHaveBeenCalled();
	});

	it('should resolve real current room when V1 device has multi-room selection and fresh segment cache (bug fix)', async () => {
		// Arrange — This is the regression test for the bug fix: V1 devices with multi-room selection
		// should resolve currentArea from the cached segment, not pin to selectedAreas[0]
		const indexMap = createRoomIndexMapForSegment(42, 2, 0); // Segment 42 maps to areaId 2
		const mockRoborockService = createDefaultMockRoborockService({
			getSupportedAreas: vi.fn().mockReturnValue([new ServiceArea.Area({ areaId: 2, mapId: 0 }) as ServiceArea.Area]),
			getSupportedAreasIndexMap: vi.fn().mockReturnValue(indexMap),
			getSelectedAreas: vi.fn().mockReturnValue([0, 1, 2]), // Multi-room: Living Room (0) first, but robot is in room 2
			getProgress: vi.fn().mockReturnValue([]),
			setProgress: vi.fn(),
			getLastActivelyCleaningState: vi.fn().mockReturnValue(false),
			setLastActivelyCleaningState: vi.fn(),
			getV1ResolvedSegment: vi.fn().mockReturnValue(42), // Cache hit with segment 42 → areaId 2
			requestV1MapRefresh: vi.fn(),
		});

		const platform = asPartial<RoborockMatterbridgePlatform>({
			log: createMockLogger(),
			configManager: createMockConfigManager(),
			roborockService: mockRoborockService,
		});

		// Create robot with V1 protocol
		const robotV1 = asPartial<RoborockVacuumCleaner>({
			device: asPartial<Device>({ duid: 'test-duid-v1-bug-fix', pv: ProtocolVersion.V1 }),
			homeInFo: asPartial<HomeEntity>({ activeMapId: 0 }),
			updateAttribute: vi.fn().mockResolvedValue(undefined),
			getAttribute: vi.fn().mockReturnValue(undefined),
		});

		const message: ServiceAreaUpdateMessage = {
			duid: 'test-duid-v1-bug-fix',
			state: OperationStatusCode.Cleaning,
			cleaningInfo: undefined, // Absent (V1 fallback path)
			cleaningProcess: { clean_area: 100, clean_time: 600 }, // Actively cleaning
		};

		// Act
		await handleServiceAreaUpdate(robotV1, message, platform);

		// Assert — currentArea should be 2 (resolved from segment 42), NOT 0 (first of selectedAreas)
		// This is the bug fix: previously it would always pin to selectedAreas[0] = 0
		expect(
			vi.mocked(robotV1.updateAttribute).mock.calls.some((call) => call[1] === 'currentArea' && call[2] === 2),
		).toBe(true);
		expect(
			vi.mocked(robotV1.updateAttribute).mock.calls.some((call) => call[1] === 'currentArea' && call[2] === 0),
		).toBe(false);
		// Refresh should NOT be called because cache is fresh
		expect(mockRoborockService.requestV1MapRefresh).not.toHaveBeenCalled();
	});

	it('should fallback to pin-first-area when V1 device has multi-room selection but cache is empty', async () => {
		// Arrange — V1 device with multi-room, but segment cache is empty (cache miss)
		const indexMap = createRoomIndexMapForSegment(42, 2, 0);
		const mockRoborockService = createDefaultMockRoborockService({
			getSupportedAreas: vi.fn().mockReturnValue([new ServiceArea.Area({ areaId: 2, mapId: 0 }) as ServiceArea.Area]),
			getSupportedAreasIndexMap: vi.fn().mockReturnValue(indexMap),
			getSelectedAreas: vi.fn().mockReturnValue([0, 1, 2]),
			getProgress: vi.fn().mockReturnValue([]),
			setProgress: vi.fn(),
			getLastActivelyCleaningState: vi.fn().mockReturnValue(false),
			setLastActivelyCleaningState: vi.fn(),
			getV1ResolvedSegment: vi.fn().mockReturnValue(undefined), // Cache miss
			requestV1MapRefresh: vi.fn(),
		});

		const platform = asPartial<RoborockMatterbridgePlatform>({
			log: createMockLogger(),
			configManager: createMockConfigManager(),
			roborockService: mockRoborockService,
		});

		const robotV1 = asPartial<RoborockVacuumCleaner>({
			device: asPartial<Device>({ duid: 'test-duid-v1-cache-miss', pv: ProtocolVersion.V1 }),
			homeInFo: asPartial<HomeEntity>({ activeMapId: 0 }),
			updateAttribute: vi.fn().mockResolvedValue(undefined),
			getAttribute: vi.fn().mockReturnValue(undefined),
		});

		const message: ServiceAreaUpdateMessage = {
			duid: 'test-duid-v1-cache-miss',
			state: OperationStatusCode.Cleaning,
			cleaningInfo: undefined,
			cleaningProcess: { clean_area: 100, clean_time: 600 },
		};

		// Act
		await handleServiceAreaUpdate(robotV1, message, platform);

		// Assert — currentArea should fall back to selectedAreas[0] = 0
		expect(
			vi.mocked(robotV1.updateAttribute).mock.calls.some((call) => call[1] === 'currentArea' && call[2] === 0),
		).toBe(true);
		// requestV1MapRefresh should be triggered to populate cache for next tick
		expect(mockRoborockService.requestV1MapRefresh).toHaveBeenCalledWith('test-duid-v1-cache-miss');
	});

	it('should fallback to pin-first-area when resolved segment maps outside selectedAreas', async () => {
		// Arrange — V1 device with multi-room selection, but resolved segment maps to an area NOT in selectedAreas
		// (e.g. the segment maps to a room from a different map)
		const indexMap = createRoomIndexMapForSegment(42, 9, 0); // Segment 42 maps to areaId 9
		const mockRoborockService = createDefaultMockRoborockService({
			getSupportedAreas: vi.fn().mockReturnValue([new ServiceArea.Area({ areaId: 9, mapId: 0 }) as ServiceArea.Area]),
			getSupportedAreasIndexMap: vi.fn().mockReturnValue(indexMap),
			getSelectedAreas: vi.fn().mockReturnValue([0, 1, 2]), // areaId 9 is NOT in this list
			getProgress: vi.fn().mockReturnValue([]),
			setProgress: vi.fn(),
			getLastActivelyCleaningState: vi.fn().mockReturnValue(false),
			setLastActivelyCleaningState: vi.fn(),
			getV1ResolvedSegment: vi.fn().mockReturnValue(42), // Cache hit, but segment maps outside selectedAreas
			requestV1MapRefresh: vi.fn(),
		});

		const platform = asPartial<RoborockMatterbridgePlatform>({
			log: createMockLogger(),
			configManager: createMockConfigManager(),
			roborockService: mockRoborockService,
		});

		const robotV1 = asPartial<RoborockVacuumCleaner>({
			device: asPartial<Device>({ duid: 'test-duid-v1-outside', pv: ProtocolVersion.V1 }),
			homeInFo: asPartial<HomeEntity>({ activeMapId: 0 }),
			updateAttribute: vi.fn().mockResolvedValue(undefined),
			getAttribute: vi.fn().mockReturnValue(undefined),
		});

		const message: ServiceAreaUpdateMessage = {
			duid: 'test-duid-v1-outside',
			state: OperationStatusCode.Cleaning,
			cleaningInfo: undefined,
			cleaningProcess: { clean_area: 100, clean_time: 600 },
		};

		// Act
		await handleServiceAreaUpdate(robotV1, message, platform);

		// Assert — currentArea should fall back to selectedAreas[0] = 0 (safety guard)
		expect(
			vi.mocked(robotV1.updateAttribute).mock.calls.some((call) => call[1] === 'currentArea' && call[2] === 0),
		).toBe(true);
		// Refresh should NOT be called (segment cache was fresh, just outside selectedAreas)
		expect(mockRoborockService.requestV1MapRefresh).not.toHaveBeenCalled();
	});

	it('should pin-to-first-area for non-V1 multi-room clean (no regression)', async () => {
		// Arrange — Non-V1 protocol device with multi-room selection
		// Should maintain existing behavior: pin currentArea to selectedAreas[0]
		const indexMap = createRoomIndexMapForSegment(42, 5, 0);
		const mockRoborockService = createDefaultMockRoborockService({
			getSupportedAreas: vi.fn().mockReturnValue([new ServiceArea.Area({ areaId: 5, mapId: 0 }) as ServiceArea.Area]),
			getSupportedAreasIndexMap: vi.fn().mockReturnValue(indexMap),
			getSelectedAreas: vi.fn().mockReturnValue([5, 6, 7]),
			getProgress: vi.fn().mockReturnValue([]),
			setProgress: vi.fn(),
			getLastActivelyCleaningState: vi.fn().mockReturnValue(false),
			setLastActivelyCleaningState: vi.fn(),
			getV1ResolvedSegment: vi.fn(),
			requestV1MapRefresh: vi.fn(),
		});

		const platform = asPartial<RoborockMatterbridgePlatform>({
			log: createMockLogger(),
			configManager: createMockConfigManager(),
			roborockService: mockRoborockService,
		});

		const robotL01 = asPartial<RoborockVacuumCleaner>({
			device: asPartial<Device>({ duid: 'test-duid-l01', pv: ProtocolVersion.L01 }), // Non-V1
			homeInFo: asPartial<HomeEntity>({ activeMapId: 0 }),
			updateAttribute: vi.fn().mockResolvedValue(undefined),
			getAttribute: vi.fn().mockReturnValue(undefined),
		});

		const message: ServiceAreaUpdateMessage = {
			duid: 'test-duid-l01',
			state: OperationStatusCode.Cleaning,
			cleaningInfo: undefined,
			cleaningProcess: { clean_area: 100, clean_time: 600 },
		};

		// Act
		await handleServiceAreaUpdate(robotL01, message, platform);

		// Assert — Non-V1 should pin to selectedAreas[0] = 5 (existing behavior preserved)
		expect(
			vi.mocked(robotL01.updateAttribute).mock.calls.some((call) => call[1] === 'currentArea' && call[2] === 5),
		).toBe(true);
		// V1 resolution mechanisms should NOT be called for non-V1 protocols
		expect(mockRoborockService.getV1ResolvedSegment).not.toHaveBeenCalled();
		expect(mockRoborockService.requestV1MapRefresh).not.toHaveBeenCalled();
	});

	it('should immediately pin single selected area without V1 resolution', async () => {
		// Arrange — Single selected area (unambiguous, no need for V1 segment resolution)
		const indexMap = createRoomIndexMapForSegment(42, 5, 0);
		const mockRoborockService = createDefaultMockRoborockService({
			getSupportedAreas: vi.fn().mockReturnValue([new ServiceArea.Area({ areaId: 5, mapId: 0 }) as ServiceArea.Area]),
			getSupportedAreasIndexMap: vi.fn().mockReturnValue(indexMap),
			getSelectedAreas: vi.fn().mockReturnValue([5]), // Single area
			getProgress: vi.fn().mockReturnValue([]),
			setProgress: vi.fn(),
			getLastActivelyCleaningState: vi.fn().mockReturnValue(false),
			setLastActivelyCleaningState: vi.fn(),
			getV1ResolvedSegment: vi.fn(),
			requestV1MapRefresh: vi.fn(),
		});

		const platform = asPartial<RoborockMatterbridgePlatform>({
			log: createMockLogger(),
			configManager: createMockConfigManager(),
			roborockService: mockRoborockService,
		});

		const robotV1 = asPartial<RoborockVacuumCleaner>({
			device: asPartial<Device>({ duid: 'test-duid-v1-single', pv: ProtocolVersion.V1 }),
			homeInFo: asPartial<HomeEntity>({ activeMapId: 0 }),
			updateAttribute: vi.fn().mockResolvedValue(undefined),
			getAttribute: vi.fn().mockReturnValue(undefined),
		});

		const message: ServiceAreaUpdateMessage = {
			duid: 'test-duid-v1-single',
			state: OperationStatusCode.Cleaning,
			cleaningInfo: undefined,
			cleaningProcess: { clean_area: 100, clean_time: 60 },
		};

		// Act
		await handleServiceAreaUpdate(robotV1, message, platform);

		// Assert — currentArea should be pinned to the only area (5)
		expect(
			vi.mocked(robotV1.updateAttribute).mock.calls.some((call) => call[1] === 'currentArea' && call[2] === 5),
		).toBe(true);
		// V1 resolution should NOT be called for single-area clean
		expect(mockRoborockService.getV1ResolvedSegment).not.toHaveBeenCalled();
		expect(mockRoborockService.requestV1MapRefresh).not.toHaveBeenCalled();
	});

	it('should handle zero selected areas with null currentArea and empty selectedAreas', async () => {
		// Arrange — Zero selected areas (e.g., edge case or state inconsistency)
		const indexMap = createRoomIndexMapForSegment(42, 5, 0);
		const mockRoborockService = createDefaultMockRoborockService({
			getSupportedAreas: vi.fn().mockReturnValue([new ServiceArea.Area({ areaId: 5, mapId: 0 }) as ServiceArea.Area]),
			getSupportedAreasIndexMap: vi.fn().mockReturnValue(indexMap),
			getSelectedAreas: vi.fn().mockReturnValue([]), // Zero areas
			getProgress: vi.fn().mockReturnValue([]),
			setProgress: vi.fn(),
			getLastActivelyCleaningState: vi.fn().mockReturnValue(false),
			setLastActivelyCleaningState: vi.fn(),
			getV1ResolvedSegment: vi.fn(),
			requestV1MapRefresh: vi.fn(),
		});

		const platform = asPartial<RoborockMatterbridgePlatform>({
			log: createMockLogger(),
			configManager: createMockConfigManager(),
			roborockService: mockRoborockService,
		});

		const robotV1 = asPartial<RoborockVacuumCleaner>({
			device: asPartial<Device>({ duid: 'test-duid-v1-zero', pv: ProtocolVersion.V1 }),
			homeInFo: asPartial<HomeEntity>({ activeMapId: 0 }),
			updateAttribute: vi.fn().mockResolvedValue(undefined),
			getAttribute: vi.fn().mockReturnValue(undefined),
		});

		const message: ServiceAreaUpdateMessage = {
			duid: 'test-duid-v1-zero',
			state: OperationStatusCode.Cleaning,
			cleaningInfo: undefined,
			cleaningProcess: { clean_area: 100, clean_time: 60 },
		};

		// Act
		await handleServiceAreaUpdate(robotV1, message, platform);

		// Assert — currentArea should be null and selectedAreas should be empty
		expect(
			vi.mocked(robotV1.updateAttribute).mock.calls.some((call) => call[1] === 'currentArea' && call[2] === null),
		).toBe(true);
		expect(
			vi
				.mocked(robotV1.updateAttribute)
				.mock.calls.some((call) => call[1] === 'selectedAreas' && JSON.stringify(call[2]) === JSON.stringify([])),
		).toBe(true);
		// V1 resolution should NOT be called for zero-area case
		expect(mockRoborockService.getV1ResolvedSegment).not.toHaveBeenCalled();
		expect(mockRoborockService.requestV1MapRefresh).not.toHaveBeenCalled();
	});
});

describe('handleServiceAreaUpdate — start-of-clean progress reset', () => {
	let robot: RoborockVacuumCleaner;
	const START_SEED: ServiceArea.Progress[] = buildProgressUpdate([], [1], null);

	beforeEach(() => {
		vi.clearAllMocks();
		robot = createMockRobot('test-duid-clean-start', 0);
		vi.mocked(robot.buildPendingProgressSeed).mockReturnValue(START_SEED);
	});

	it('should seed Pending progress when transitioning from Docked to Running', async () => {
		// Arrange: was idle (operationalState = Docked), now transitioning to Running (cleaning)
		const mockRoborockService = createDefaultMockRoborockService({
			getSupportedAreas: vi.fn().mockReturnValue([]),
			getSelectedAreas: vi.fn().mockReturnValue([1]),
			getProgress: vi.fn().mockReturnValue([]),
			setProgress: vi.fn(),
			getLastActivelyCleaningState: vi.fn().mockReturnValue(false), // was not cleaning
			setLastActivelyCleaningState: vi.fn(),
		});

		const platform = asPartial<RoborockMatterbridgePlatform>({
			log: createMockLogger(),
			configManager: createMockConfigManager(),
			roborockService: mockRoborockService,
		});

		// Mock robot to return Running operationalState (actively cleaning)
		vi.mocked(robot.getAttribute).mockImplementation((_clusterId, attrName) => {
			if (attrName === 'operationalState') {
				return RvcOperationalState.OperationalState.Running;
			}
			return undefined;
		});

		const message: ServiceAreaUpdateMessage = {
			duid: 'test-duid-clean-start',
			state: OperationStatusCode.Cleaning,
			cleaningInfo: undefined,
			cleaningProcess: { clean_area: 50, clean_time: 100 },
		};

		// Act
		await handleServiceAreaUpdate(robot, message, platform);

		// Assert: progress is seeded with Pending rows (never [])
		expect(vi.mocked(mockRoborockService.setProgress).mock.calls[0]).toEqual(['test-duid-clean-start', START_SEED]);
		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'progress', START_SEED, expect.anything());
		// Verify the new state was stored
		expect(vi.mocked(mockRoborockService.setLastActivelyCleaningState).mock.calls[0]).toEqual([
			'test-duid-clean-start',
			true,
		]);
	});

	it('should not reset progress when still cleaning (no transition)', async () => {
		// Arrange: was already cleaning (operationalState = Running), still running (no transition)
		const initialProgress: ServiceArea.Progress[] = [
			new ServiceArea.Progress({ areaId: 1, status: ServiceArea.OperationalStatus.Operating }),
		];
		const mockRoborockService = createDefaultMockRoborockService({
			getSupportedAreas: vi.fn().mockReturnValue([]),
			getSelectedAreas: vi.fn().mockReturnValue([1]),
			getProgress: vi.fn().mockReturnValue(initialProgress),
			setProgress: vi.fn(),
			getLastActivelyCleaningState: vi.fn().mockReturnValue(true), // already was cleaning
			setLastActivelyCleaningState: vi.fn(),
		});

		const platform = asPartial<RoborockMatterbridgePlatform>({
			log: createMockLogger(),
			configManager: createMockConfigManager(),
			roborockService: mockRoborockService,
		});

		vi.mocked(robot.getAttribute).mockImplementation((_clusterId, attrName) => {
			if (attrName === 'operationalState') {
				return RvcOperationalState.OperationalState.Running;
			}
			return undefined;
		});

		const message: ServiceAreaUpdateMessage = {
			duid: 'test-duid-clean-start',
			state: OperationStatusCode.RoomClean,
			cleaningInfo: undefined,
			cleaningProcess: { clean_area: 100, clean_time: 200 },
		};

		// Act
		await handleServiceAreaUpdate(robot, message, platform);

		// Assert: progress should NOT be reset to [] from the start-of-clean block
		// The transition check should not fire because both before and after states are "actively cleaning"
		const setCalls = vi.mocked(mockRoborockService.setProgress).mock.calls;
		const hasEmptyResetAsFirstCall = setCalls.length > 0 && setCalls[0][1].length === 0;
		expect(hasEmptyResetAsFirstCall).toBe(false);
		// Verify state was stored as true (still actively cleaning)
		expect(vi.mocked(mockRoborockService.setLastActivelyCleaningState).mock.calls[0]).toEqual([
			'test-duid-clean-start',
			true,
		]);
	});

	it('should not reset progress during mid-clean detour (e.g., Paused)', async () => {
		// Arrange: detour state like Paused is still "actively cleaning" per operationalState classification
		const mockRoborockService = createDefaultMockRoborockService({
			getSupportedAreas: vi.fn().mockReturnValue([]),
			getSelectedAreas: vi.fn().mockReturnValue([1]),
			getProgress: vi.fn().mockReturnValue([]),
			setProgress: vi.fn(),
			getLastActivelyCleaningState: vi.fn().mockReturnValue(true), // was actively cleaning
			setLastActivelyCleaningState: vi.fn(),
		});

		const platform = asPartial<RoborockMatterbridgePlatform>({
			log: createMockLogger(),
			configManager: createMockConfigManager(),
			roborockService: mockRoborockService,
		});

		vi.mocked(robot.getAttribute).mockImplementation((_clusterId, attrName) => {
			if (attrName === 'operationalState') {
				return RvcOperationalState.OperationalState.Paused; // Still actively cleaning (not Docked/Stopped/Error)
			}
			return undefined;
		});

		const message: ServiceAreaUpdateMessage = {
			duid: 'test-duid-clean-start',
			state: OperationStatusCode.Paused,
			cleaningInfo: undefined,
			cleaningProcess: { clean_area: 50, clean_time: 100 },
		};

		// Act
		await handleServiceAreaUpdate(robot, message, platform);

		// Assert: no reset because Paused is still "actively cleaning"
		const setCalls = vi.mocked(mockRoborockService.setProgress).mock.calls;
		const hasEmptyResetAsFirstCall = setCalls.length > 0 && setCalls[0][1].length === 0;
		expect(hasEmptyResetAsFirstCall).toBe(false);
		// Verify Paused state is stored as true (still actively cleaning)
		expect(vi.mocked(mockRoborockService.setLastActivelyCleaningState).mock.calls[0]).toEqual([
			'test-duid-clean-start',
			true,
		]);
	});

	it('should not reset progress when transitioning between two actively-cleaning states (e.g., SeekingCharger)', async () => {
		// Arrange: was in some cleaning state, now SeekingCharger (auto-empty detour) which is still "actively cleaning"
		const mockRoborockService = createDefaultMockRoborockService({
			getSupportedAreas: vi.fn().mockReturnValue([]),
			getSelectedAreas: vi.fn().mockReturnValue([1]),
			getProgress: vi.fn().mockReturnValue([]),
			setProgress: vi.fn(),
			getLastActivelyCleaningState: vi.fn().mockReturnValue(true), // was cleaning before detour
			setLastActivelyCleaningState: vi.fn(),
		});

		const platform = asPartial<RoborockMatterbridgePlatform>({
			log: createMockLogger(),
			configManager: createMockConfigManager(),
			roborockService: mockRoborockService,
		});

		vi.mocked(robot.getAttribute).mockImplementation((_clusterId, attrName) => {
			if (attrName === 'operationalState') {
				return RvcOperationalState.OperationalState.SeekingCharger; // Detour, but still "actively cleaning"
			}
			return undefined;
		});

		const message: ServiceAreaUpdateMessage = {
			duid: 'test-duid-clean-start',
			state: OperationStatusCode.ReturningDock,
			cleaningInfo: undefined,
			cleaningProcess: { clean_area: 50, clean_time: 100 },
		};

		// Act
		await handleServiceAreaUpdate(robot, message, platform);

		// Assert: no reset because SeekingCharger is still "actively cleaning"
		const setCalls = vi.mocked(mockRoborockService.setProgress).mock.calls;
		const hasEmptyResetAsFirstCall = setCalls.length > 0 && setCalls[0][1].length === 0;
		expect(hasEmptyResetAsFirstCall).toBe(false);
		// Verify SeekingCharger state is stored as true
		expect(vi.mocked(mockRoborockService.setLastActivelyCleaningState).mock.calls[0]).toEqual([
			'test-duid-clean-start',
			true,
		]);
	});

	it('should not double-reset when operationalState is Docked (Idle branch handles reset)', async () => {
		// Arrange: transitioning to Idle state (operationalState = Docked), flag was false (steady idle)
		const mockRoborockService = createDefaultMockRoborockService({
			getSupportedAreas: vi.fn().mockReturnValue([]),
			getSelectedAreas: vi.fn().mockReturnValue([]),
			getProgress: vi.fn().mockReturnValue([]),
			setProgress: vi.fn(),
			getLastActivelyCleaningState: vi.fn().mockReturnValue(false),
			setLastActivelyCleaningState: vi.fn(),
		});

		const platform = asPartial<RoborockMatterbridgePlatform>({
			log: createMockLogger(),
			configManager: createMockConfigManager(),
			roborockService: mockRoborockService,
		});

		vi.mocked(robot.getAttribute).mockImplementation((_clusterId, attrName) => {
			if (attrName === 'operationalState') {
				return RvcOperationalState.OperationalState.Docked; // Idle state
			}
			return undefined;
		});

		const message: ServiceAreaUpdateMessage = {
			duid: 'test-duid-clean-start',
			state: OperationStatusCode.Idle,
			cleaningInfo: undefined,
			cleaningProcess: { clean_area: 0, clean_time: 0 },
		};

		// Act
		await handleServiceAreaUpdate(robot, message, platform);

		// Assert: progress should be reset once (by Idle branch), not double-reset
		const resetCalls = vi.mocked(mockRoborockService.setProgress).mock.calls.filter((call) => call[1].length === 0);
		expect(resetCalls.length).toBe(1); // Only Idle branch resets
		// Verify flag is stored as false
		expect(vi.mocked(mockRoborockService.setLastActivelyCleaningState).mock.calls[0]).toEqual([
			'test-duid-clean-start',
			false,
		]);
	});

	it('should store lastActivelyCleaningState on every call, regardless of transition', async () => {
		// Arrange: verify that setLastActivelyCleaningState is called on EVERY invocation
		const mockRoborockService = createDefaultMockRoborockService({
			getSupportedAreas: vi.fn().mockReturnValue([]),
			getSelectedAreas: vi.fn().mockReturnValue([1]),
			getProgress: vi.fn().mockReturnValue([]),
			setProgress: vi.fn(),
			getLastActivelyCleaningState: vi.fn().mockReturnValue(true),
			setLastActivelyCleaningState: vi.fn(),
		});

		const platform = asPartial<RoborockMatterbridgePlatform>({
			log: createMockLogger(),
			configManager: createMockConfigManager(),
			roborockService: mockRoborockService,
		});

		vi.mocked(robot.getAttribute).mockImplementation((_clusterId, attrName) => {
			if (attrName === 'operationalState') {
				return RvcOperationalState.OperationalState.Running;
			}
			return undefined;
		});

		const message: ServiceAreaUpdateMessage = {
			duid: 'test-duid-clean-start',
			state: OperationStatusCode.RoomClean,
			cleaningInfo: undefined,
			cleaningProcess: { clean_area: 100, clean_time: 200 },
		};

		// Act
		await handleServiceAreaUpdate(robot, message, platform);

		// Assert: setLastActivelyCleaningState must be called with the current isActivelyCleaning value
		expect(vi.mocked(mockRoborockService.setLastActivelyCleaningState)).toHaveBeenCalled();
		// Should have been called with (duid, true) since operationalState is Running
		expect(vi.mocked(mockRoborockService.setLastActivelyCleaningState).mock.calls[0]).toEqual([
			'test-duid-clean-start',
			true,
		]);
	});

	it('should not detect transition when operationalState is undefined (cold start)', async () => {
		// Arrange: cold start, operationalState not yet set, flag defaults to false
		const mockRoborockService = createDefaultMockRoborockService({
			getSupportedAreas: vi.fn().mockReturnValue([]),
			getSelectedAreas: vi.fn().mockReturnValue([1]),
			getProgress: vi.fn().mockReturnValue([]),
			setProgress: vi.fn(),
			getLastActivelyCleaningState: vi.fn().mockReturnValue(false),
			setLastActivelyCleaningState: vi.fn(),
		});

		const platform = asPartial<RoborockMatterbridgePlatform>({
			log: createMockLogger(),
			configManager: createMockConfigManager(),
			roborockService: mockRoborockService,
		});

		vi.mocked(robot.getAttribute).mockImplementation((_clusterId, attrName) => {
			if (attrName === 'operationalState') {
				return undefined; // Not yet set on cold start
			}
			return undefined;
		});

		const message: ServiceAreaUpdateMessage = {
			duid: 'test-duid-clean-start',
			state: OperationStatusCode.Cleaning,
			cleaningInfo: undefined,
			cleaningProcess: { clean_area: 50, clean_time: 100 },
		};

		// Act
		await handleServiceAreaUpdate(robot, message, platform);

		// Assert: no transition (both undefined → false), so no reset
		const setCalls = vi.mocked(mockRoborockService.setProgress).mock.calls;
		const hasEmptyResetAsFirstCall = setCalls.length > 0 && setCalls[0][1].length === 0;
		expect(hasEmptyResetAsFirstCall).toBe(false);
		// Flag should be stored as false (undefined operationalState is not "actively cleaning")
		expect(vi.mocked(mockRoborockService.setLastActivelyCleaningState).mock.calls[0]).toEqual([
			'test-duid-clean-start',
			false,
		]);
	});

	it('should detect transition when moving from Stopped to Running', async () => {
		// Arrange: was in Stopped state (not cleaning), now Running (cleaning)
		const mockRoborockService = createDefaultMockRoborockService({
			getSupportedAreas: vi.fn().mockReturnValue([]),
			getSelectedAreas: vi.fn().mockReturnValue([1]),
			getProgress: vi.fn().mockReturnValue([]),
			setProgress: vi.fn(),
			getLastActivelyCleaningState: vi.fn().mockReturnValue(false), // was stopped
			setLastActivelyCleaningState: vi.fn(),
		});

		const platform = asPartial<RoborockMatterbridgePlatform>({
			log: createMockLogger(),
			configManager: createMockConfigManager(),
			roborockService: mockRoborockService,
		});

		vi.mocked(robot.getAttribute).mockImplementation((_clusterId, attrName) => {
			if (attrName === 'operationalState') {
				return RvcOperationalState.OperationalState.Running;
			}
			return undefined;
		});

		const message: ServiceAreaUpdateMessage = {
			duid: 'test-duid-clean-start',
			state: OperationStatusCode.Cleaning,
			cleaningInfo: undefined,
			cleaningProcess: { clean_area: 50, clean_time: 100 },
		};

		// Act
		await handleServiceAreaUpdate(robot, message, platform);

		// Assert: progress is seeded with Pending rows (never [])
		expect(vi.mocked(mockRoborockService.setProgress).mock.calls[0]).toEqual(['test-duid-clean-start', START_SEED]);
		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'progress', START_SEED, expect.anything());
	});

	it('should detect transition when moving from Error to Running', async () => {
		// Arrange: was in Error state (not cleaning), now Running (cleaning)
		const mockRoborockService = createDefaultMockRoborockService({
			getSupportedAreas: vi.fn().mockReturnValue([]),
			getSelectedAreas: vi.fn().mockReturnValue([1]),
			getProgress: vi.fn().mockReturnValue([]),
			setProgress: vi.fn(),
			getLastActivelyCleaningState: vi.fn().mockReturnValue(false), // was in error
			setLastActivelyCleaningState: vi.fn(),
		});

		const platform = asPartial<RoborockMatterbridgePlatform>({
			log: createMockLogger(),
			configManager: createMockConfigManager(),
			roborockService: mockRoborockService,
		});

		vi.mocked(robot.getAttribute).mockImplementation((_clusterId, attrName) => {
			if (attrName === 'operationalState') {
				return RvcOperationalState.OperationalState.Running;
			}
			return undefined;
		});

		const message: ServiceAreaUpdateMessage = {
			duid: 'test-duid-clean-start',
			state: OperationStatusCode.Cleaning,
			cleaningInfo: undefined,
			cleaningProcess: { clean_area: 50, clean_time: 100 },
		};

		// Act
		await handleServiceAreaUpdate(robot, message, platform);

		// Assert: progress is seeded with Pending rows (never [])
		expect(vi.mocked(mockRoborockService.setProgress).mock.calls[0]).toEqual(['test-duid-clean-start', START_SEED]);
		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'progress', START_SEED, expect.anything());
	});
});

describe('handleServiceAreaUpdate Q10-specific codes', () => {
	let robot: RoborockVacuumCleaner;

	function createQ10Robot(duid = 'test-duid-q10'): RoborockVacuumCleaner {
		return asPartial<RoborockVacuumCleaner>({
			device: asPartial<any>({
				duid,
				pv: ProtocolVersion.B01,
				specs: {
					model: DeviceModel.Q10_S5_PLUS,
				},
			}),
			homeInFo: asPartial<HomeEntity>({ activeMapId: 0 }),
			updateAttribute: vi.fn().mockResolvedValue(undefined),
			getAttribute: vi.fn().mockImplementation((_clusterId, attrName) => {
				if (attrName === 'operationalState') {
					return RvcOperationalState.OperationalState.Running;
				}
				if (attrName === 'selectedAreas') {
					return [10, 20];
				}
				return undefined;
			}),
			buildPendingProgressSeed: vi.fn().mockReturnValue([]),
		});
	}

	beforeEach(() => {
		vi.clearAllMocks();
	});

	it('should route Sweeping (102) through actively-cleaning path with no cleaningInfo', async () => {
		const robot = createQ10Robot('test-duid-q10-sweeping');
		const selectedAreas = [10, 20];
		const mockRoborockService = createDefaultMockRoborockService({
			getSelectedAreas: vi.fn().mockReturnValue(selectedAreas),
			getProgress: vi.fn().mockReturnValue([]),
			setProgress: vi.fn(),
			getLastActivelyCleaningState: vi.fn().mockReturnValue(false),
			setLastActivelyCleaningState: vi.fn(),
		});

		const platform = asPartial<RoborockMatterbridgePlatform>({
			log: createMockLogger(),
			configManager: createMockConfigManager(),
			roborockService: mockRoborockService,
		});

		const message: ServiceAreaUpdateMessage = {
			duid: 'test-duid-q10-sweeping',
			state: asType<OperationStatusCode>(102), // B01Q10OperationStatusCode.Sweeping
			cleaningInfo: undefined,
			cleaningProcess: { clean_area: 100, clean_time: 60 },
		};

		await handleServiceAreaUpdate(robot, message, platform);

		// Should be treated as actively cleaning and publish area progress
		expect(robot.updateAttribute).toHaveBeenCalledWith(
			ServiceArea.id,
			'selectedAreas',
			selectedAreas,
			expect.anything(),
		);
		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'currentArea', 10, expect.anything());
	});

	it('should route SweepAndMop (104) through actively-cleaning path with no cleaningInfo', async () => {
		const robot = createQ10Robot('test-duid-q10-sweep-mop');
		const selectedAreas = [10, 20];
		const mockRoborockService = createDefaultMockRoborockService({
			getSelectedAreas: vi.fn().mockReturnValue(selectedAreas),
			getProgress: vi.fn().mockReturnValue([]),
			setProgress: vi.fn(),
			getLastActivelyCleaningState: vi.fn().mockReturnValue(false),
			setLastActivelyCleaningState: vi.fn(),
		});

		const platform = asPartial<RoborockMatterbridgePlatform>({
			log: createMockLogger(),
			configManager: createMockConfigManager(),
			roborockService: mockRoborockService,
		});

		const message: ServiceAreaUpdateMessage = {
			duid: 'test-duid-q10-sweep-mop',
			state: asType<OperationStatusCode>(104), // B01Q10OperationStatusCode.SweepAndMop
			cleaningInfo: undefined,
			cleaningProcess: { clean_area: 100, clean_time: 60 },
		};

		await handleServiceAreaUpdate(robot, message, platform);

		// Should be treated as actively cleaning and publish area progress
		expect(robot.updateAttribute).toHaveBeenCalledWith(
			ServiceArea.id,
			'selectedAreas',
			selectedAreas,
			expect.anything(),
		);
		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'currentArea', 10, expect.anything());
	});

	it('should route Relocating (101) through actively-cleaning path with no cleaningInfo', async () => {
		const robot = createQ10Robot('test-duid-q10-relocating');
		const selectedAreas = [10, 20];
		const mockRoborockService = createDefaultMockRoborockService({
			getSelectedAreas: vi.fn().mockReturnValue(selectedAreas),
			getProgress: vi.fn().mockReturnValue([]),
			setProgress: vi.fn(),
			getLastActivelyCleaningState: vi.fn().mockReturnValue(false),
			setLastActivelyCleaningState: vi.fn(),
		});

		const platform = asPartial<RoborockMatterbridgePlatform>({
			log: createMockLogger(),
			configManager: createMockConfigManager(),
			roborockService: mockRoborockService,
		});

		const message: ServiceAreaUpdateMessage = {
			duid: 'test-duid-q10-relocating',
			state: 101, // B01Q10OperationStatusCode.Relocating
			cleaningInfo: undefined,
			cleaningProcess: { clean_area: 100, clean_time: 60 },
		};

		await handleServiceAreaUpdate(robot, message, platform);

		// Should be treated as actively cleaning and publish area progress
		expect(robot.updateAttribute).toHaveBeenCalledWith(
			ServiceArea.id,
			'selectedAreas',
			selectedAreas,
			expect.anything(),
		);
		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'currentArea', 10, expect.anything());
	});

	it('should route Mopping (103) through actively-cleaning path with no cleaningInfo', async () => {
		const robot = createQ10Robot('test-duid-q10-mopping');
		const selectedAreas = [10, 20];
		const mockRoborockService = createDefaultMockRoborockService({
			getSelectedAreas: vi.fn().mockReturnValue(selectedAreas),
			getProgress: vi.fn().mockReturnValue([]),
			setProgress: vi.fn(),
			getLastActivelyCleaningState: vi.fn().mockReturnValue(false),
			setLastActivelyCleaningState: vi.fn(),
		});

		const platform = asPartial<RoborockMatterbridgePlatform>({
			log: createMockLogger(),
			configManager: createMockConfigManager(),
			roborockService: mockRoborockService,
		});

		const message: ServiceAreaUpdateMessage = {
			duid: 'test-duid-q10-mopping',
			state: 103, // B01Q10OperationStatusCode.Mopping
			cleaningInfo: undefined,
			cleaningProcess: { clean_area: 100, clean_time: 60 },
		};

		await handleServiceAreaUpdate(robot, message, platform);

		// Should be treated as actively cleaning and publish area progress
		expect(robot.updateAttribute).toHaveBeenCalledWith(
			ServiceArea.id,
			'selectedAreas',
			selectedAreas,
			expect.anything(),
		);
		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'currentArea', 10, expect.anything());
	});

	it('should route Transitioning (105) to idle state clearing currentArea/selectedAreas/progress', async () => {
		const robot = createQ10Robot('test-duid-q10-transitioning');
		const mockRoborockService = createDefaultMockRoborockService({
			getSelectedAreas: vi.fn().mockReturnValue([10, 20]),
			getProgress: vi.fn().mockReturnValue([]),
			setProgress: vi.fn(),
			getLastActivelyCleaningState: vi.fn().mockReturnValue(false),
			setLastActivelyCleaningState: vi.fn(),
		});

		const platform = asPartial<RoborockMatterbridgePlatform>({
			log: createMockLogger(),
			configManager: createMockConfigManager(),
			roborockService: mockRoborockService,
		});

		const message: ServiceAreaUpdateMessage = {
			duid: 'test-duid-q10-transitioning',
			state: asType<OperationStatusCode>(105), // B01Q10OperationStatusCode.Transitioning — idle/docked
			cleaningInfo: undefined,
			cleaningProcess: { clean_area: 0, clean_time: 0 },
		};

		await handleServiceAreaUpdate(robot, message, platform);

		// Should be treated as idle: clears currentArea, progress, estimatedEndTime
		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'currentArea', null, expect.anything());
		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'progress', [], expect.anything());
		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'estimatedEndTime', null, expect.anything());
	});

	it('should NOT treat code 101 as cleaning on non-Q10 robot (regression test)', async () => {
		// Non-Q10 robot with V1 protocol
		const robotV1 = asPartial<RoborockVacuumCleaner>({
			device: asPartial<Device>({ duid: 'test-duid-v1-not-q10', pv: ProtocolVersion.V1 }),
			homeInFo: asPartial<HomeEntity>({ activeMapId: 0 }),
			updateAttribute: vi.fn().mockResolvedValue(undefined),
			getAttribute: vi.fn().mockReturnValue(undefined),
		});

		const mockRoborockService = createDefaultMockRoborockService({
			getSelectedAreas: vi.fn().mockReturnValue([10, 20]),
			getProgress: vi.fn().mockReturnValue([]),
			setProgress: vi.fn(),
			getLastActivelyCleaningState: vi.fn().mockReturnValue(false),
			setLastActivelyCleaningState: vi.fn(),
		});

		const platform = asPartial<RoborockMatterbridgePlatform>({
			log: createMockLogger(),
			configManager: createMockConfigManager(),
			roborockService: mockRoborockService,
		});

		const message: ServiceAreaUpdateMessage = {
			duid: 'test-duid-v1-not-q10',
			state: 101, // Raw code that would be Q10 Relocating on Q10, but OperationStatusCode.DeviceOffline on V1
			cleaningInfo: undefined,
			cleaningProcess: { clean_area: 0, clean_time: 0 },
		};

		await handleServiceAreaUpdate(robotV1, message, platform);

		// On non-Q10 robot, code 101 should not be treated as cleaning
		// Should skip to the "No cleaning_info available, skipping" path
		expect(robotV1.updateAttribute).not.toHaveBeenCalledWith(
			ServiceArea.id,
			'currentArea',
			expect.anything(),
			expect.anything(),
		);
	});

	it('should NOT treat code 102 as cleaning on Q7 (non-Q10 B01) robot (regression test)', async () => {
		// B01 robot but Q7 (not Q10) — model ends with 'a40', not 'ss'
		const robotQ7 = asPartial<RoborockVacuumCleaner>({
			device: asPartial<any>({
				duid: 'test-duid-q7-not-q10',
				pv: ProtocolVersion.B01,
				specs: {
					model: DeviceModel.Q7,
				},
			}),
			homeInFo: asPartial<HomeEntity>({ activeMapId: 0 }),
			updateAttribute: vi.fn().mockResolvedValue(undefined),
			getAttribute: vi.fn().mockReturnValue(undefined),
		});

		const mockRoborockService = createDefaultMockRoborockService({
			getSelectedAreas: vi.fn().mockReturnValue([10, 20]),
			getProgress: vi.fn().mockReturnValue([]),
			setProgress: vi.fn(),
			getLastActivelyCleaningState: vi.fn().mockReturnValue(false),
			setLastActivelyCleaningState: vi.fn(),
		});

		const platform = asPartial<RoborockMatterbridgePlatform>({
			log: createMockLogger(),
			configManager: createMockConfigManager(),
			roborockService: mockRoborockService,
		});

		const message: ServiceAreaUpdateMessage = {
			duid: 'test-duid-q7-not-q10',
			state: asType<OperationStatusCode>(102), // B01Q10OperationStatusCode.Sweeping — Q10-specific code
			cleaningInfo: undefined,
			cleaningProcess: { clean_area: 0, clean_time: 0 },
		};

		await handleServiceAreaUpdate(robotQ7, message, platform);

		// On Q7 (not Q10), code 102 should not be treated as cleaning
		// Should skip to the "No cleaning_info available, skipping" path
		expect(robotQ7.updateAttribute).not.toHaveBeenCalledWith(
			ServiceArea.id,
			'currentArea',
			expect.anything(),
			expect.anything(),
		);
	});
});

describe('handleServiceAreaUpdate Q10 estimatedEndTime integration', () => {
	function createQ10Robot(duid = 'test-duid-q10'): RoborockVacuumCleaner {
		return asPartial<RoborockVacuumCleaner>({
			device: asPartial<any>({
				duid,
				pv: ProtocolVersion.B01,
				specs: {
					model: DeviceModel.Q10_S5_PLUS,
				},
			}),
			homeInFo: asPartial<HomeEntity>({ activeMapId: 0 }),
			updateAttribute: vi.fn().mockResolvedValue(undefined),
			getAttribute: vi.fn().mockImplementation((_clusterId, attrName) => {
				if (attrName === 'operationalState') {
					return RvcOperationalState.OperationalState.Running;
				}
				if (attrName === 'selectedAreas') {
					return [10];
				}
				return undefined;
			}),
			buildPendingProgressSeed: vi.fn().mockReturnValue([]),
		});
	}

	it('should publish estimatedEndTime for Q10 Sweeping (102) when enabled', async () => {
		const robot = createQ10Robot('test-duid-q10-est-time');
		vi.mocked(robot.getAttribute).mockImplementation((_clusterId, attrName) => {
			if (attrName === 'selectedAreas') {
				return [10];
			}
			if (attrName === 'operationalState') {
				return RvcOperationalState.OperationalState.Running;
			}
			return undefined;
		});

		const mockRoborockService = createDefaultMockRoborockService({
			getSelectedAreas: vi.fn().mockReturnValue([10]),
			getProgress: vi.fn().mockReturnValue([]),
			setProgress: vi.fn(),
			getLastActivelyCleaningState: vi.fn().mockReturnValue(false),
			setLastActivelyCleaningState: vi.fn(),
		});

		const platform = asPartial<RoborockMatterbridgePlatform>({
			log: createMockLogger(),
			configManager: createMockConfigManager(true), // estimatedEndTimeEnabled = true
			roborockService: mockRoborockService,
		});

		const message: ServiceAreaUpdateMessage = {
			duid: 'test-duid-q10-est-time',
			state: asType<OperationStatusCode>(102), // B01Q10OperationStatusCode.Sweeping
			cleaningInfo: undefined,
			cleaningProcess: { clean_area: 100, clean_time: 60, clean_percent: 50 },
		};

		await handleServiceAreaUpdate(robot, message, platform);

		// Should publish estimatedEndTime (not null) for actively cleaning Q10 state
		const estimatedEndTimeCalls = vi
			.mocked(robot.updateAttribute)
			.mock.calls.filter((call) => call[1] === 'estimatedEndTime');
		expect(estimatedEndTimeCalls.length).toBeGreaterThan(0);
		const call = estimatedEndTimeCalls[0];
		expect(call[2]).not.toBeNull();
	});

	it('should NOT publish estimatedEndTime for Q10 Sweeping (102) when disabled', async () => {
		const robot = createQ10Robot('test-duid-q10-est-time-disabled');
		const mockRoborockService = createDefaultMockRoborockService({
			getSelectedAreas: vi.fn().mockReturnValue([10]),
			getProgress: vi.fn().mockReturnValue([]),
			setProgress: vi.fn(),
			getLastActivelyCleaningState: vi.fn().mockReturnValue(false),
			setLastActivelyCleaningState: vi.fn(),
		});

		const platform = asPartial<RoborockMatterbridgePlatform>({
			log: createMockLogger(),
			configManager: createMockConfigManager(false), // estimatedEndTimeEnabled = false
			roborockService: mockRoborockService,
		});

		const message: ServiceAreaUpdateMessage = {
			duid: 'test-duid-q10-est-time-disabled',
			state: asType<OperationStatusCode>(102), // B01Q10OperationStatusCode.Sweeping
			cleaningInfo: undefined,
			cleaningProcess: { clean_area: 100, clean_time: 60 },
		};

		await handleServiceAreaUpdate(robot, message, platform);

		// Should NOT publish estimatedEndTime (should be null)
		const estimatedEndTimeCalls = vi
			.mocked(robot.updateAttribute)
			.mock.calls.filter((call) => call[1] === 'estimatedEndTime');
		expect(estimatedEndTimeCalls.length).toBeGreaterThan(0);
		const call = estimatedEndTimeCalls[0];
		expect(call[2]).toBeNull();
	});

	it('should NOT publish estimatedEndTime for Q10 code 101 on non-Q10 robot', async () => {
		// V1 robot (not Q10)
		const robotV1 = asPartial<RoborockVacuumCleaner>({
			device: asPartial<Device>({ duid: 'test-duid-v1-est', pv: ProtocolVersion.V1 }),
			homeInFo: asPartial<HomeEntity>({ activeMapId: 0 }),
			updateAttribute: vi.fn().mockResolvedValue(undefined),
			getAttribute: vi.fn().mockImplementation((_clusterId, attrName) => {
				if (attrName === 'selectedAreas') {
					return [10];
				}
				return undefined;
			}),
		});

		const mockRoborockService = createDefaultMockRoborockService({
			getSelectedAreas: vi.fn().mockReturnValue([10]),
			getProgress: vi.fn().mockReturnValue([]),
			setProgress: vi.fn(),
			getLastActivelyCleaningState: vi.fn().mockReturnValue(false),
			setLastActivelyCleaningState: vi.fn(),
		});

		const platform = asPartial<RoborockMatterbridgePlatform>({
			log: createMockLogger(),
			configManager: createMockConfigManager(true), // Even if enabled
			roborockService: mockRoborockService,
		});

		const message: ServiceAreaUpdateMessage = {
			duid: 'test-duid-v1-est',
			state: 101, // Q10-specific code on V1 robot
			cleaningInfo: undefined,
			cleaningProcess: { clean_area: 100, clean_time: 60 },
		};

		await handleServiceAreaUpdate(robotV1, message, platform);

		// V1 robot should not be treated as cleaning, so no estimatedEndTime should be published
		const estimatedEndTimeCalls = vi
			.mocked(robotV1.updateAttribute)
			.mock.calls.filter((call) => call[1] === 'estimatedEndTime');
		// Should not have any estimatedEndTime update calls for non-cleaning paths
		expect(estimatedEndTimeCalls.length).toBe(0);
	});
});

const RUN_END_DUID = 'test-duid-run-end';

const RUN_START_MESSAGE: ServiceAreaUpdateMessage = {
	duid: RUN_END_DUID,
	state: OperationStatusCode.RoomClean,
	cleaningInfo: undefined,
	cleaningProcess: { clean_area: 100, clean_time: 60 },
};

function createStatefulProgressPlatform(
	initialProgress: ServiceArea.Progress[],
	wasActivelyCleaning: boolean,
	selectedAreas: number[] | 'none' = [0, 1, 2, 3],
	indexMap?: RoomIndexMap,
): { platform: RoborockMatterbridgePlatform; service: RoborockService } {
	let stored: ServiceArea.Progress[] = initialProgress;
	const service = createDefaultMockRoborockService({
		getSupportedAreas: vi.fn().mockReturnValue([]),
		getSelectedAreas: vi.fn().mockReturnValue(selectedAreas === 'none' ? undefined : selectedAreas),
		getSupportedAreasIndexMap: vi.fn().mockReturnValue(indexMap),
		getProgress: vi.fn(() => stored),
		setProgress: vi.fn((_duid: string, progress: ServiceArea.Progress[]) => {
			stored = progress;
		}),
		getLastActivelyCleaningState: vi.fn().mockReturnValue(wasActivelyCleaning),
		setLastActivelyCleaningState: vi.fn(),
	});
	const platform = asPartial<RoborockMatterbridgePlatform>({
		log: createMockLogger(),
		configManager: createMockConfigManager(),
		roborockService: service,
	});
	return { platform, service };
}

function createRunEndMessage(state: OperationStatusCode): ServiceAreaUpdateMessage {
	return {
		duid: RUN_END_DUID,
		state,
		cleaningInfo: undefined,
		cleaningProcess: { clean_area: 0, clean_time: 0 },
	};
}

const PENDING_PROGRESS: ServiceArea.Progress[] = [
	new ServiceArea.Progress({ areaId: 0, status: ServiceArea.OperationalStatus.Operating }),
	new ServiceArea.Progress({ areaId: 1, status: ServiceArea.OperationalStatus.Pending }),
	new ServiceArea.Progress({ areaId: 2, status: ServiceArea.OperationalStatus.Pending }),
	new ServiceArea.Progress({ areaId: 3, status: ServiceArea.OperationalStatus.Pending }),
];

const FINALIZED_PROGRESS: ServiceArea.Progress[] = [
	new ServiceArea.Progress({ areaId: 0, status: ServiceArea.OperationalStatus.Completed }),
	new ServiceArea.Progress({ areaId: 1, status: ServiceArea.OperationalStatus.Skipped }),
];

describe('finalizeProgressOnRunEnd', () => {
	it('should map Operating to Completed and Pending to Skipped when run ends', () => {
		// Arrange
		const input: ServiceArea.Progress[] = PENDING_PROGRESS.map((entry) => new ServiceArea.Progress({ ...entry }));

		// Act
		const result = finalizeProgressOnRunEnd(input);

		// Assert
		expect(result).toEqual([
			{ areaId: 0, status: ServiceArea.OperationalStatus.Completed },
			{ areaId: 1, status: ServiceArea.OperationalStatus.Skipped },
			{ areaId: 2, status: ServiceArea.OperationalStatus.Skipped },
			{ areaId: 3, status: ServiceArea.OperationalStatus.Skipped },
		]);
	});

	it('should keep Completed and Skipped entries unchanged when mixed with active entries', () => {
		// Arrange
		const input: ServiceArea.Progress[] = [
			new ServiceArea.Progress({ areaId: 0, status: ServiceArea.OperationalStatus.Completed }),
			new ServiceArea.Progress({ areaId: 1, status: ServiceArea.OperationalStatus.Operating }),
			new ServiceArea.Progress({ areaId: 2, status: ServiceArea.OperationalStatus.Pending }),
			new ServiceArea.Progress({ areaId: 3, status: ServiceArea.OperationalStatus.Skipped }),
		];

		// Act
		const result = finalizeProgressOnRunEnd(input);

		// Assert
		expect(result.map((entry) => entry.status)).toEqual([
			ServiceArea.OperationalStatus.Completed,
			ServiceArea.OperationalStatus.Completed,
			ServiceArea.OperationalStatus.Skipped,
			ServiceArea.OperationalStatus.Skipped,
		]);
	});

	it('should return empty array when input is empty', () => {
		// Arrange
		const input: ServiceArea.Progress[] = [];

		// Act
		const result = finalizeProgressOnRunEnd(input);

		// Assert
		expect(result).toEqual([]);
	});

	it('should not mutate input entries when finalizing', () => {
		// Arrange
		const input: ServiceArea.Progress[] = [
			new ServiceArea.Progress({ areaId: 0, status: ServiceArea.OperationalStatus.Operating }),
			new ServiceArea.Progress({ areaId: 1, status: ServiceArea.OperationalStatus.Pending }),
		];

		// Act
		const result = finalizeProgressOnRunEnd(input);

		// Assert
		expect(input[0].status).toBe(ServiceArea.OperationalStatus.Operating);
		expect(input[1].status).toBe(ServiceArea.OperationalStatus.Pending);
		expect(result).not.toBe(input);
		expect(result[0]).not.toBe(input[0]);
		expect(result[1]).not.toBe(input[1]);
	});

	it('should keep estimatedTime and other fields on finalized entries', () => {
		// Arrange
		const input: ServiceArea.Progress[] = [
			new ServiceArea.Progress({ areaId: 0, status: ServiceArea.OperationalStatus.Operating, estimatedTime: 120 }),
			new ServiceArea.Progress({ areaId: 1, status: ServiceArea.OperationalStatus.Pending, estimatedTime: null }),
		];

		// Act
		const result = finalizeProgressOnRunEnd(input);

		// Assert
		expect(result[0]).toEqual({ areaId: 0, status: ServiceArea.OperationalStatus.Completed, estimatedTime: 120 });
		expect(result[1]).toEqual({ areaId: 1, status: ServiceArea.OperationalStatus.Skipped, estimatedTime: null });
	});
});

describe('isProgressFinalized', () => {
	it.each([
		{ label: 'empty progress', progress: [], expected: false },
		{
			label: 'only Completed and Skipped entries',
			progress: [
				{ areaId: 0, status: ServiceArea.OperationalStatus.Completed },
				{ areaId: 1, status: ServiceArea.OperationalStatus.Skipped },
			],
			expected: true,
		},
		{
			label: 'a Pending entry',
			progress: [
				{ areaId: 0, status: ServiceArea.OperationalStatus.Completed },
				{ areaId: 1, status: ServiceArea.OperationalStatus.Pending },
			],
			expected: false,
		},
		{
			label: 'an Operating entry',
			progress: [{ areaId: 0, status: ServiceArea.OperationalStatus.Operating }],
			expected: false,
		},
	])('should return $expected when progress contains $label', ({ progress, expected }) => {
		// Arrange
		const input: ServiceArea.Progress[] = progress.map((entry) => new ServiceArea.Progress(entry));

		// Act
		const result = isProgressFinalized(input);

		// Assert
		expect(result).toBe(expected);
	});
});

describe('handleActiveMapChanged — whitelist (Charging is not actively cleaning)', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it('should allow updateAttribute when robot is charging', async () => {
		// Arrange
		const areas: ServiceArea.Area[] = [new ServiceArea.Area({ areaId: 5, mapId: 100 }) as ServiceArea.Area];
		const robot = createMockRobot(
			'test-duid-guard-charging',
			100,
			[new ServiceArea.Area({ areaId: 5, mapId: 100 }) as ServiceArea.Area],
			RvcOperationalState.OperationalState.Charging,
		);
		const platform = createMockPlatform(areas, undefined, false);

		// Act
		await handleActiveMapChanged(robot, 100, platform);

		// Assert
		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'selectedAreas', [5], expect.anything());
		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'currentArea', null, expect.anything());
		expect(platform.roborockService?.setProgress).toHaveBeenCalledWith('test-duid-guard-charging', []);
	});

	it.each([
		{ label: 'EmptyingDustBin', state: RvcOperationalState.OperationalState.EmptyingDustBin },
		{ label: 'CleaningMop', state: RvcOperationalState.OperationalState.CleaningMop },
		{ label: 'FillingWaterTank', state: RvcOperationalState.OperationalState.FillingWaterTank },
		{ label: 'UpdatingMaps', state: RvcOperationalState.OperationalState.UpdatingMaps },
	])('should skip updateAttribute when robot operationalState is $label', async ({ state }) => {
		// Arrange
		const areas: ServiceArea.Area[] = [new ServiceArea.Area({ areaId: 5, mapId: 100 }) as ServiceArea.Area];
		const robot = createMockRobot(
			'test-duid-guard-active',
			100,
			[new ServiceArea.Area({ areaId: 5, mapId: 100 }) as ServiceArea.Area],
			state,
		);
		const platform = createMockPlatform(areas, undefined, false);

		// Act
		await handleActiveMapChanged(robot, 100, platform);

		// Assert
		expect(robot.updateAttribute).not.toHaveBeenCalled();
		expect(platform.roborockService?.setProgress).not.toHaveBeenCalled();
	});
});

describe('handleServiceAreaUpdate — whitelist transitions', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it('should not reset progress when transitioning to Charging from not-cleaning (bug repro)', async () => {
		// Arrange: previous poll was not cleaning, robot is now Charging (status 8)
		const robot = createMockRobot(RUN_END_DUID, 0, undefined, RvcOperationalState.OperationalState.Charging);
		const { platform, service } = createStatefulProgressPlatform([], false);

		// Act
		await handleServiceAreaUpdate(robot, createRunEndMessage(OperationStatusCode.Charging), platform);

		// Assert: Charging no longer looks like a run start
		expect(service.setProgress).not.toHaveBeenCalled();
		expect(robot.updateAttribute).not.toHaveBeenCalledWith(ServiceArea.id, 'progress', [], expect.anything());
		expect(service.setLastActivelyCleaningState).toHaveBeenCalledWith(RUN_END_DUID, false);
	});

	it('should not wipe existing finalized progress when Docked then Charging with flag false', async () => {
		// Arrange
		const robot = createMockRobot(RUN_END_DUID, 0, undefined, RvcOperationalState.OperationalState.Charging);
		const { platform, service } = createStatefulProgressPlatform(FINALIZED_PROGRESS, false);

		// Act
		await handleServiceAreaUpdate(robot, createRunEndMessage(OperationStatusCode.Charging), platform);

		// Assert
		expect(service.getProgress(RUN_END_DUID)).toEqual(FINALIZED_PROGRESS);
		expect(service.setProgress).not.toHaveBeenCalled();
	});

	it.each([
		{ label: 'Running', state: RvcOperationalState.OperationalState.Running },
		{ label: 'SeekingCharger', state: RvcOperationalState.OperationalState.SeekingCharger },
		{ label: 'CleaningMop', state: RvcOperationalState.OperationalState.CleaningMop },
	])('should not finalize progress when operationalState is still $label', async ({ state }) => {
		// Arrange: run is still active, so no run-end finalization may fire
		const robot = createMockRobot(RUN_END_DUID, 0, undefined, state);
		const { platform, service } = createStatefulProgressPlatform(PENDING_PROGRESS, true);

		// Act
		await handleServiceAreaUpdate(robot, createRunEndMessage(OperationStatusCode.ReturningDock), platform);

		// Assert
		expect(service.setProgress).not.toHaveBeenCalled();
		expect(robot.updateAttribute).not.toHaveBeenCalledWith(
			ServiceArea.id,
			'progress',
			expect.anything(),
			expect.anything(),
		);
	});

	it.each([
		{ label: 'Stopped', state: RvcOperationalState.OperationalState.Stopped },
		{ label: 'Error', state: RvcOperationalState.OperationalState.Error },
	])('should not finalize progress when run ends in $label', async ({ state }) => {
		// Arrange: abnormal end is not a run end
		const robot = createMockRobot(RUN_END_DUID, 0, undefined, state);
		const { platform, service } = createStatefulProgressPlatform(PENDING_PROGRESS, true);

		// Act
		await handleServiceAreaUpdate(robot, createRunEndMessage(OperationStatusCode.ReturningDock), platform);

		// Assert
		expect(service.setProgress).not.toHaveBeenCalled();
		expect(robot.updateAttribute).not.toHaveBeenCalledWith(
			ServiceArea.id,
			'progress',
			expect.anything(),
			expect.anything(),
		);
	});
});

describe('handleServiceAreaUpdate — run-end finalization', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it('should finalize progress when docked after an active run', async () => {
		// Arrange
		const robot = createMockRobot(RUN_END_DUID, 0, undefined, RvcOperationalState.OperationalState.Docked);
		const { platform, service } = createStatefulProgressPlatform(PENDING_PROGRESS, true);
		const expected: ServiceArea.Progress[] = [
			new ServiceArea.Progress({ areaId: 0, status: ServiceArea.OperationalStatus.Completed }),
			new ServiceArea.Progress({ areaId: 1, status: ServiceArea.OperationalStatus.Skipped }),
			new ServiceArea.Progress({ areaId: 2, status: ServiceArea.OperationalStatus.Skipped }),
			new ServiceArea.Progress({ areaId: 3, status: ServiceArea.OperationalStatus.Skipped }),
		];

		// Act
		await handleServiceAreaUpdate(robot, createRunEndMessage(OperationStatusCode.ReturningDock), platform);

		// Assert
		expect(service.setProgress).toHaveBeenCalledWith(RUN_END_DUID, expected);
		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'progress', expected, expect.anything());
		expect(service.setLastActivelyCleaningState).toHaveBeenCalledWith(RUN_END_DUID, false);
	});

	it('should finalize progress when operationalState is Charging after an active run', async () => {
		// Arrange: status 8 (Charging) observed case
		const robot = createMockRobot(RUN_END_DUID, 0, undefined, RvcOperationalState.OperationalState.Charging);
		const { platform, service } = createStatefulProgressPlatform(PENDING_PROGRESS, true);
		const expected: ServiceArea.Progress[] = [
			new ServiceArea.Progress({ areaId: 0, status: ServiceArea.OperationalStatus.Completed }),
			new ServiceArea.Progress({ areaId: 1, status: ServiceArea.OperationalStatus.Skipped }),
			new ServiceArea.Progress({ areaId: 2, status: ServiceArea.OperationalStatus.Skipped }),
			new ServiceArea.Progress({ areaId: 3, status: ServiceArea.OperationalStatus.Skipped }),
		];

		// Act
		await handleServiceAreaUpdate(robot, createRunEndMessage(OperationStatusCode.Charging), platform);

		// Assert
		expect(service.setProgress).toHaveBeenCalledWith(RUN_END_DUID, expected);
		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'progress', expected, expect.anything());
		expect(service.setLastActivelyCleaningState).toHaveBeenCalledWith(RUN_END_DUID, false);
	});

	it('should keep finalized progress and not clear it to [] when Idle run end occurs', async () => {
		// Arrange: stateful progress; Idle state while docked
		const robot = createMockRobot(RUN_END_DUID, 0, undefined, RvcOperationalState.OperationalState.Docked);
		const { platform, service } = createStatefulProgressPlatform(PENDING_PROGRESS, true, [0, 1, 2, 3]);

		// Act
		await handleServiceAreaUpdate(robot, createRunEndMessage(OperationStatusCode.Idle), platform);

		// Assert: finalized progress survives the Idle branch
		expect(service.getProgress(RUN_END_DUID)).toEqual([
			{ areaId: 0, status: ServiceArea.OperationalStatus.Completed },
			{ areaId: 1, status: ServiceArea.OperationalStatus.Skipped },
			{ areaId: 2, status: ServiceArea.OperationalStatus.Skipped },
			{ areaId: 3, status: ServiceArea.OperationalStatus.Skipped },
		]);
		const progressClears = vi
			.mocked(robot.updateAttribute)
			.mock.calls.filter((call) => call[1] === 'progress' && Array.isArray(call[2]) && call[2].length === 0);
		expect(progressClears).toHaveLength(0);
		expect(robot.updateAttribute).toHaveBeenCalledWith(
			ServiceArea.id,
			'selectedAreas',
			[0, 1, 2, 3],
			expect.anything(),
		);
		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'currentArea', null, expect.anything());
		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'estimatedEndTime', null, expect.anything());
	});

	it('should not write progress when docked after a run with empty progress', async () => {
		// Arrange
		const robot = createMockRobot(RUN_END_DUID, 0, undefined, RvcOperationalState.OperationalState.Docked);
		const { platform, service } = createStatefulProgressPlatform([], true);

		// Act
		await handleServiceAreaUpdate(robot, createRunEndMessage(OperationStatusCode.Charging), platform);

		// Assert
		expect(service.setProgress).not.toHaveBeenCalled();
		expect(robot.updateAttribute).not.toHaveBeenCalledWith(
			ServiceArea.id,
			'progress',
			expect.anything(),
			expect.anything(),
		);
	});

	it('should keep already finalized progress unchanged when run ends again (idempotent)', async () => {
		// Arrange
		const robot = createMockRobot(RUN_END_DUID, 0, undefined, RvcOperationalState.OperationalState.Docked);
		const { platform, service } = createStatefulProgressPlatform(FINALIZED_PROGRESS, true);

		// Act
		await handleServiceAreaUpdate(robot, createRunEndMessage(OperationStatusCode.Charging), platform);

		// Assert
		expect(service.getProgress(RUN_END_DUID)).toEqual(FINALIZED_PROGRESS);
		expect(robot.updateAttribute).toHaveBeenCalledWith(
			ServiceArea.id,
			'progress',
			FINALIZED_PROGRESS,
			expect.anything(),
		);
	});

	it('should not modify progress on repeated docked polls after the run ended', async () => {
		// Arrange: flag already false (steady docked polls after the run)
		const robot = createMockRobot(RUN_END_DUID, 0, undefined, RvcOperationalState.OperationalState.Docked);
		const { platform, service } = createStatefulProgressPlatform(FINALIZED_PROGRESS, false);

		// Act
		await handleServiceAreaUpdate(robot, createRunEndMessage(OperationStatusCode.Idle), platform);
		await handleServiceAreaUpdate(robot, createRunEndMessage(OperationStatusCode.Idle), platform);

		// Assert
		expect(service.setProgress).not.toHaveBeenCalled();
		expect(service.getProgress(RUN_END_DUID)).toEqual(FINALIZED_PROGRESS);
		expect(robot.updateAttribute).not.toHaveBeenCalledWith(
			ServiceArea.id,
			'progress',
			expect.anything(),
			expect.anything(),
		);
	});

	it('should not flip a Completed area back to Operating from a stale segment_id while docked', async () => {
		// Arrange: stale cleaning_info maps to area 0, which is already Completed
		const robot = createMockRobot(RUN_END_DUID, 0, undefined, RvcOperationalState.OperationalState.Docked);
		const indexMap = createRoomIndexMapForSegment(5, 0);
		const { platform, service } = createStatefulProgressPlatform(FINALIZED_PROGRESS, false, [0, 1], indexMap);
		const message: ServiceAreaUpdateMessage = {
			duid: RUN_END_DUID,
			state: OperationStatusCode.Charging,
			cleaningInfo: {
				segment_id: 5,
				target_segment_id: INVALID_SEGMENT_ID,
				fan_power: 0,
				water_box_status: 0,
				mop_mode: 0,
			},
			cleaningProcess: { clean_area: 100, clean_time: 60 },
		};

		// Act
		await handleServiceAreaUpdate(robot, message, platform);

		// Assert: no publish, area not flipped back to Operating
		const currentAreaWrites = vi.mocked(robot.updateAttribute).mock.calls.filter((call) => call[1] === 'currentArea');
		expect(currentAreaWrites).toHaveLength(0);
		expect(service.setProgress).not.toHaveBeenCalled();
		expect(service.getProgress(RUN_END_DUID)).toEqual(FINALIZED_PROGRESS);
	});
});

describe('handleServiceAreaUpdate — Idle branch keeps finalized progress', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it('should still clear stale non-finalized progress when Idle with flag false', async () => {
		// Arrange
		const robot = createMockRobot(RUN_END_DUID, 0, undefined, RvcOperationalState.OperationalState.Docked);
		const stale: ServiceArea.Progress[] = [
			new ServiceArea.Progress({ areaId: 0, status: ServiceArea.OperationalStatus.Pending }),
			new ServiceArea.Progress({ areaId: 1, status: ServiceArea.OperationalStatus.Operating }),
		];
		const { platform, service } = createStatefulProgressPlatform(stale, false);

		// Act
		await handleServiceAreaUpdate(robot, createRunEndMessage(OperationStatusCode.Idle), platform);

		// Assert
		expect(service.setProgress).toHaveBeenCalledWith(RUN_END_DUID, []);
		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'progress', [], expect.anything());
	});

	it('should keep already finalized progress when Idle with flag false', async () => {
		// Arrange
		const robot = createMockRobot(RUN_END_DUID, 0, undefined, RvcOperationalState.OperationalState.Docked);
		const { platform, service } = createStatefulProgressPlatform(FINALIZED_PROGRESS, false);

		// Act
		await handleServiceAreaUpdate(robot, createRunEndMessage(OperationStatusCode.Idle), platform);

		// Assert
		expect(service.setProgress).not.toHaveBeenCalledWith(RUN_END_DUID, []);
		expect(service.getProgress(RUN_END_DUID)).toEqual(FINALIZED_PROGRESS);
	});

	it('should write selectedAreas from roborockService when Idle with finalized progress', async () => {
		// Arrange
		const robot = createMockRobot(RUN_END_DUID, 0, undefined, RvcOperationalState.OperationalState.Docked);
		const { platform } = createStatefulProgressPlatform(FINALIZED_PROGRESS, false, [2, 3]);

		// Act
		await handleServiceAreaUpdate(robot, createRunEndMessage(OperationStatusCode.Idle), platform);

		// Assert
		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'selectedAreas', [2, 3], expect.anything());
	});

	it('should write empty selectedAreas when roborockService returns no selected areas', async () => {
		// Arrange
		const robot = createMockRobot(RUN_END_DUID, 0, undefined, RvcOperationalState.OperationalState.Docked);
		const { platform } = createStatefulProgressPlatform(FINALIZED_PROGRESS, false, 'none');

		// Act
		await handleServiceAreaUpdate(robot, createRunEndMessage(OperationStatusCode.Idle), platform);

		// Assert
		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'selectedAreas', [], expect.anything());
	});
});

describe('handleServiceAreaUpdate — new run start after finalized run', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it('should reseed Pending progress when Running starts after a finalized run', async () => {
		// Arrange: docked with finalized progress, now a real new run starts
		const seed = buildProgressUpdate([], [1], null);
		const robot = createMockRobot(RUN_END_DUID, 0, undefined, RvcOperationalState.OperationalState.Running);
		vi.mocked(robot.buildPendingProgressSeed).mockReturnValue(seed);
		const { platform, service } = createStatefulProgressPlatform(FINALIZED_PROGRESS, false, [1]);

		// Act
		await handleServiceAreaUpdate(robot, createRunEndMessage(OperationStatusCode.Cleaning), platform);

		// Assert
		expect(vi.mocked(service.setProgress).mock.calls[0]).toEqual([RUN_END_DUID, seed]);
		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'progress', seed, expect.anything());
	});

	it('should reseed Pending progress when Running starts from Charging with finalized progress', async () => {
		// Arrange: flag false came from a Charging poll
		const seed = buildProgressUpdate([], [1], null);
		const robot = createMockRobot(RUN_END_DUID, 0, undefined, RvcOperationalState.OperationalState.Running);
		vi.mocked(robot.buildPendingProgressSeed).mockReturnValue(seed);
		const { platform, service } = createStatefulProgressPlatform(FINALIZED_PROGRESS, false, [1]);

		// Act
		await handleServiceAreaUpdate(robot, createRunEndMessage(OperationStatusCode.Cleaning), platform);

		// Assert
		expect(vi.mocked(service.setProgress).mock.calls[0]).toEqual([RUN_END_DUID, seed]);
		expect(service.setLastActivelyCleaningState).toHaveBeenCalledWith(RUN_END_DUID, true);
	});
});

describe('handleServiceAreaUpdate — Pending seed on run start', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it('should write the Pending seed before any other progress write and never write [] when Docked to Running with selectedAreas [1,2]', async () => {
		// Arrange
		const seed = buildProgressUpdate([], [1, 2], null);
		const robot = createMockRobot(RUN_END_DUID, 0, undefined, RvcOperationalState.OperationalState.Running);
		vi.mocked(robot.buildPendingProgressSeed).mockReturnValue(seed);
		const { platform, service } = createStatefulProgressPlatform(FINALIZED_PROGRESS, false, [1, 2]);

		// Act
		await handleServiceAreaUpdate(robot, RUN_START_MESSAGE, platform);

		// Assert: first write is the seed, and no write is ever an empty list
		const setProgressCalls = vi.mocked(service.setProgress).mock.calls;
		expect(setProgressCalls[0]).toEqual([RUN_END_DUID, seed]);
		expect(setProgressCalls.some((call) => call[1].length === 0)).toBe(false);
		const progressWrites = vi.mocked(robot.updateAttribute).mock.calls.filter((call) => call[1] === 'progress');
		expect(progressWrites[0][2]).toEqual(seed);
		expect(progressWrites.some((call) => Array.isArray(call[2]) && call[2].length === 0)).toBe(false);
	});

	it('should seed all-room Pending rows via buildPendingProgressSeed when no areas are selected', async () => {
		// Arrange
		const allRoomSeed = buildProgressUpdate([], [0, 1, 2, 3], null);
		const robot = createMockRobot(RUN_END_DUID, 0, undefined, RvcOperationalState.OperationalState.Running);
		vi.mocked(robot.buildPendingProgressSeed).mockReturnValue(allRoomSeed);
		const { platform, service } = createStatefulProgressPlatform([], false, 'none');

		// Act
		await handleServiceAreaUpdate(robot, RUN_START_MESSAGE, platform);

		// Assert
		expect(robot.buildPendingProgressSeed).toHaveBeenCalledTimes(1);
		expect(vi.mocked(service.setProgress).mock.calls[0]).toEqual([RUN_END_DUID, allRoomSeed]);
		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'progress', allRoomSeed, expect.anything());
	});

	it('should keep one row per area when Running starts over an already-seeded Pending list', async () => {
		// Arrange: resetProgressForNewRun already seeded the list before the first status
		const seed = buildProgressUpdate([], [1, 2], null);
		const roomMapData = new Map<number, AreaInfo>([
			[1, { roomId: 10, mapId: 100, roomName: 'Room 1' }],
			[2, { roomId: 20, mapId: 100, roomName: 'Room 2' }],
		]);
		const roomInfo = new Map<string, SegmentInfo>([
			['10-100', { areaId: 1, mapId: 100, roomName: 'Room 1' }],
			['20-100', { areaId: 2, mapId: 100, roomName: 'Room 2' }],
		]);
		const indexMap = new RoomIndexMap(roomMapData, roomInfo);
		const robot = createMockRobot(RUN_END_DUID, 100, undefined, RvcOperationalState.OperationalState.Running);
		vi.mocked(robot.buildPendingProgressSeed).mockReturnValue(seed);
		vi.mocked(robot.getAttribute).mockImplementation((_clusterId, attrName) => {
			if (attrName === 'operationalState') {
				return RvcOperationalState.OperationalState.Running;
			}
			if (attrName === 'selectedAreas') {
				return [1, 2];
			}
			return undefined;
		});
		const { platform, service } = createStatefulProgressPlatform(seed, false, [1, 2], indexMap);
		const message: ServiceAreaUpdateMessage = {
			...RUN_START_MESSAGE,
			cleaningInfo: {
				segment_id: 10,
				target_segment_id: INVALID_SEGMENT_ID,
				fan_power: 0,
				water_box_status: 0,
				mop_mode: 0,
			},
		};

		// Act
		await handleServiceAreaUpdate(robot, message, platform);

		// Assert: area 1 is Operating, area 2 stays Pending, and no duplicate rows
		const progress = service.getProgress(RUN_END_DUID);
		expect(progress).toHaveLength(2);
		expect(progress).toEqual(
			expect.arrayContaining([
				expect.objectContaining({ areaId: 1, status: ServiceArea.OperationalStatus.Operating }),
				expect.objectContaining({ areaId: 2, status: ServiceArea.OperationalStatus.Pending }),
			]),
		);
	});
});

describe('handleServiceAreaUpdate — Pending seed grace window', () => {
	const GRACE_NOW = Date.parse('2026-10-18T10:00:00Z');

	beforeEach(() => {
		vi.clearAllMocks();
		vi.useFakeTimers();
		vi.setSystemTime(GRACE_NOW);
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it.each([
		{ label: 'after 5 000 ms', elapsedMs: 5_000 },
		{ label: 'at 29 999 ms', elapsedMs: 29_999 },
	])('should keep the pending seed when Idle arrives $label after the seed', async ({ elapsedMs }) => {
		// Arrange
		const seed = buildProgressUpdate([], [1, 2], null);
		const robot = createMockRobot(RUN_END_DUID, 0, undefined, RvcOperationalState.OperationalState.Docked);
		robot.runStartSeededAtMs = GRACE_NOW - elapsedMs;
		const { platform, service } = createStatefulProgressPlatform(seed, false, [1, 2]);

		// Act
		await handleServiceAreaUpdate(robot, createRunEndMessage(OperationStatusCode.Idle), platform);

		// Assert
		expect(service.getProgress(RUN_END_DUID)).toEqual(seed);
		expect(vi.mocked(service.setProgress).mock.calls.some((call) => call[1].length === 0)).toBe(false);
		const progressWrites = vi.mocked(robot.updateAttribute).mock.calls.filter((call) => call[1] === 'progress');
		expect(progressWrites.some((call) => Array.isArray(call[2]) && call[2].length === 0)).toBe(false);
		expect(robot.runStartSeededAtMs).toBe(GRACE_NOW - elapsedMs);
	});

	it.each([
		{ label: 'at exactly 30 000 ms', elapsedMs: 30_000 },
		{ label: 'after 31 000 ms', elapsedMs: 31_000 },
	])('should clear the pending seed when Idle arrives $label after the seed', async ({ elapsedMs }) => {
		// Arrange
		const seed = buildProgressUpdate([], [1, 2], null);
		const robot = createMockRobot(RUN_END_DUID, 0, undefined, RvcOperationalState.OperationalState.Docked);
		robot.runStartSeededAtMs = GRACE_NOW - elapsedMs;
		const { platform, service } = createStatefulProgressPlatform(seed, false, [1, 2]);

		// Act
		await handleServiceAreaUpdate(robot, createRunEndMessage(OperationStatusCode.Idle), platform);

		// Assert
		expect(service.setProgress).toHaveBeenCalledWith(RUN_END_DUID, []);
		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'progress', [], expect.anything());
	});

	it.each([
		{ label: 'at exactly 30 000 ms', elapsedMs: 30_000 },
		{ label: 'after 31 000 ms', elapsedMs: 31_000 },
	])('should reset the run-start marker to null when Idle arrives $label after the seed', async ({ elapsedMs }) => {
		// Arrange
		const seed = buildProgressUpdate([], [1, 2], null);
		const robot = createMockRobot(RUN_END_DUID, 0, undefined, RvcOperationalState.OperationalState.Docked);
		robot.runStartSeededAtMs = GRACE_NOW - elapsedMs;
		const { platform } = createStatefulProgressPlatform(seed, false, [1, 2]);

		// Act
		await handleServiceAreaUpdate(robot, createRunEndMessage(OperationStatusCode.Idle), platform);

		// Assert
		expect(robot.runStartSeededAtMs).toBeNull();
	});

	it('should clear the pending seed when Idle and the robot has no runStartSeededAtMs field', async () => {
		// Arrange: mock robot without the field keeps the pre-grace behavior
		const seed = buildProgressUpdate([], [1, 2], null);
		const robot = createMockRobot(RUN_END_DUID, 0, undefined, RvcOperationalState.OperationalState.Docked);
		const { platform, service } = createStatefulProgressPlatform(seed, false, [1, 2]);

		// Act
		await handleServiceAreaUpdate(robot, createRunEndMessage(OperationStatusCode.Idle), platform);

		// Assert
		expect(service.setProgress).toHaveBeenCalledWith(RUN_END_DUID, []);
		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'progress', [], expect.anything());
	});

	it('should keep the seed through an Idle status and drop the marker on the first active status', async () => {
		// Arrange
		const seed = buildProgressUpdate([], [1, 2], null);
		const robot = createMockRobot(RUN_END_DUID, 0, undefined, RvcOperationalState.OperationalState.Docked);
		vi.mocked(robot.buildPendingProgressSeed).mockReturnValue(seed);
		robot.runStartSeededAtMs = GRACE_NOW;
		const { platform, service } = createStatefulProgressPlatform(seed, false, [1, 2]);

		// Act: Idle-coded status inside the grace window, then the first active status
		await handleServiceAreaUpdate(robot, createRunEndMessage(OperationStatusCode.Idle), platform);
		vi.setSystemTime(GRACE_NOW + 2_000);
		vi.mocked(robot.getAttribute).mockImplementation((_clusterId, attrName) =>
			attrName === 'operationalState' ? RvcOperationalState.OperationalState.Running : undefined,
		);
		await handleServiceAreaUpdate(robot, RUN_START_MESSAGE, platform);

		// Assert
		const setProgressCalls = vi.mocked(service.setProgress).mock.calls;
		expect(setProgressCalls).toContainEqual([RUN_END_DUID, seed]);
		expect(setProgressCalls.some((call) => call[1].length === 0)).toBe(false);
		const progressWrites = vi.mocked(robot.updateAttribute).mock.calls.filter((call) => call[1] === 'progress');
		expect(progressWrites.some((call) => Array.isArray(call[2]) && call[2].length === 0)).toBe(false);
		expect(robot.runStartSeededAtMs).toBeNull();
	});

	it('should reset the run-start marker to null when run end is detected', async () => {
		// Arrange: was actively cleaning, now Docked
		const robot = createMockRobot(RUN_END_DUID, 0, undefined, RvcOperationalState.OperationalState.Docked);
		robot.runStartSeededAtMs = GRACE_NOW - 1_000;
		const { platform } = createStatefulProgressPlatform(PENDING_PROGRESS, true, [1, 2]);

		// Act
		await handleServiceAreaUpdate(robot, createRunEndMessage(OperationStatusCode.Idle), platform);

		// Assert
		expect(robot.runStartSeededAtMs).toBeNull();
	});
});

describe('handleServiceAreaUpdate — run-end cleanup', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it.each([
		{
			label: 'Charging',
			operationalState: RvcOperationalState.OperationalState.Charging,
			state: OperationStatusCode.Charging,
		},
		{
			label: 'Docked',
			operationalState: RvcOperationalState.OperationalState.Docked,
			state: OperationStatusCode.ReturningDock,
		},
	])(
		'should clear currentArea and estimatedEndTime and finalize progress without touching selectedAreas when run ends in $label',
		async ({ operationalState, state }) => {
			// Arrange
			const robot = createMockRobot(RUN_END_DUID, 0, undefined, operationalState);
			const { platform, service } = createStatefulProgressPlatform(PENDING_PROGRESS, true);

			// Act
			await handleServiceAreaUpdate(robot, createRunEndMessage(state), platform);

			// Assert
			expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'currentArea', null, expect.anything());
			expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'estimatedEndTime', null, expect.anything());
			expect(service.getProgress(RUN_END_DUID)).toEqual([
				{ areaId: 0, status: ServiceArea.OperationalStatus.Completed },
				{ areaId: 1, status: ServiceArea.OperationalStatus.Skipped },
				{ areaId: 2, status: ServiceArea.OperationalStatus.Skipped },
				{ areaId: 3, status: ServiceArea.OperationalStatus.Skipped },
			]);
			expect(robot.updateAttribute).not.toHaveBeenCalledWith(
				ServiceArea.id,
				'selectedAreas',
				expect.anything(),
				expect.anything(),
			);
		},
	);

	it('should clear currentArea and estimatedEndTime and reset session timers on Running to Idle run end', async () => {
		// Arrange: operationalState moves Running -> Docked while the Idle status arrives
		const robot = createMockRobot(RUN_END_DUID, 0, undefined, RvcOperationalState.OperationalState.Docked);
		robot.operationSessionStartMs = 123;
		robot.operationPausedAccumMs = 500;
		robot.operationPausedSinceMs = 1;
		const { platform } = createStatefulProgressPlatform(PENDING_PROGRESS, true);

		// Act
		await handleServiceAreaUpdate(robot, createRunEndMessage(OperationStatusCode.Idle), platform);

		// Assert
		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'currentArea', null, expect.anything());
		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'estimatedEndTime', null, expect.anything());
		expect(robot.operationSessionStartMs).toBeNull();
		expect(robot.operationPausedAccumMs).toBe(0);
		expect(robot.operationPausedSinceMs).toBeNull();
	});

	it('should keep finalized progress visible after the following Docked/Charging poll', async () => {
		// Arrange
		const robot = createMockRobot(RUN_END_DUID, 0, undefined, RvcOperationalState.OperationalState.Docked);
		const { platform, service } = createStatefulProgressPlatform(PENDING_PROGRESS, true);
		await handleServiceAreaUpdate(robot, createRunEndMessage(OperationStatusCode.ReturningDock), platform);
		const finalized = service.getProgress(RUN_END_DUID);
		vi.mocked(service.getLastActivelyCleaningState).mockReturnValue(false);
		vi.mocked(service.setProgress).mockClear();

		// Act
		await handleServiceAreaUpdate(robot, createRunEndMessage(OperationStatusCode.Charging), platform);

		// Assert: early return path, no re-publish of progress
		expect(service.setProgress).not.toHaveBeenCalled();
		expect(service.getProgress(RUN_END_DUID)).toEqual(finalized);
	});

	it('should clear currentArea and estimatedEndTime when run ends with empty progress', async () => {
		// Arrange
		const robot = createMockRobot(RUN_END_DUID, 0, undefined, RvcOperationalState.OperationalState.Charging);
		const { platform, service } = createStatefulProgressPlatform([], true);

		// Act
		await handleServiceAreaUpdate(robot, createRunEndMessage(OperationStatusCode.Charging), platform);

		// Assert
		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'currentArea', null, expect.anything());
		expect(robot.updateAttribute).toHaveBeenCalledWith(ServiceArea.id, 'estimatedEndTime', null, expect.anything());
		expect(service.setProgress).not.toHaveBeenCalled();
	});

	it('should reset operation session timers when the run ends', async () => {
		// Arrange
		const robot = createMockRobot(RUN_END_DUID, 0, undefined, RvcOperationalState.OperationalState.Charging);
		robot.operationSessionStartMs = 123;
		robot.operationPausedAccumMs = 500;
		robot.operationPausedSinceMs = 1;
		const { platform } = createStatefulProgressPlatform(PENDING_PROGRESS, true);

		// Act
		await handleServiceAreaUpdate(robot, createRunEndMessage(OperationStatusCode.Charging), platform);

		// Assert
		expect(robot.operationSessionStartMs).toBeNull();
		expect(robot.operationPausedAccumMs).toBe(0);
		expect(robot.operationPausedSinceMs).toBeNull();
	});

	it.each([
		{ label: 'Running', operationalState: RvcOperationalState.OperationalState.Running },
		{ label: 'Paused', operationalState: RvcOperationalState.OperationalState.Paused },
	])(
		'should not clear currentArea or session timers while operationalState is still $label',
		async ({ operationalState }) => {
			// Arrange
			const robot = createMockRobot(RUN_END_DUID, 0, undefined, operationalState);
			robot.operationSessionStartMs = 123;
			robot.operationPausedAccumMs = 500;
			robot.operationPausedSinceMs = 1;
			const { platform } = createStatefulProgressPlatform(PENDING_PROGRESS, true, [0, 1, 2, 3]);

			// Act
			await handleServiceAreaUpdate(robot, RUN_START_MESSAGE, platform);

			// Assert
			expect(robot.updateAttribute).not.toHaveBeenCalledWith(ServiceArea.id, 'currentArea', null, expect.anything());
			expect(robot.operationSessionStartMs).toBe(123);
			expect(robot.operationPausedAccumMs).toBe(500);
			expect(robot.operationPausedSinceMs).toBe(1);
		},
	);
});
