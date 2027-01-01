import { AnsiLogger } from 'matterbridge/logger';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CleanModeSetting } from '../../behaviors/roborock.vacuum/core/CleanModeSetting.js';
import { CleanSequenceType } from '../../behaviors/roborock.vacuum/enums/CleanSequenceType.js';
import { DeviceError } from '../../errors/index.js';
import { RoborockIoTApi } from '../../roborockCommunication/api/iotClient.js';
import { AbstractMessageDispatcher } from '../../roborockCommunication/protocol/dispatcher/abstractMessageDispatcher.js';
import { V10MessageDispatcher } from '../../roborockCommunication/protocol/dispatcher/V10MessageDispatcher.js';
import { MessageRoutingService } from '../../services/messageRoutingService.js';
import { asPartial } from '../testUtils.js';

function createIntegrationLogger() {
	return { debug: vi.fn(), notice: vi.fn(), warn: vi.fn() } as Partial<AnsiLogger> as AnsiLogger;
}

describe('MessageRoutingService (integration)', () => {
	let logger: ReturnType<typeof createIntegrationLogger>;

	beforeEach(() => {
		logger = createIntegrationLogger();
	});

	it('throws when getting an unregistered MessageDispatcher', () => {
		const service = new MessageRoutingService(logger);
		expect(() => service.getMessageDispatcher('missing')).toThrow();
	});

	it('registers and returns a MessageDispatcher', () => {
		const service = new MessageRoutingService(logger);
		const duid = 'dev1';
		const mp: any = { some: 'processor' };
		service.registerMessageDispatcher(duid, mp);
		expect(service.getMessageDispatcher(duid)).toBe(mp);
	});

	it('throws when getCleanModeData returns no data', async () => {
		const duid = 'dev-nodata';
		const mp: any = { getCleanModeData: vi.fn(async () => undefined) };
		const service = new MessageRoutingService(logger);
		service.registerMessageDispatcher(duid, mp);
		await expect(service.getCleanModeData(duid)).rejects.toThrow();
	});
});

describe('MessageRoutingService', () => {
	let messageService: MessageRoutingService;
	let mockLogger: ReturnType<typeof createMockLogger>;
	let mockIotApi: ReturnType<typeof createMockIotApi>;
	let mockDispatcher: ReturnType<typeof createMockDispatcher>;

	function createMockLogger() {
		return asPartial<AnsiLogger>({
			debug: vi.fn(),
			info: vi.fn(),
			warn: vi.fn(),
			error: vi.fn(),
			notice: vi.fn(),
		});
	}

	function createMockIotApi(): any {
		return {
			getMapRoomDetail: vi.fn(),
			getCleaningSummaryForUpdatingDevice: vi.fn(),
			startScene: vi.fn(),
		};
	}

	function createMockDispatcher(): any {
		return {
			getCleanModeData: vi.fn(),
			changeCleanMode: vi.fn(),
			getRooms: vi.fn(),
			startCleaning: vi.fn(),
			startRoomCleaning: vi.fn(),
			pauseCleaning: vi.fn(),
			resumeCleaning: vi.fn(),
			goHome: vi.fn(),
			findMyRobot: vi.fn(),
			getCustomMessage: vi.fn(),
			sendCustomMessage: vi.fn(),
			getSerialNumber: vi.fn(),
			stopCleaning: vi.fn(),
			getMapInfoV2: vi.fn().mockResolvedValue(undefined),
			switchMap: vi.fn().mockResolvedValue(undefined),
			getRoomMapV2: vi.fn().mockResolvedValue(undefined),
			getHomeMap: vi.fn().mockResolvedValue(undefined),
			requestHomeMapPush: vi.fn().mockResolvedValue(undefined),
		};
	}

	beforeEach(() => {
		mockLogger = createMockLogger();
		mockIotApi = createMockIotApi();
		mockDispatcher = createMockDispatcher();
		messageService = new MessageRoutingService(mockLogger);
	});

	afterEach(() => {
		vi.clearAllMocks();
	});

	describe('Initialization', () => {
		it('should initialize with logger only', () => {
			expect(messageService).toBeDefined();
			expect(mockLogger.debug).not.toHaveBeenCalled();
		});

		it('should initialize with logger and iotApi', () => {
			const service = new MessageRoutingService(mockLogger, mockIotApi as RoborockIoTApi);
			expect(service).toBeDefined();
		});

		it('should set iotApi after initialization', () => {
			messageService.setIotApi(mockIotApi as RoborockIoTApi);
			expect(() => {
				messageService.setIotApi(mockIotApi);
			}).not.toThrow();
		});
	});

	describe('Processor Registration and Retrieval', () => {
		const testDuid = 'test-device-123';

		it('should register a message processor', () => {
			messageService.registerMessageDispatcher(testDuid, mockDispatcher as V10MessageDispatcher);
			expect(() => messageService.getMessageDispatcher(testDuid)).not.toThrow();
		});

		it('should retrieve registered processor', () => {
			messageService.registerMessageDispatcher(testDuid, mockDispatcher as V10MessageDispatcher);
			const processor = messageService.getMessageDispatcher(testDuid);
			expect(processor).toBe(mockDispatcher);
		});

		it('should throw DeviceError when processor not found', () => {
			expect(() => messageService.getMessageDispatcher('unknown-device')).toThrow(DeviceError);
			expect(() => messageService.getMessageDispatcher('unknown-device')).toThrow(
				'MessageDispatcher not initialized for device unknown-device',
			);
		});

		it('should allow multiple processors to be registered', () => {
			const mockProcessor2 = createMockDispatcher();
			messageService.registerMessageDispatcher('device-1', mockDispatcher as V10MessageDispatcher);
			messageService.registerMessageDispatcher('device-2', mockProcessor2 as V10MessageDispatcher);

			expect(messageService.getMessageDispatcher('device-1')).toBe(mockDispatcher);
			expect(messageService.getMessageDispatcher('device-2')).toBe(mockProcessor2);
		});
	});

	describe('getSerialNumber', () => {
		const testDuid = 'test-device-sn';

		beforeEach(() => {
			messageService.registerMessageDispatcher(testDuid, mockDispatcher as V10MessageDispatcher);
		});

		it('should return serial number from dispatcher', async () => {
			mockDispatcher.getSerialNumber.mockResolvedValue('SN-XYZ');

			const result = await messageService.getSerialNumber(testDuid);

			expect(result).toBe('SN-XYZ');
			expect(mockDispatcher.getSerialNumber).toHaveBeenCalledWith(testDuid);
		});

		it('should fallback to duid when dispatcher returns undefined', async () => {
			mockDispatcher.getSerialNumber.mockResolvedValue(undefined);

			const result = await messageService.getSerialNumber(testDuid);

			expect(result).toBe(testDuid);
		});

		it('should throw DeviceError when dispatcher not registered', async () => {
			await expect(messageService.getSerialNumber('unknown-device')).rejects.toThrow(DeviceError);
		});
	});

	describe('getCleanModeData', () => {
		const testDuid = 'test-device-456';
		const mockCleanMode = new CleanModeSetting(100, 200, 0, 302, CleanSequenceType.Persist);

		beforeEach(() => {
			messageService.registerMessageDispatcher(testDuid, mockDispatcher as V10MessageDispatcher);
		});

		it('should retrieve clean mode data successfully', async () => {
			mockDispatcher.getCleanModeData.mockResolvedValue(mockCleanMode);

			const result = await messageService.getCleanModeData(testDuid);

			expect(result).toEqual(mockCleanMode);
			expect(mockDispatcher.getCleanModeData).toHaveBeenCalledWith(testDuid);
			expect(mockLogger.notice).toHaveBeenCalledWith('MessageRoutingService - getCleanModeData');
		});

		it('should throw DeviceError when processor not found', async () => {
			await expect(messageService.getCleanModeData('unknown-device')).rejects.toThrow(DeviceError);
		});

		it('should propagate processor errors', async () => {
			mockDispatcher.getCleanModeData.mockRejectedValue(new Error('API failure'));

			await expect(messageService.getCleanModeData(testDuid)).rejects.toThrow('API failure');
		});
	});

	describe('changeCleanMode', () => {
		const testDuid = 'test-device-clean-mode';

		beforeEach(() => {
			messageService.registerMessageDispatcher(testDuid, mockDispatcher as V10MessageDispatcher);
		});

		it('should change clean mode successfully', async () => {
			const settings = new CleanModeSetting(105, 203, 0, 302, CleanSequenceType.Persist);
			await messageService.changeCleanMode(testDuid, settings);

			expect(mockDispatcher.changeCleanMode).toHaveBeenCalledWith(testDuid, settings);
			expect(mockLogger.notice).toHaveBeenCalledWith('MessageRoutingService - changeCleanMode');
		});

		it('should handle zero values in clean mode', async () => {
			const settings = new CleanModeSetting(0, 0, 0, 0, CleanSequenceType.Persist);
			await messageService.changeCleanMode(testDuid, settings);

			expect(mockDispatcher.changeCleanMode).toHaveBeenCalledWith(testDuid, settings);
		});

		it('should throw DeviceError when processor not found', async () => {
			const settings = new CleanModeSetting(105, 203, 0, 302, CleanSequenceType.Persist);
			await expect(messageService.changeCleanMode('unknown-device', settings)).rejects.toThrow(DeviceError);
		});
	});

	describe('startClean', () => {
		const testDuid = 'test-device-start-clean';

		beforeEach(() => {
			messageService.registerMessageDispatcher(testDuid, mockDispatcher as V10MessageDispatcher);
		});

		it('should start global clean when no areas selected', async () => {
			await messageService.startClean(testDuid, { type: 'global' });

			expect(mockDispatcher.startCleaning).toHaveBeenCalledWith(testDuid);
			expect(mockDispatcher.startRoomCleaning).not.toHaveBeenCalled();
			expect(mockLogger.notice).toHaveBeenCalledWith(expect.stringContaining('Start global cleaning'));
		});

		it('should start room-based clean with selected rooms', async () => {
			const selectedRooms = [16, 17];

			await messageService.startClean(testDuid, { type: 'room', roomIds: selectedRooms });

			expect(mockDispatcher.startRoomCleaning).toHaveBeenCalledWith(testDuid, selectedRooms, 1);
			expect(mockDispatcher.startCleaning).not.toHaveBeenCalled();
		});

		it('should start routine clean when routine is selected', async () => {
			mockIotApi.startScene = vi.fn().mockResolvedValue(undefined);
			messageService.setIotApi(mockIotApi);

			await messageService.startClean(testDuid, { type: 'routine', routineId: 1 });

			expect(mockIotApi.startScene).toHaveBeenCalledWith(1);
		});

		it('should fallback to room-based clean when room selected from routines', async () => {
			// When a routine area ID exists but also matches a room, it treats as room
			const selectedRooms = [999];
			await messageService.startClean(testDuid, { type: 'room', roomIds: selectedRooms });

			expect(mockDispatcher.startRoomCleaning).toHaveBeenCalledWith(testDuid, selectedRooms, 1);
		});

		it('should handle multiple room selection', async () => {
			const selectedRooms = [16, 17, 18, 19];

			await messageService.startClean(testDuid, { type: 'room', roomIds: selectedRooms });

			expect(mockDispatcher.startRoomCleaning).toHaveBeenCalledWith(testDuid, selectedRooms, 1);
		});
	});

	describe('pauseClean', () => {
		const testDuid = 'test-device-pause';

		beforeEach(() => {
			messageService.registerMessageDispatcher(testDuid, mockDispatcher as V10MessageDispatcher);
		});

		it('should pause cleaning operation', async () => {
			await messageService.pauseClean(testDuid);

			expect(mockDispatcher.pauseCleaning).toHaveBeenCalledWith(testDuid);
			expect(mockLogger.debug).toHaveBeenCalledWith('MessageRoutingService - pauseClean');
		});

		it('should throw DeviceError when processor not found', async () => {
			await expect(messageService.pauseClean('unknown-device')).rejects.toThrow(DeviceError);
		});
	});

	describe('resumeClean', () => {
		const testDuid = 'test-device-resume';

		beforeEach(() => {
			messageService.registerMessageDispatcher(testDuid, mockDispatcher as V10MessageDispatcher);
		});

		it('should resume cleaning operation', async () => {
			await messageService.resumeClean(testDuid);

			expect(mockDispatcher.resumeCleaning).toHaveBeenCalledWith(testDuid);
			expect(mockLogger.debug).toHaveBeenCalledWith('MessageRoutingService - resumeClean');
		});

		it('should throw DeviceError when processor not found', async () => {
			await expect(messageService.resumeClean('unknown-device')).rejects.toThrow(DeviceError);
		});
	});

	describe('stopAndGoHome', () => {
		const testDuid = 'test-device-stop';

		beforeEach(() => {
			messageService.registerMessageDispatcher(testDuid, mockDispatcher as V10MessageDispatcher);
		});

		it('should stop cleaning and return to dock', async () => {
			await messageService.stopAndGoHome(testDuid);

			expect(mockDispatcher.goHome).toHaveBeenCalledWith(testDuid);
			expect(mockLogger.debug).toHaveBeenCalledWith('MessageRoutingService - stopAndGoHome');
		});

		it('should throw DeviceError when processor not found', async () => {
			await expect(messageService.stopAndGoHome('unknown-device')).rejects.toThrow(DeviceError);
		});
	});

	describe('playSoundToLocate', () => {
		const testDuid = 'test-device-locate';

		beforeEach(() => {
			messageService.registerMessageDispatcher(testDuid, mockDispatcher as V10MessageDispatcher);
		});

		it('should play sound to locate vacuum', async () => {
			await messageService.playSoundToLocate(testDuid);

			expect(mockDispatcher.findMyRobot).toHaveBeenCalledWith(testDuid);
			expect(mockLogger.debug).toHaveBeenCalledWith('MessageRoutingService - findMe');
		});

		it('should throw DeviceError when processor not found', async () => {
			await expect(messageService.playSoundToLocate('unknown-device')).rejects.toThrow(DeviceError);
		});
	});

	describe('clearAll', () => {
		it('should clear all processors and MQTT devices', () => {
			const testDuid1 = 'device-1';
			const testDuid2 = 'device-2';

			messageService.registerMessageDispatcher(testDuid1, mockDispatcher as V10MessageDispatcher);
			messageService.registerMessageDispatcher(testDuid2, mockDispatcher as V10MessageDispatcher);

			messageService.clearAll();

			expect(() => messageService.getMessageDispatcher(testDuid1)).toThrow(DeviceError);
			expect(() => messageService.getMessageDispatcher(testDuid2)).toThrow(DeviceError);
			expect(mockLogger.debug).toHaveBeenCalledWith('MessageRoutingService - All data cleared');
		});

		it('should be safe to call multiple times', () => {
			messageService.clearAll();
			messageService.clearAll();

			expect(() => {
				messageService.clearAll();
			}).not.toThrow();
		});

		it('should clear empty service without errors', () => {
			const newService = new MessageRoutingService(mockLogger);
			expect(() => {
				newService.clearAll();
			}).not.toThrow();
		});
	});

	describe('Integration Scenarios', () => {
		const testDuid = 'integration-device';

		beforeEach(() => {
			messageService.registerMessageDispatcher(testDuid, mockDispatcher);
			messageService.setIotApi(mockIotApi);
		});

		it('should complete full cleaning workflow', async () => {
			const selectedRooms = [16, 17];

			// Start room clean
			await messageService.startClean(testDuid, { type: 'room', roomIds: [16, 17] });
			expect(mockDispatcher.startRoomCleaning).toHaveBeenCalledWith(testDuid, selectedRooms, 1);

			// Pause
			await messageService.pauseClean(testDuid);
			expect(mockDispatcher.pauseCleaning).toHaveBeenCalledWith(testDuid);
			// Resume
			await messageService.resumeClean(testDuid);
			expect(mockDispatcher.resumeCleaning).toHaveBeenCalledWith(testDuid);

			// Stop and go home
			await messageService.stopAndGoHome(testDuid);
			expect(mockDispatcher.goHome).toHaveBeenCalledWith(testDuid);
		});

		it('should handle clean mode adjustment workflow', async () => {
			const mockCleanMode = new CleanModeSetting(101, 202, 0, 302, CleanSequenceType.Persist);

			mockDispatcher.getCleanModeData.mockResolvedValue(mockCleanMode);

			// Get current clean mode
			const currentMode = await messageService.getCleanModeData(testDuid);
			expect(currentMode).toEqual(mockCleanMode);

			// Change clean mode
			const settings = new CleanModeSetting(105, 203, 0, 302, CleanSequenceType.Persist);
			await messageService.changeCleanMode(testDuid, settings);
			expect(mockDispatcher.changeCleanMode).toHaveBeenCalledWith(testDuid, settings);
		});
	});

	describe('new PR #125 methods', () => {
		const testDuid = 'pr125-device';

		beforeEach(() => {
			messageService.registerMessageDispatcher(testDuid, mockDispatcher as V10MessageDispatcher);
		});

		it('getMapInfoV2 delegates to dispatcher.getMapInfoV2', async () => {
			await messageService.getMapInfoV2(testDuid);
			expect(mockDispatcher.getMapInfoV2).toHaveBeenCalledWith(testDuid);
		});

		it('switchMap logs and delegates to dispatcher.switchMap', async () => {
			await messageService.switchMap(testDuid, 3);
			expect(mockDispatcher.switchMap).toHaveBeenCalledWith(testDuid, 3);
			expect(mockLogger.notice).toHaveBeenCalledWith(expect.stringContaining('switchMap'));
		});

		it('getRoomMapV2 delegates to dispatcher.getRoomMapV2', async () => {
			await messageService.getRoomMapV2(testDuid, 2);
			expect(mockDispatcher.getRoomMapV2).toHaveBeenCalledWith(testDuid, 2);
		});

		it('getRoomIdFromMap returns vacuumRoom from dispatcher.getHomeMap', async () => {
			mockDispatcher.getHomeMap.mockResolvedValue({ vacuumRoom: 42 });
			const result = await messageService.getRoomIdFromMap(testDuid);
			expect(result).toBe(42);
			expect(mockDispatcher.getHomeMap).toHaveBeenCalledWith(testDuid);
		});

		it('getRoomIdFromMap returns undefined when getHomeMap returns undefined data', async () => {
			mockDispatcher.getHomeMap.mockResolvedValue(undefined);
			const result = await messageService.getRoomIdFromMap(testDuid);
			expect(result).toBeUndefined();
		});
	});

	describe('Error Handling', () => {
		const testDuid = 'error-device';

		beforeEach(() => {
			messageService.registerMessageDispatcher(testDuid, mockDispatcher);
		});

		it('should propagate MessageDispatcher errors', async () => {
			const error = new Error('Communication timeout');
			mockDispatcher.startCleaning.mockRejectedValue(error);

			await expect(messageService.startClean(testDuid, { type: 'global' })).rejects.toThrow('Communication timeout');
		});

		it('should throw DeviceError when routine requires iotApi but not initialized', async () => {
			const serviceWithoutApi = new MessageRoutingService(mockLogger);
			serviceWithoutApi.registerMessageDispatcher(testDuid, mockDispatcher);

			await expect(serviceWithoutApi.startClean(testDuid, { type: 'routine', routineId: 123 })).rejects.toThrow(
				DeviceError,
			);
			await expect(serviceWithoutApi.startClean(testDuid, { type: 'routine', routineId: 123 })).rejects.toThrow(
				'IoT API must be initialized to start scene',
			);
		});

		it('should throw meaningful errors for missing processors', async () => {
			const unknownDuid = 'non-existent-device';

			await expect(messageService.getCleanModeData(unknownDuid)).rejects.toThrow(
				`MessageDispatcher not initialized for device ${unknownDuid}`,
			);
			await expect(messageService.startClean(unknownDuid, { type: 'global' })).rejects.toThrow(
				`MessageDispatcher not initialized for device ${unknownDuid}`,
			);
			await expect(messageService.pauseClean(unknownDuid)).rejects.toThrow(
				`MessageDispatcher not initialized for device ${unknownDuid}`,
			);
		});
	});

	describe('requestHomeMapPush', () => {
		const testDuid = 'test-device-123';

		it('should call dispatcher.requestHomeMapPush(duid) and resolve', async () => {
			// Arrange
			messageService.registerMessageDispatcher(testDuid, mockDispatcher);
			mockDispatcher.requestHomeMapPush.mockResolvedValue(undefined);

			// Act
			await messageService.requestHomeMapPush(testDuid);

			// Assert
			expect(mockDispatcher.requestHomeMapPush).toHaveBeenCalledWith(testDuid);
			expect(mockDispatcher.getHomeMap).not.toHaveBeenCalled();
		});

		it('should propagate rejection from dispatcher when requestHomeMapPush rejects', async () => {
			// Arrange
			const error = new Error('RPC failed');
			messageService.registerMessageDispatcher(testDuid, mockDispatcher);
			mockDispatcher.requestHomeMapPush.mockRejectedValue(error);

			// Act & Assert
			await expect(messageService.requestHomeMapPush(testDuid)).rejects.toThrow('RPC failed');
		});

		it('should resolve without error when dispatcher has no requestHomeMapPush method', async () => {
			// Arrange
			delete mockDispatcher.requestHomeMapPush;
			messageService.registerMessageDispatcher(testDuid, mockDispatcher);

			// Act & Assert
			await expect(messageService.requestHomeMapPush(testDuid)).resolves.toBeUndefined();
		});

		it('should throw DeviceError when dispatcher not registered', async () => {
			// Act & Assert
			await expect(messageService.requestHomeMapPush('unregistered-duid')).rejects.toThrow(DeviceError);
			await expect(messageService.requestHomeMapPush('unregistered-duid')).rejects.toThrow(
				'MessageDispatcher not initialized for device unregistered-duid',
			);
		});
	});

	describe('getConsumableStatus', () => {
		const testDuid = 'test-device-consumable';

		it('should delegate to dispatcher.getConsumableStatus when dispatcher implements it', async () => {
			// Arrange
			const mockDispatcherWithConsumable = asPartial<AbstractMessageDispatcher>({
				getConsumableStatus: vi.fn().mockResolvedValue({ filterWorkTimeSec: 100000 }),
			});
			messageService.registerMessageDispatcher(testDuid, mockDispatcherWithConsumable);

			// Act
			const result = await messageService.getConsumableStatus(testDuid);

			// Assert
			expect(result).toEqual({ filterWorkTimeSec: 100000 });
			expect(mockDispatcherWithConsumable.getConsumableStatus).toHaveBeenCalledWith(testDuid);
		});

		it('should resolve to undefined when dispatcher does not implement getConsumableStatus', async () => {
			// Arrange
			const mockDispatcherWithout = asPartial<AbstractMessageDispatcher>({});
			messageService.registerMessageDispatcher(testDuid, mockDispatcherWithout);

			// Act
			const result = await messageService.getConsumableStatus(testDuid);

			// Assert
			expect(result).toBeUndefined();
		});

		it('should throw DeviceError when dispatcher not registered', async () => {
			// Act & Assert
			await expect(messageService.getConsumableStatus('unregistered-duid')).rejects.toThrow(DeviceError);
		});
	});

	describe('resetFilterConsumable', () => {
		const testDuid = 'test-device-reset-filter';

		it('should delegate to dispatcher.resetFilterConsumable when dispatcher implements it', async () => {
			// Arrange
			const mockDispatcherWithReset = asPartial<AbstractMessageDispatcher>({
				resetFilterConsumable: vi.fn().mockResolvedValue(undefined),
			});
			messageService.registerMessageDispatcher(testDuid, mockDispatcherWithReset);

			// Act
			await messageService.resetFilterConsumable(testDuid);

			// Assert
			expect(mockDispatcherWithReset.resetFilterConsumable).toHaveBeenCalledWith(testDuid);
		});

		it('should resolve without throwing when dispatcher does not implement resetFilterConsumable', async () => {
			// Arrange
			const mockDispatcherWithout = asPartial<AbstractMessageDispatcher>({});
			messageService.registerMessageDispatcher(testDuid, mockDispatcherWithout);

			// Act & Assert
			await expect(messageService.resetFilterConsumable(testDuid)).resolves.not.toThrow();
		});

		it('should throw DeviceError when dispatcher not registered', async () => {
			// Act & Assert
			await expect(messageService.resetFilterConsumable('unregistered-duid')).rejects.toThrow(DeviceError);
		});
	});
});
