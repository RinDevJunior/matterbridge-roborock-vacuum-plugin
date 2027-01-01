import { AnsiLogger } from 'matterbridge/logger';
import { ServiceArea } from 'matterbridge/matter/clusters';
import type { LocalStorage } from 'node-persist';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { SCENE_AREA_ID_MIN } from '../../constants/index.js';
import type { RoomIndexMap } from '../../core/application/models/index.js';
import type { ConsumableStatus } from '../../model/ConsumableStatus.js';
import type { PlatformConfigManager } from '../../platform/platformConfigManager.js';
import { RoborockAuthenticateApi } from '../../roborockCommunication/api/authClient.js';
import { Device, UserData } from '../../roborockCommunication/models/index.js';
import { AreaManagementService } from '../../services/areaManagementService.js';
import { AuthenticationCoordinator } from '../../services/authentication/AuthenticationCoordinator.js';
import { DeviceManagementService } from '../../services/deviceManagementService.js';
import { MessageRoutingService } from '../../services/messageRoutingService.js';
import { PollingService } from '../../services/pollingService.js';
import { RoborockService } from '../../services/roborockService.js';
import { ServiceContainer } from '../../services/serviceContainer.js';
import { asPartial, asType } from '../testUtils.js';

describe('RoborockService - Comprehensive Coverage', () => {
	let service: RoborockService;
	let mockLogger: Partial<AnsiLogger>;
	let mockContainer: Partial<ServiceContainer>;
	let mockAuthCoordinator: Partial<AuthenticationCoordinator>;
	let mockDeviceService: Partial<DeviceManagementService>;
	let mockAreaService: Partial<AreaManagementService>;
	let mockMessageService: Partial<MessageRoutingService>;
	let mockPollingService: Partial<PollingService>;
	let mockPersist: Partial<LocalStorage>;
	let mockConfigManager: Partial<PlatformConfigManager>;

	beforeEach(() => {
		mockLogger = {
			debug: vi.fn(),
			info: vi.fn(),
			warn: vi.fn(),
			error: vi.fn(),
			notice: vi.fn(),
		};

		mockAuthCoordinator = {
			authenticate: vi.fn(),
		};

		mockDeviceService = {
			listDevices: vi.fn(),
			getHomeDataForUpdating: vi.fn(),
			setIotApi: vi.fn(),
			setAuthentication: vi.fn(),
			stopService: vi.fn(),
		};

		mockAreaService = {
			setSelectedAreas: vi.fn(),
			getSelectedAreas: vi.fn(),
			setSupportedAreas: vi.fn(),
			setSupportedAreaIndexMap: vi.fn(),
			setSupportedRoutines: vi.fn(),
			getSupportedAreas: vi.fn(),
			getSupportedAreasIndexMap: vi.fn(),
			getSupportedRoutines: vi.fn(),
			getMapInfo: vi.fn(),
			getRoomMap: vi.fn(),
			getScenes: vi.fn(),
			startScene: vi.fn(),
			setIotApi: vi.fn(),
			clearAll: vi.fn(),
		};

		mockMessageService = {
			getCleanModeData: vi.fn(),
			changeCleanMode: vi.fn(),
			startClean: vi.fn().mockResolvedValue(undefined),
			pauseClean: vi.fn(),
			stopAndGoHome: vi.fn(),
			resumeClean: vi.fn(),
			stopClean: vi.fn().mockResolvedValue(undefined),
			playSoundToLocate: vi.fn(),
			setIotApi: vi.fn(),
			getMapInfo: vi.fn(),
			clearAll: vi.fn(),
			getSerialNumber: vi.fn().mockResolvedValue('SN-ABC'),
			getConsumableStatus: vi.fn(),
			resetFilterConsumable: vi.fn(),
		};
		mockPollingService = {
			activateDeviceNotifyOverLocal: vi.fn(),
			activateConsumablePollingOverLocal: vi.fn(),
			requestStatusOnce: vi.fn().mockResolvedValue(undefined),
			requestStatusOnUpdate: vi.fn().mockResolvedValue(undefined),
			requestConsumableStatusOnce: vi.fn().mockResolvedValue(undefined),
			stopPolling: vi.fn(),
			shutdown: vi.fn(),
		};
		mockContainer = {
			getAuthenticationCoordinator: vi.fn().mockReturnValue(mockAuthCoordinator),
			getDeviceManagementService: vi.fn().mockReturnValue(mockDeviceService),
			getAreaManagementService: vi.fn().mockReturnValue(mockAreaService),
			getMessageRoutingService: vi.fn().mockReturnValue(mockMessageService),
			getPollingService: vi.fn().mockReturnValue(mockPollingService),
			getConnectionService: vi.fn().mockReturnValue({
				initializeMessageClient: vi.fn(),
				initializeMessageClientForLocal: vi.fn().mockResolvedValue(false),
				setDeviceNotify: vi.fn(),
			}),
			setUserData: vi.fn(),
			getIotApi: vi.fn(),
			synchronizeMessageClients: vi.fn(),
			destroy: vi.fn(),
		};

		mockPersist = {
			init: vi.fn().mockResolvedValue(undefined),
			getItem: vi.fn().mockResolvedValue(undefined),
			setItem: vi.fn().mockResolvedValue(undefined),
		};

		mockConfigManager = {
			username: 'testuser',
			password: 'testpass',
			verificationCode: undefined,
			authenticationMethod: 'Password',
			isFilterMonitoringEnabled: true,
		};

		service = new RoborockService(
			{
				refreshInterval: 10,
				baseUrl: 'https://api.roborock.com',
				persist: mockPersist as LocalStorage,
				configManager: mockConfigManager as PlatformConfigManager,
				container: mockContainer as ServiceContainer,
				toastMessage: vi.fn(),
			},
			mockLogger as AnsiLogger,
			mockConfigManager as PlatformConfigManager,
		);
	});

	describe('Constructor and Initialization', () => {
		it('should create service with default factories when not provided', () => {
			const defaultService = new RoborockService(
				{
					refreshInterval: 10,
					baseUrl: 'https://api.roborock.com',
					persist: mockPersist as LocalStorage,
					configManager: mockConfigManager as PlatformConfigManager,
					container: mockContainer as ServiceContainer,
					toastMessage: vi.fn(),
				},
				mockLogger as AnsiLogger,
				mockConfigManager as PlatformConfigManager,
			);

			expect(defaultService).toBeInstanceOf(RoborockService);
		});

		it('should create service without injected container', () => {
			const defaultService = new RoborockService(
				{
					refreshInterval: 10,
					baseUrl: 'https://api.roborock.com',
					persist: mockPersist as LocalStorage,
					configManager: mockConfigManager as PlatformConfigManager,
					toastMessage: vi.fn(),
				},
				mockLogger as AnsiLogger,
				mockConfigManager as PlatformConfigManager,
			);

			expect(defaultService).toBeInstanceOf(RoborockService);
		});

		it('should create service with custom factories', () => {
			const customAuthFactory = vi.fn((logger: AnsiLogger) => new RoborockAuthenticateApi(logger));

			const customService = new RoborockService(
				{
					authenticateApiFactory: customAuthFactory,
					refreshInterval: 20000,
					baseUrl: 'https://custom-api.roborock.com',
					persist: mockPersist as LocalStorage,
					configManager: mockConfigManager as PlatformConfigManager,
					container: mockContainer as ServiceContainer,
					toastMessage: vi.fn(),
				},
				mockLogger as AnsiLogger,
				mockConfigManager as PlatformConfigManager,
			);

			expect(customService).toBeInstanceOf(RoborockService);
		});

		it('should create service with custom base URL', () => {
			const customService = new RoborockService(
				{
					refreshInterval: 15000,
					baseUrl: 'https://another-api.roborock.com',
					persist: mockPersist as LocalStorage,
					configManager: mockConfigManager as PlatformConfigManager,
					container: mockContainer as ServiceContainer,
					toastMessage: vi.fn(),
				},
				mockLogger as AnsiLogger,
				mockConfigManager as PlatformConfigManager,
			);

			expect(customService).toBeInstanceOf(RoborockService);
		});

		it('activateDeviceNotify delegates to device service', () => {
			const device: Device = { duid: 'test-duid' } as Device;

			// Test that method exists and doesn't throw with basic call
			expect(() => {
				service.activateDeviceNotify(device);
			}).not.toThrow();
		});
	});

	describe('Authentication', () => {
		it('should authenticate with password flow', async () => {
			vi.mocked(mockAuthCoordinator.authenticate)?.mockResolvedValue(
				asPartial<UserData>({
					nickname: 'Test User',
					username: 'testuser',
				}),
			);

			const result = await service.authenticate();

			expect(result.shouldContinue).toBe(true);
			expect(result.userData).toBeDefined();
			expect(mockAuthCoordinator.authenticate).toHaveBeenCalledWith('Password', {
				username: 'testuser',
				password: 'testpass',
				verificationCode: undefined,
			});
		});

		it('should authenticate with verification code flow', async () => {
			const mockConfigWith2FA = {
				username: 'testuser',
				password: 'testpass',
				verificationCode: '123456',
				authenticationMethod: 'VerificationCode',
			};
			const serviceWith2FA = new RoborockService(
				{
					refreshInterval: 10,
					baseUrl: 'https://api.roborock.com',
					persist: mockPersist as LocalStorage,
					configManager: asType<PlatformConfigManager>(mockConfigWith2FA),
					container: mockContainer as ServiceContainer,
					toastMessage: vi.fn(),
				},
				mockLogger as AnsiLogger,
				asType<PlatformConfigManager>(mockConfigWith2FA),
			);

			vi.mocked(mockAuthCoordinator.authenticate)?.mockResolvedValue(
				asPartial<UserData>({
					nickname: 'Test User',
					username: 'testuser',
				}),
			);

			const result = await serviceWith2FA.authenticate();

			expect(result.shouldContinue).toBe(true);
			expect(result.userData).toBeDefined();
			expect(mockAuthCoordinator.authenticate).toHaveBeenCalledWith('VerificationCode', {
				username: 'testuser',
				password: 'testpass',
				verificationCode: '123456',
			});
		});

		it('should return false when authentication fails', async () => {
			vi.mocked(mockAuthCoordinator.authenticate)?.mockRejectedValue(new Error('Auth failed'));

			const result = await service.authenticate();

			expect(result.shouldContinue).toBe(false);
			expect(result.userData).toBeUndefined();
			expect(mockLogger.error).toHaveBeenCalledWith('Authentication failed: Auth failed');
		});

		it('should return false when userData is undefined', async () => {
			vi.mocked(mockAuthCoordinator.authenticate)?.mockResolvedValue(undefined);

			const result = await service.authenticate();

			expect(result.shouldContinue).toBe(false);
			expect(result.userData).toBeUndefined();
			expect(mockLogger.info).toHaveBeenCalledWith('Authentication incomplete. Further action required (e.g., 2FA).');
		});
	});

	describe('stopClean', () => {
		it('should delegate to messageRoutingService.stopClean', async () => {
			await service.stopClean('duid-1');
			expect(mockMessageService.stopClean).toHaveBeenCalledWith('duid-1');
		});
	});

	describe('getSerialNumber', () => {
		it('should delegate to messageRoutingService.getSerialNumber', async () => {
			vi.mocked(mockMessageService.getSerialNumber)?.mockResolvedValue('SN-ABC');

			const result = await service.getSerialNumber('duid-1');

			expect(result).toBe('SN-ABC');
			expect(mockMessageService.getSerialNumber).toHaveBeenCalledWith('duid-1');
		});
	});

	describe('requestDeviceStatusOnce', () => {
		it('should delegate to pollingService.requestStatusOnce', async () => {
			vi.mocked(mockPollingService.requestStatusOnce as ReturnType<typeof vi.fn>)?.mockResolvedValue(undefined);

			await service.requestDeviceStatusOnce('duid-1');

			expect(mockPollingService.requestStatusOnce).toHaveBeenCalledWith('duid-1');
		});
	});

	describe('setDeviceNotify', () => {
		it('should set deviceNotify and delegate to pollingService and connectionService', () => {
			const cb = vi.fn();
			service.setDeviceNotify(cb);
			expect(service.deviceNotify).toBe(cb);
		});
	});

	describe('initializeMessageClientForLocal', () => {
		it('should delegate to connectionService and return its result', async () => {
			const mockConnectionService = vi.mocked(mockContainer.getConnectionService)?.();
			vi.mocked(mockConnectionService?.initializeMessageClientForLocal)?.mockResolvedValue(true);

			const result = await service.initializeMessageClientForLocal(asPartial<Device>({ duid: 'duid-1' }));
			expect(result).toBe(true);
		});
	});

	describe('startClean - buildCleanCommand branches', () => {
		const duid = 'test-duid';

		function makeArea(areaId: number, mapId: number, name = ''): ServiceArea.Area {
			return asPartial<ServiceArea.Area>({
				areaId,
				mapId,
				areaInfo: new ServiceArea.AreaInfo({
					locationInfo: { locationName: name, floorNumber: 0, areaType: 1 },
					landmarkInfo: null,
				}),
			});
		}

		it('should send routine command when selected area matches a routine', async () => {
			const routineAreaId = SCENE_AREA_ID_MIN + 10;
			vi.mocked(mockAreaService.getSelectedAreas)?.mockReturnValue([routineAreaId]);
			vi.mocked(mockAreaService.getSupportedRoutines)?.mockReturnValue([makeArea(routineAreaId, 0)]);
			vi.mocked(mockAreaService.getSupportedAreas)?.mockReturnValue([]);
			vi.mocked(mockAreaService.getSupportedAreasIndexMap)?.mockReturnValue(undefined);

			await service.startClean(duid);

			expect(mockMessageService.startClean).toHaveBeenCalledWith(
				duid,
				expect.objectContaining({ type: 'routine', routineId: 10 }),
			);
		});

		it('should send global command when no areas are selected', async () => {
			vi.mocked(mockAreaService.getSelectedAreas)?.mockReturnValue([]);
			vi.mocked(mockAreaService.getSupportedRoutines)?.mockReturnValue([]);
			vi.mocked(mockAreaService.getSupportedAreas)?.mockReturnValue([makeArea(1, 1), makeArea(2, 1)]);
			vi.mocked(mockAreaService.getSupportedAreasIndexMap)?.mockReturnValue(undefined);

			await service.startClean(duid);

			expect(mockMessageService.startClean).toHaveBeenCalledWith(duid, { type: 'global' });
		});

		it('should send global command when all rooms in active map are selected', async () => {
			const room1 = makeArea(1, 1);
			const room2 = makeArea(2, 1);
			const indexMap = asPartial<RoomIndexMap>({ getRoomId: vi.fn().mockImplementation((id: number) => id + 100) });

			vi.mocked(mockAreaService.getSelectedAreas)?.mockReturnValue([1, 2]);
			vi.mocked(mockAreaService.getSupportedRoutines)?.mockReturnValue([]);
			vi.mocked(mockAreaService.getSupportedAreas)?.mockReturnValue([room1, room2]);
			vi.mocked(mockAreaService.getSupportedAreasIndexMap)?.mockReturnValue(indexMap);

			await service.startClean(duid);

			expect(mockMessageService.startClean).toHaveBeenCalledWith(duid, { type: 'global' });
		});

		it('should send room command when specific rooms are selected (not all)', async () => {
			const room1 = makeArea(1, 1);
			const room2 = makeArea(2, 1);
			const room3 = makeArea(3, 1);
			const indexMap = asPartial<RoomIndexMap>({ getRoomId: vi.fn().mockImplementation((id: number) => id + 100) });

			vi.mocked(mockAreaService.getSelectedAreas)?.mockReturnValue([1]);
			vi.mocked(mockAreaService.getSupportedRoutines)?.mockReturnValue([]);
			vi.mocked(mockAreaService.getSupportedAreas)?.mockReturnValue([room1, room2, room3]);
			vi.mocked(mockAreaService.getSupportedAreasIndexMap)?.mockReturnValue(indexMap);

			await service.startClean(duid);

			expect(mockMessageService.startClean).toHaveBeenCalledWith(
				duid,
				expect.objectContaining({ type: 'room', roomIds: [101] }),
			);
		});

		it('should send global command when selected area has no matching room in indexMap', async () => {
			const room1 = makeArea(1, 1);
			const indexMap = asPartial<RoomIndexMap>({ getRoomId: vi.fn().mockReturnValue(undefined) });

			vi.mocked(mockAreaService.getSelectedAreas)?.mockReturnValue([1]);
			vi.mocked(mockAreaService.getSupportedRoutines)?.mockReturnValue([]);
			vi.mocked(mockAreaService.getSupportedAreas)?.mockReturnValue([room1]);
			vi.mocked(mockAreaService.getSupportedAreasIndexMap)?.mockReturnValue(indexMap);

			await service.startClean(duid);

			expect(mockMessageService.startClean).toHaveBeenCalledWith(duid, { type: 'global' });
		});
	});

	describe('getConsumableStatus', () => {
		it('should delegate to messageRoutingService.getConsumableStatus', async () => {
			vi.mocked(mockMessageService.getConsumableStatus as ReturnType<typeof vi.fn>)?.mockResolvedValue({
				filterWorkTimeSec: 100000,
			});

			const result = await service.getConsumableStatus('duid-1');

			expect(result).toEqual({ filterWorkTimeSec: 100000 });
			expect(mockMessageService.getConsumableStatus).toHaveBeenCalledWith('duid-1');
		});
	});

	describe('resetFilterConsumable', () => {
		it('should delegate to messageRoutingService.resetFilterConsumable', async () => {
			await service.resetFilterConsumable('duid-1');
			expect(mockMessageService.resetFilterConsumable).toHaveBeenCalledWith('duid-1');
		});
	});

	describe('activateDeviceNotify - consumable polling', () => {
		it('should call pollingService.activateConsumablePollingOverLocal with device and callback', () => {
			const device: Device = { duid: 'test-duid' } as Device;

			service.activateDeviceNotify(device);

			expect(mockPollingService.activateConsumablePollingOverLocal).toHaveBeenCalledWith(device, expect.any(Function));
		});

		it('should invoke callback with ConsumableUpdate notification when consumable status received', () => {
			const device: Device = { duid: 'test-duid' } as Device;
			const capturedCallbacks: ((duid: string, status: ConsumableStatus) => void)[] = [];

			vi.mocked(mockPollingService.activateConsumablePollingOverLocal)?.mockImplementation((_d, cb) => {
				capturedCallbacks.push(cb);
			});

			service.setDeviceNotify(vi.fn());
			service.activateDeviceNotify(device);

			expect(capturedCallbacks.length).toBe(1);
			const callback = capturedCallbacks[0];
			callback('test-duid', { filterWorkTimeSec: 100000 });
			expect(service.deviceNotify).toHaveBeenCalledWith({
				type: expect.stringContaining('ConsumableUpdate'),
				data: { duid: 'test-duid', filterWorkTimeSec: 100000 },
			});
		});

		it('should forward filterConditionPercent in the ConsumableUpdate payload when a Q10 status is received', () => {
			const device: Device = { duid: 'test-duid' } as Device;
			const capturedCallbacks: ((duid: string, status: ConsumableStatus) => void)[] = [];

			vi.mocked(mockPollingService.activateConsumablePollingOverLocal)?.mockImplementation((_d, cb) => {
				capturedCallbacks.push(cb);
			});

			service.setDeviceNotify(vi.fn());
			service.activateDeviceNotify(device);

			expect(capturedCallbacks.length).toBe(1);
			const callback = capturedCallbacks[0];
			callback('test-duid', { filterConditionPercent: 42 });
			expect(service.deviceNotify).toHaveBeenCalledWith({
				type: expect.stringContaining('ConsumableUpdate'),
				data: { duid: 'test-duid', filterConditionPercent: 42 },
			});
		});

		it('should not throw when deviceNotify is undefined', () => {
			const device: Device = { duid: 'test-duid' } as Device;
			const capturedCallbacks: ((duid: string, status: ConsumableStatus) => void)[] = [];

			vi.mocked(mockPollingService.activateConsumablePollingOverLocal)?.mockImplementation((_d, cb) => {
				capturedCallbacks.push(cb);
			});

			service.activateDeviceNotify(device);
			// Don't set deviceNotify, leave it undefined

			expect(capturedCallbacks.length).toBe(1);
			const callback = capturedCallbacks[0];
			expect(() => {
				callback('test-duid', { filterWorkTimeSec: 100000 });
			}).not.toThrow();
		});

		it('should NOT call activateConsumablePollingOverLocal when isFilterMonitoringEnabled is false', () => {
			const device: Device = { duid: 'test-duid-no-monitoring' } as Device;
			const disabledConfigManager = {
				...mockConfigManager,
				isFilterMonitoringEnabled: false,
			};

			const serviceWithDisabledFlag = new RoborockService(
				{
					refreshInterval: 10,
					baseUrl: 'https://api.roborock.com',
					persist: mockPersist as LocalStorage,
					configManager: asType<PlatformConfigManager>(disabledConfigManager),
					container: mockContainer as ServiceContainer,
					toastMessage: vi.fn(),
				},
				mockLogger as AnsiLogger,
				asType<PlatformConfigManager>(disabledConfigManager),
			);

			const callCountBefore = vi.mocked(mockPollingService.activateConsumablePollingOverLocal)?.mock.calls.length ?? 0;
			serviceWithDisabledFlag.activateDeviceNotify(device);
			const callCountAfter = vi.mocked(mockPollingService.activateConsumablePollingOverLocal)?.mock.calls.length ?? 0;

			expect(callCountAfter).toBe(callCountBefore);
		});
	});

	describe('activateDeviceNotify - startup status read', () => {
		it('should call requestStatusOnUpdate once with the device duid when activateDeviceNotify runs', () => {
			const device: Device = { duid: 'test-duid' } as Device;

			service.activateDeviceNotify(device);

			expect(mockPollingService.requestStatusOnUpdate).toHaveBeenCalledTimes(1);
			expect(mockPollingService.requestStatusOnUpdate).toHaveBeenCalledWith('test-duid');
		});

		it('should log an error and not throw when requestStatusOnUpdate rejects', async () => {
			const device: Device = { duid: 'test-duid' } as Device;
			const error = new Error('status failed');
			vi.mocked(mockPollingService.requestStatusOnUpdate)?.mockRejectedValueOnce(error);

			expect(() => service.activateDeviceNotify(device)).not.toThrow();

			await vi.waitFor(() => {
				expect(mockLogger.error).toHaveBeenCalledWith('Failed to get device status:', error);
			});
		});

		it('should call requestConsumableStatusOnce once with the duid and the polling callback when filter monitoring is on', () => {
			const device: Device = { duid: 'test-duid' } as Device;

			service.activateDeviceNotify(device);

			const pollingCallback = vi.mocked(mockPollingService.activateConsumablePollingOverLocal)?.mock.calls[0]?.[1];
			expect(mockPollingService.requestConsumableStatusOnce).toHaveBeenCalledTimes(1);
			expect(mockPollingService.requestConsumableStatusOnce).toHaveBeenCalledWith('test-duid', pollingCallback);
		});

		it('should NOT call requestConsumableStatusOnce when isFilterMonitoringEnabled is false', () => {
			const device: Device = { duid: 'test-duid-no-monitoring' } as Device;
			const disabledConfigManager = {
				...mockConfigManager,
				isFilterMonitoringEnabled: false,
			};
			const serviceWithDisabledFlag = new RoborockService(
				{
					refreshInterval: 10,
					baseUrl: 'https://api.roborock.com',
					persist: mockPersist as LocalStorage,
					configManager: asType<PlatformConfigManager>(disabledConfigManager),
					container: mockContainer as ServiceContainer,
					toastMessage: vi.fn(),
				},
				mockLogger as AnsiLogger,
				asType<PlatformConfigManager>(disabledConfigManager),
			);

			serviceWithDisabledFlag.activateDeviceNotify(device);

			expect(mockPollingService.requestConsumableStatusOnce).not.toHaveBeenCalled();
		});
	});
});
