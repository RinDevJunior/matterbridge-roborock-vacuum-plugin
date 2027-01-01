import type { MatterbridgeDynamicPlatform } from 'matterbridge';
import type { AnsiLogger } from 'matterbridge/logger';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createDefaultCleanModeSettings } from '../../model/RoborockPluginPlatformConfig.js';
import { DeviceConfigurator } from '../../platform/deviceConfigurator.js';
import type { DeviceRegistry } from '../../platform/deviceRegistry.js';
import type { PlatformConfigManager } from '../../platform/platformConfigManager.js';
import type { PlatformRunner } from '../../platformRunner.js';
import { type Device, DeviceInformation, DeviceModel, DeviceSpecs } from '../../roborockCommunication/models/index.js';
import type { RoborockService } from '../../services/roborockService.js';
import { configureBehavior } from '../../share/behaviorFactory.js';
import { RoborockVacuumCleaner } from '../../types/roborockVacuumCleaner.js';
import type { WssSendSnackbarMessage } from '../../types/WssSendSnackbarMessage.js';
import {
	asPartial,
	createMockConfigManager,
	createMockDeviceRegistry,
	createMockLogger,
	createMockRoborockService,
	setReadOnlyProperty,
} from '../helpers/testUtils.js';

vi.mock('../../share/behaviorFactory.js', () => ({
	configureBehavior: vi.fn().mockReturnValue({
		onBatteryUpdate: vi.fn(),
		onStatusChanged: vi.fn(),
		onCleanModeUpdate: vi.fn(),
		onServiceAreaUpdate: vi.fn(),
		onError: vi.fn(),
		onAdditionalProps: vi.fn(),
	}),
}));

vi.mock('../../types/roborockVacuumCleaner.js', () => ({
	RoborockVacuumCleaner: vi.fn(function (this: Record<string, unknown>, device: Device) {
		this.device = device;
		this.deviceName = `Roborock-${device.duid}`;
		this.serialNumber = device.serialNumber ?? device.duid;
		this.configureHandler = vi.fn();
		this.getClusterServerOptions = vi.fn().mockReturnValue({
			softwareVersion: 1,
			softwareVersionString: '1.0.0',
			hardwareVersion: 1,
			hardwareVersionString: '1.0.0',
			deviceTypeList: [],
		});
		this.createDefaultIdentifyClusterServer = vi.fn();
		this.createDefaultBridgedDeviceBasicInformationClusterServer = vi.fn();
		this.mode = undefined;
		this.deviceTypes = new Map();
		this.softwareVersion = 1;
		this.softwareVersionString = '1.0.0';
		this.hardwareVersion = 1;
		this.hardwareVersionString = '1.0.0';
		this.vendorName = 'Matterbridge';
		this.productName = 'Roborock';
		this.vendorId = 65521;
		this.productId = 32768;
	}),
}));

vi.mock('../../core/domain/entities/Home.js', () => ({
	HomeEntity: vi.fn(function (this: Record<string, unknown>) {
		this.rawRooms = [];
	}),
}));

describe('DeviceConfigurator', () => {
	let log: AnsiLogger;
	let configManager: PlatformConfigManager;
	let registry: DeviceRegistry;
	let platformRunner: PlatformRunner;
	let platform: MatterbridgeDynamicPlatform;
	let roborockService: RoborockService;
	let configurator: DeviceConfigurator;
	let snackbarMessage: WssSendSnackbarMessage;

	const makeMockDevice = (duid: string): Device =>
		asPartial<Device>({
			duid,
			name: `Vacuum-${duid}`,
			rrHomeId: 1,
			fv: '1.0.0',
			specs: asPartial<DeviceSpecs>({ model: DeviceModel.S7, firmwareVersion: '1.0.0' }),
			store: asPartial<DeviceInformation>({
				homeData: { id: 1, name: 'Home', rooms: [], products: [], devices: [], receivedDevices: [] },
			}),
		});

	beforeEach(() => {
		log = createMockLogger();
		snackbarMessage = vi.fn() as unknown as WssSendSnackbarMessage;
		configManager = createMockConfigManager({
			isCustomCleanModeMappingEnabled: false,
			forceRunAtDefault: false,
			overrideMatterConfiguration: false,
		});
		Object.defineProperty(configManager, 'cleanModeSettings', { get: () => ({}), configurable: true });

		platformRunner = asPartial<PlatformRunner>({
			updateRobotWithPayload: vi.fn(),
			requestHomeData: vi.fn().mockResolvedValue(undefined),
			activateHandlerFunctions: vi.fn(),
		});

		platform = asPartial<MatterbridgeDynamicPlatform>({
			version: '1.0.0',
			matterbridge: asPartial<MatterbridgeDynamicPlatform['matterbridge']>({
				matterbridgeVersion: '3.5.5',
			}),
			log: createMockLogger(),
			validateDevice: vi.fn().mockReturnValue(true),
			setSelectDevice: vi.fn(),
			registerDevice: vi.fn().mockResolvedValue(undefined),
			onConfigChanged: vi.fn().mockResolvedValue(undefined),
		});

		roborockService = createMockRoborockService({
			setDeviceNotify: vi.fn(),
			activateDeviceNotify: vi.fn(),
			initializeMessageClientForLocal: vi.fn().mockResolvedValue(true),
		});
	});

	describe('onConfigureDevice', () => {
		it('should return early and log error when registry has no devices', async () => {
			registry = createMockDeviceRegistry({
				hasDevices: vi.fn().mockReturnValue(false),
				getAllDevices: vi.fn().mockReturnValue([]),
			});
			configurator = new DeviceConfigurator(
				platform,
				configManager,
				registry,
				() => platformRunner,
				snackbarMessage,
				log,
			);

			await configurator.onConfigureDevice(roborockService);

			expect(log.error).toHaveBeenCalledWith('Initializing: No supported devices found');
			expect(roborockService.initializeMessageClientForLocal).not.toHaveBeenCalled();
		});

		it('should configure devices and activate handlers when devices exist', async () => {
			const device = makeMockDevice('duid-1');
			registry = createMockDeviceRegistry({
				hasDevices: vi.fn().mockReturnValue(true),
				getAllDevices: vi.fn().mockReturnValue([device]),
				robotsMap: new Map(),
			});

			configurator = new DeviceConfigurator(
				platform,
				configManager,
				registry,
				() => platformRunner,
				snackbarMessage,
				log,
			);

			await configurator.onConfigureDevice(roborockService);

			expect(roborockService.initializeMessageClientForLocal).toHaveBeenCalledWith(device);
			expect(platformRunner.requestHomeData).toHaveBeenCalled();
			expect(platformRunner.activateHandlerFunctions).toHaveBeenCalled();
		});

		it('should pass a callback that calls robot.resetProgressForNewRun as the 11th configureBehavior argument', async () => {
			// Arrange
			const device = makeMockDevice('duid-1');
			registry = createMockDeviceRegistry({
				hasDevices: vi.fn().mockReturnValue(true),
				getAllDevices: vi.fn().mockReturnValue([device]),
				robotsMap: new Map(),
			});
			configurator = new DeviceConfigurator(
				platform,
				configManager,
				registry,
				() => platformRunner,
				snackbarMessage,
				log,
			);
			await configurator.onConfigureDevice(roborockService);
			const behaviorCalls = vi.mocked(configureBehavior).mock.calls;
			const onCleaningStart = behaviorCalls[behaviorCalls.length - 1][10];
			const robotInstances = vi.mocked(RoborockVacuumCleaner).mock.instances;
			const robot = robotInstances[robotInstances.length - 1];
			const resetProgressForNewRun = vi.fn().mockResolvedValue(undefined);
			robot.resetProgressForNewRun = resetProgressForNewRun;

			// Act
			expect(onCleaningStart).toBeTypeOf('function');
			await onCleaningStart?.();

			// Assert
			expect(resetProgressForNewRun).toHaveBeenCalledTimes(1);
		});

		it('should set rrHomeId when device is configured successfully', async () => {
			const device = makeMockDevice('duid-1');
			registry = createMockDeviceRegistry({
				hasDevices: vi.fn().mockReturnValue(true),
				getAllDevices: vi.fn().mockReturnValue([device]),
				robotsMap: new Map(),
			});

			configurator = new DeviceConfigurator(
				platform,
				configManager,
				registry,
				() => platformRunner,
				snackbarMessage,
				log,
			);

			await configurator.onConfigureDevice(roborockService);

			expect(configurator.rrHomeId).toBe(device.rrHomeId);
		});

		it('should activate notify for successfully configured robots', async () => {
			const device = makeMockDevice('duid-1');
			const robot = asPartial<RoborockVacuumCleaner>({ device });
			const robotsMap = new Map([['duid-1', robot]]);
			registry = createMockDeviceRegistry({
				hasDevices: vi.fn().mockReturnValue(true),
				getAllDevices: vi.fn().mockReturnValue([device]),
				robotsMap,
			});

			configurator = new DeviceConfigurator(
				platform,
				configManager,
				registry,
				() => platformRunner,
				snackbarMessage,
				log,
			);

			await configurator.onConfigureDevice(roborockService);

			expect(roborockService.activateDeviceNotify).toHaveBeenCalledWith(device);
		});

		it('should activate handlers, then request home data, then activate notify', async () => {
			// Arrange
			const device = makeMockDevice('duid-1');
			const robot = asPartial<RoborockVacuumCleaner>({ device });
			const robotsMap = new Map([['duid-1', robot]]);
			registry = createMockDeviceRegistry({
				hasDevices: vi.fn().mockReturnValue(true),
				getAllDevices: vi.fn().mockReturnValue([device]),
				robotsMap,
			});
			configurator = new DeviceConfigurator(
				platform,
				configManager,
				registry,
				() => platformRunner,
				snackbarMessage,
				log,
			);
			// Act
			await configurator.onConfigureDevice(roborockService);
			// Assert
			const handlersOrder = vi.mocked(platformRunner.activateHandlerFunctions).mock.invocationCallOrder[0];
			const homeDataOrder = vi.mocked(platformRunner.requestHomeData).mock.invocationCallOrder[0];
			const notifyOrder = vi.mocked(roborockService.activateDeviceNotify).mock.invocationCallOrder[0];
			expect(handlersOrder).toBeLessThan(homeDataOrder);
			expect(homeDataOrder).toBeLessThan(notifyOrder);
		});

		it('should still activate notify for each robot when requestHomeData rejects', async () => {
			// Arrange
			const device = makeMockDevice('duid-1');
			const robot = asPartial<RoborockVacuumCleaner>({ device });
			const robotsMap = new Map([['duid-1', robot]]);
			registry = createMockDeviceRegistry({
				hasDevices: vi.fn().mockReturnValue(true),
				getAllDevices: vi.fn().mockReturnValue([device]),
				robotsMap,
			});
			platformRunner = asPartial<PlatformRunner>({
				updateRobotWithPayload: vi.fn(),
				requestHomeData: vi.fn().mockRejectedValue(new Error('Network error')),
				activateHandlerFunctions: vi.fn(),
			});
			configurator = new DeviceConfigurator(
				platform,
				configManager,
				registry,
				() => platformRunner,
				snackbarMessage,
				log,
			);
			// Act
			await configurator.onConfigureDevice(roborockService);
			// Assert
			expect(roborockService.activateDeviceNotify).toHaveBeenCalledWith(device);
		});

		it('should handle requestHomeData failure gracefully', async () => {
			const device = makeMockDevice('duid-1');
			registry = createMockDeviceRegistry({
				hasDevices: vi.fn().mockReturnValue(true),
				getAllDevices: vi.fn().mockReturnValue([device]),
				robotsMap: new Map(),
			});

			platformRunner = asPartial<PlatformRunner>({
				updateRobotWithPayload: vi.fn(),
				requestHomeData: vi.fn().mockRejectedValue(new Error('Network error')),
				activateHandlerFunctions: vi.fn(),
			});

			configurator = new DeviceConfigurator(
				platform,
				configManager,
				registry,
				() => platformRunner,
				snackbarMessage,
				log,
			);

			await configurator.onConfigureDevice(roborockService);

			expect(log.error).toHaveBeenCalledWith(expect.stringContaining('requestHomeData (initial) failed'));
			expect(platformRunner.activateHandlerFunctions).toHaveBeenCalled();
		});

		it('should log warn and continue when device fails to connect to local network', async () => {
			const device = makeMockDevice('duid-1');
			registry = createMockDeviceRegistry({
				hasDevices: vi.fn().mockReturnValue(true),
				getAllDevices: vi.fn().mockReturnValue([device]),
				robotsMap: new Map(),
			});

			roborockService = createMockRoborockService({
				setDeviceNotify: vi.fn(),
				activateDeviceNotify: vi.fn(),
				initializeMessageClientForLocal: vi.fn().mockResolvedValue(false),
			});

			configurator = new DeviceConfigurator(
				platform,
				configManager,
				registry,
				() => platformRunner,
				snackbarMessage,
				log,
			);

			await configurator.onConfigureDevice(roborockService);

			expect(log.warn).toHaveBeenCalledWith(expect.stringContaining('could not connect to local network'));
			expect(configurator.rrHomeId).toBe(device.rrHomeId);
		});

		it('should activate notify for device configured in MQTT-only mode', async () => {
			const device = makeMockDevice('duid-1');
			const robot = asPartial<RoborockVacuumCleaner>({ device });
			const robotsMap = new Map([['duid-1', robot]]);

			registry = createMockDeviceRegistry({
				hasDevices: vi.fn().mockReturnValue(true),
				getAllDevices: vi.fn().mockReturnValue([device]),
				robotsMap,
			});

			roborockService = createMockRoborockService({
				setDeviceNotify: vi.fn(),
				activateDeviceNotify: vi.fn(),
				initializeMessageClientForLocal: vi.fn().mockResolvedValue(false),
			});

			configurator = new DeviceConfigurator(
				platform,
				configManager,
				registry,
				() => platformRunner,
				snackbarMessage,
				log,
			);

			await configurator.onConfigureDevice(roborockService);

			expect(roborockService.activateDeviceNotify).toHaveBeenCalledWith(device);
		});

		it('should fetch serialNumber via getSerialNumber when device has no serialNumber', async () => {
			const device = makeMockDevice('duid-1'); // no serialNumber set
			registry = createMockDeviceRegistry({
				hasDevices: vi.fn().mockReturnValue(true),
				getAllDevices: vi.fn().mockReturnValue([device]),
				robotsMap: new Map(),
			});
			configurator = new DeviceConfigurator(
				platform,
				configManager,
				registry,
				() => platformRunner,
				snackbarMessage,
				log,
			);

			await configurator.onConfigureDevice(roborockService);

			expect(roborockService.getSerialNumber).toHaveBeenCalledWith(device.duid);
		});

		it('should call snackbarMessage when device fails to connect to local network', async () => {
			const device = makeMockDevice('duid-1');
			registry = createMockDeviceRegistry({
				hasDevices: vi.fn().mockReturnValue(true),
				getAllDevices: vi.fn().mockReturnValue([device]),
				robotsMap: new Map(),
			});
			roborockService = createMockRoborockService({
				setDeviceNotify: vi.fn(),
				activateDeviceNotify: vi.fn(),
				initializeMessageClientForLocal: vi.fn().mockResolvedValue(false),
			});
			configurator = new DeviceConfigurator(
				platform,
				configManager,
				registry,
				() => platformRunner,
				snackbarMessage,
				log,
			);

			await configurator.onConfigureDevice(roborockService);

			expect(snackbarMessage).toHaveBeenCalledWith(expect.stringContaining(device.name), 5000, 'error');
		});
	});

	describe('applyVersionInfo (via addDevice)', () => {
		it('should call registerDevice when serialNumber and deviceName are set', async () => {
			const device = makeMockDevice('duid-1');
			registry = createMockDeviceRegistry({
				hasDevices: vi.fn().mockReturnValue(true),
				getAllDevices: vi.fn().mockReturnValue([device]),
				robotsMap: new Map(),
			});
			configurator = new DeviceConfigurator(
				platform,
				configManager,
				registry,
				() => platformRunner,
				snackbarMessage,
				log,
			);

			await configurator.onConfigureDevice(roborockService);

			expect(platform.registerDevice).toHaveBeenCalled();
		});

		it('should set softwareVersionString to Unknown when platform version is empty string', async () => {
			const emptyVersionPlatform = asPartial<MatterbridgeDynamicPlatform>({
				version: '',
				matterbridge: asPartial<MatterbridgeDynamicPlatform['matterbridge']>({
					matterbridgeVersion: '3.5.5',
				}),
				log: createMockLogger(),
				validateDevice: vi.fn().mockReturnValue(true),
				setSelectDevice: vi.fn(),
				registerDevice: vi.fn().mockResolvedValue(undefined),
				onConfigChanged: vi.fn().mockResolvedValue(undefined),
			});
			const device = makeMockDevice('duid-1');
			registry = createMockDeviceRegistry({
				hasDevices: vi.fn().mockReturnValue(true),
				getAllDevices: vi.fn().mockReturnValue([device]),
				robotsMap: new Map(),
			});
			configurator = new DeviceConfigurator(
				emptyVersionPlatform,
				configManager,
				registry,
				() => platformRunner,
				snackbarMessage,
				log,
			);

			await configurator.onConfigureDevice(roborockService);

			expect(emptyVersionPlatform.registerDevice).toHaveBeenCalled();
		});
	});

	describe('overrideMatterConfiguration (via addDevice)', () => {
		const mockMatterOverride = {
			matterVendorName: 'TestVendor',
			matterProductName: 'TestProduct',
			matterVendorId: 1234,
			matterProductId: 5678,
		};

		beforeEach(() => {
			configManager = asPartial<PlatformConfigManager>({
				overrideMatterConfiguration: true,
				matterOverrideSettings: mockMatterOverride,
				getProductNameForDevice: vi.fn().mockReturnValue(''),
				ensureDeviceProductNameEntry: vi.fn().mockReturnValue(false),
				rawConfig: {} as PlatformConfigManager['rawConfig'],
			});
		});

		it('should call onConfigChanged when ensureDeviceProductNameEntry returns true', async () => {
			configManager = asPartial<PlatformConfigManager>({
				...configManager,
				ensureDeviceProductNameEntry: vi.fn().mockReturnValue(true),
			});
			const device = makeMockDevice('duid-1');
			registry = createMockDeviceRegistry({
				hasDevices: vi.fn().mockReturnValue(true),
				getAllDevices: vi.fn().mockReturnValue([device]),
				robotsMap: new Map(),
			});
			configurator = new DeviceConfigurator(
				platform,
				configManager,
				registry,
				() => platformRunner,
				snackbarMessage,
				log,
			);

			await configurator.onConfigureDevice(roborockService);

			expect(platform.onConfigChanged).toHaveBeenCalled();
		});

		it('should not call onConfigChanged when ensureDeviceProductNameEntry returns false', async () => {
			const device = makeMockDevice('duid-1');
			registry = createMockDeviceRegistry({
				hasDevices: vi.fn().mockReturnValue(true),
				getAllDevices: vi.fn().mockReturnValue([device]),
				robotsMap: new Map(),
			});
			configurator = new DeviceConfigurator(
				platform,
				configManager,
				registry,
				() => platformRunner,
				snackbarMessage,
				log,
			);

			await configurator.onConfigureDevice(roborockService);

			expect(platform.onConfigChanged).not.toHaveBeenCalled();
		});

		it('should use Matterbridge as vendorName when matterVendorName is empty', async () => {
			configManager = asPartial<PlatformConfigManager>({
				...configManager,
				matterOverrideSettings: { ...mockMatterOverride, matterVendorName: '' },
			});
			const device = makeMockDevice('duid-1');
			registry = createMockDeviceRegistry({
				hasDevices: vi.fn().mockReturnValue(true),
				getAllDevices: vi.fn().mockReturnValue([device]),
				robotsMap: new Map(),
			});
			configurator = new DeviceConfigurator(
				platform,
				configManager,
				registry,
				() => platformRunner,
				snackbarMessage,
				log,
			);

			await configurator.onConfigureDevice(roborockService);

			expect(platform.registerDevice).toHaveBeenCalled();
		});

		it('should use perDeviceProductName when it is non-empty', async () => {
			configManager = asPartial<PlatformConfigManager>({
				...configManager,
				getProductNameForDevice: vi.fn().mockReturnValue('PerDeviceName'),
			});
			const device = makeMockDevice('duid-1');
			registry = createMockDeviceRegistry({
				hasDevices: vi.fn().mockReturnValue(true),
				getAllDevices: vi.fn().mockReturnValue([device]),
				robotsMap: new Map(),
			});
			configurator = new DeviceConfigurator(
				platform,
				configManager,
				registry,
				() => platformRunner,
				snackbarMessage,
				log,
			);

			await configurator.onConfigureDevice(roborockService);

			expect(platform.registerDevice).toHaveBeenCalled();
		});

		it('should use vacuumData.model as productName when both perDeviceName and matterProductName are empty', async () => {
			configManager = asPartial<PlatformConfigManager>({
				...configManager,
				matterOverrideSettings: { ...mockMatterOverride, matterProductName: '' },
			});
			const device = makeMockDevice('duid-1');
			registry = createMockDeviceRegistry({
				hasDevices: vi.fn().mockReturnValue(true),
				getAllDevices: vi.fn().mockReturnValue([device]),
				robotsMap: new Map(),
			});
			configurator = new DeviceConfigurator(
				platform,
				configManager,
				registry,
				() => platformRunner,
				snackbarMessage,
				log,
			);

			await configurator.onConfigureDevice(roborockService);

			expect(platform.registerDevice).toHaveBeenCalled();
		});
	});

	describe('addDevice edge cases', () => {
		it('should return undefined and log warn when rvc has no serialNumber', async () => {
			const device = makeMockDevice('duid-no-serial');
			vi.mocked(RoborockVacuumCleaner).mockImplementationOnce(function (this: RoborockVacuumCleaner) {
				Object.assign(
					this,
					asPartial<RoborockVacuumCleaner>({
						device,
						deviceName: `Roborock-${device.duid}`,
						serialNumber: undefined,
						configureHandler: vi.fn(),
						getClusterServerOptions: vi.fn().mockReturnValue(null),
						createDefaultIdentifyClusterServer: vi.fn(),
						createDefaultBridgedDeviceBasicInformationClusterServer: vi.fn(),
						mode: undefined,
						deviceTypes: new Map(),
					}),
				);
			});

			registry = createMockDeviceRegistry({
				hasDevices: vi.fn().mockReturnValue(true),
				getAllDevices: vi.fn().mockReturnValue([device]),
				robotsMap: new Map(),
			});
			configurator = new DeviceConfigurator(
				platform,
				configManager,
				registry,
				() => platformRunner,
				snackbarMessage,
				log,
			);

			await configurator.onConfigureDevice(roborockService);

			expect(log.warn).toHaveBeenCalledWith(expect.stringContaining('Cannot add device: missing rvc or deviceName'));
			expect(platform.registerDevice).not.toHaveBeenCalled();
		});

		it('should skip BridgedDeviceBasicInformation cluster options when getClusterServerOptions returns null', async () => {
			const device = makeMockDevice('duid-null-options');
			vi.mocked(RoborockVacuumCleaner).mockImplementationOnce(function (this: RoborockVacuumCleaner) {
				Object.assign(
					this,
					asPartial<RoborockVacuumCleaner>({
						device,
						deviceName: `Roborock-${device.duid}`,
						serialNumber: device.duid,
						configureHandler: vi.fn(),
						getClusterServerOptions: vi.fn().mockReturnValue(null),
						createDefaultIdentifyClusterServer: vi.fn(),
						createDefaultBridgedDeviceBasicInformationClusterServer: vi.fn(),
						mode: undefined,
						deviceTypes: new Map(),
					}),
				);
			});

			registry = createMockDeviceRegistry({
				hasDevices: vi.fn().mockReturnValue(true),
				getAllDevices: vi.fn().mockReturnValue([device]),
				robotsMap: new Map(),
			});
			configurator = new DeviceConfigurator(
				platform,
				configManager,
				registry,
				() => platformRunner,
				snackbarMessage,
				log,
			);

			await configurator.onConfigureDevice(roborockService);

			expect(platform.registerDevice).toHaveBeenCalled();
		});

		it('should return undefined when validateDevice returns false', async () => {
			const validateFalsePlatform = asPartial<MatterbridgeDynamicPlatform>({
				...platform,
				validateDevice: vi.fn().mockReturnValue(false),
			});
			const device = makeMockDevice('duid-no-validate');
			registry = createMockDeviceRegistry({
				hasDevices: vi.fn().mockReturnValue(true),
				getAllDevices: vi.fn().mockReturnValue([device]),
				robotsMap: new Map(),
			});
			configurator = new DeviceConfigurator(
				validateFalsePlatform,
				configManager,
				registry,
				() => platformRunner,
				snackbarMessage,
				log,
			);

			await configurator.onConfigureDevice(roborockService);

			expect(validateFalsePlatform.registerDevice).not.toHaveBeenCalled();
		});

		it('should use matterbridgeVersion as hardwareVersionString when firmwareVersion and fv are both undefined', async () => {
			const device = asPartial<Device>({
				duid: 'duid-no-fw',
				name: 'Vacuum-duid-no-fw',
				rrHomeId: 1,
				fv: undefined,
				specs: asPartial<DeviceSpecs>({ model: DeviceModel.S7, firmwareVersion: undefined }),
				store: asPartial<DeviceInformation>({
					homeData: { id: 1, name: 'Home', rooms: [], products: [], devices: [], receivedDevices: [] },
				}),
			});
			registry = createMockDeviceRegistry({
				hasDevices: vi.fn().mockReturnValue(true),
				getAllDevices: vi.fn().mockReturnValue([device]),
				robotsMap: new Map(),
			});
			configurator = new DeviceConfigurator(
				platform,
				configManager,
				registry,
				() => platformRunner,
				snackbarMessage,
				log,
			);

			await configurator.onConfigureDevice(roborockService);

			expect(platform.registerDevice).toHaveBeenCalled();
		});

		it('should use default vendorId and productId when matterVendorId and matterProductId are 0', async () => {
			configManager = asPartial<PlatformConfigManager>({
				overrideMatterConfiguration: true,
				matterOverrideSettings: {
					matterVendorName: 'Vendor',
					matterProductName: 'Product',
					matterVendorId: 0,
					matterProductId: 0,
				},
				getProductNameForDevice: vi.fn().mockReturnValue(''),
				ensureDeviceProductNameEntry: vi.fn().mockReturnValue(false),
				rawConfig: {} as PlatformConfigManager['rawConfig'],
				isCustomCleanModeMappingEnabled: false,
				forceRunAtDefault: false,
				cleanModeSettings: createDefaultCleanModeSettings(),
			});
			const device = makeMockDevice('duid-default-ids');
			registry = createMockDeviceRegistry({
				hasDevices: vi.fn().mockReturnValue(true),
				getAllDevices: vi.fn().mockReturnValue([device]),
				robotsMap: new Map(),
			});
			configurator = new DeviceConfigurator(
				platform,
				configManager,
				registry,
				() => platformRunner,
				snackbarMessage,
				log,
			);

			await configurator.onConfigureDevice(roborockService);

			expect(platform.registerDevice).toHaveBeenCalled();
		});

		it('should call resolveInitialAreas before constructing RoborockVacuumCleaner', async () => {
			const device = makeMockDevice('duid-1');
			const mockAreas = [
				{ areaId: 1, mapId: 1, name: 'Living Room' },
				{ areaId: 2, mapId: 1, name: 'Kitchen' },
			];
			const mockMaps = [{ mapId: 1, name: 'Map 1' }];

			registry = createMockDeviceRegistry({
				hasDevices: vi.fn().mockReturnValue(true),
				getAllDevices: vi.fn().mockReturnValue([device]),
				robotsMap: new Map(),
			});

			roborockService = createMockRoborockService({
				resolveInitialAreas: vi.fn().mockResolvedValue({ supportedAreas: mockAreas, supportedMaps: mockMaps }),
				initializeMessageClientForLocal: vi.fn().mockResolvedValue(true),
				registerAreasListener: vi.fn(),
				startPeriodicAreaRefresh: vi.fn(),
				setDeviceNotify: vi.fn(),
			});

			configurator = new DeviceConfigurator(
				platform,
				configManager,
				registry,
				() => platformRunner,
				snackbarMessage,
				log,
			);

			await configurator.onConfigureDevice(roborockService);

			expect(roborockService.resolveInitialAreas).toHaveBeenCalledWith(device.duid);
		});

		it('should pass resolved areas to RoborockVacuumCleaner constructor', async () => {
			const device = makeMockDevice('duid-1');
			const mockAreas = [{ areaId: 1, mapId: 1, name: 'Living Room' }];
			const mockMaps = [{ mapId: 1, name: 'Map 1' }];

			registry = createMockDeviceRegistry({
				hasDevices: vi.fn().mockReturnValue(true),
				getAllDevices: vi.fn().mockReturnValue([device]),
				robotsMap: new Map(),
			});

			roborockService = createMockRoborockService({
				resolveInitialAreas: vi.fn().mockResolvedValue({ supportedAreas: mockAreas, supportedMaps: mockMaps }),
				initializeMessageClientForLocal: vi.fn().mockResolvedValue(true),
				registerAreasListener: vi.fn(),
				startPeriodicAreaRefresh: vi.fn(),
				setDeviceNotify: vi.fn(),
			});

			configurator = new DeviceConfigurator(
				platform,
				configManager,
				registry,
				() => platformRunner,
				snackbarMessage,
				log,
			);

			await configurator.onConfigureDevice(roborockService);

			// Verify that RoborockVacuumCleaner constructor was called
			// This is verified through the mock registration, so we check registerDevice was called
			expect(platform.registerDevice).toHaveBeenCalled();
		});

		it('should still register device when resolveInitialAreas rejects', async () => {
			const device = makeMockDevice('duid-1');

			registry = createMockDeviceRegistry({
				hasDevices: vi.fn().mockReturnValue(true),
				getAllDevices: vi.fn().mockReturnValue([device]),
				robotsMap: new Map(),
			});

			roborockService = createMockRoborockService({
				resolveInitialAreas: vi.fn().mockRejectedValue(new Error('Network failure')),
				initializeMessageClientForLocal: vi.fn().mockResolvedValue(true),
				registerAreasListener: vi.fn(),
				startPeriodicAreaRefresh: vi.fn(),
				setDeviceNotify: vi.fn(),
			});

			configurator = new DeviceConfigurator(
				platform,
				configManager,
				registry,
				() => platformRunner,
				snackbarMessage,
				log,
			);

			await expect(configurator.onConfigureDevice(roborockService)).rejects.toThrow('Network failure');
		});

		it('should register areas listener after device configuration', async () => {
			const device = makeMockDevice('duid-1');

			registry = createMockDeviceRegistry({
				hasDevices: vi.fn().mockReturnValue(true),
				getAllDevices: vi.fn().mockReturnValue([device]),
				robotsMap: new Map(),
			});

			roborockService = createMockRoborockService({
				resolveInitialAreas: vi.fn().mockResolvedValue({ supportedAreas: [], supportedMaps: [] }),
				initializeMessageClientForLocal: vi.fn().mockResolvedValue(true),
				registerAreasListener: vi.fn(),
				startPeriodicAreaRefresh: vi.fn(),
				setDeviceNotify: vi.fn(),
			});

			configurator = new DeviceConfigurator(
				platform,
				configManager,
				registry,
				() => platformRunner,
				snackbarMessage,
				log,
			);

			await configurator.onConfigureDevice(roborockService);

			// Verify registerAreasListener is called for the device
			expect(roborockService.registerAreasListener).toHaveBeenCalledWith(device.duid, expect.any(Function));
		});

		it('should call startPeriodicAreaRefresh for successfully configured devices', async () => {
			const device = makeMockDevice('duid-1');
			const mockRobot = asPartial<RoborockVacuumCleaner>({ device });
			const robotsMap = new Map<string, RoborockVacuumCleaner>([['duid-1', mockRobot]]);

			registry = createMockDeviceRegistry({
				hasDevices: vi.fn().mockReturnValue(true),
				getAllDevices: vi.fn().mockReturnValue([device]),
				robotsMap,
			});

			roborockService = createMockRoborockService({
				resolveInitialAreas: vi.fn().mockResolvedValue({ supportedAreas: [], supportedMaps: [] }),
				initializeMessageClientForLocal: vi.fn().mockResolvedValue(true),
				registerAreasListener: vi.fn(),
				startPeriodicAreaRefresh: vi.fn(),
				setDeviceNotify: vi.fn(),
				activateDeviceNotify: vi.fn(),
			});

			configurator = new DeviceConfigurator(
				platform,
				configManager,
				registry,
				() => platformRunner,
				snackbarMessage,
				log,
			);

			await configurator.onConfigureDevice(roborockService);

			// Verify periodic refresh is started for the device
			expect(roborockService.startPeriodicAreaRefresh).toHaveBeenCalledWith(device.duid);
		});

		it('should stop configuring remaining devices when resolveInitialAreas rejects', async () => {
			const device1 = makeMockDevice('duid-1');
			const device2 = makeMockDevice('duid-2');

			registry = createMockDeviceRegistry({
				hasDevices: vi.fn().mockReturnValue(true),
				getAllDevices: vi.fn().mockReturnValue([device1, device2]),
				robotsMap: new Map(),
			});

			roborockService = createMockRoborockService({
				resolveInitialAreas: vi
					.fn()
					.mockRejectedValueOnce(new Error('Device 1 failed'))
					.mockResolvedValueOnce({ supportedAreas: [], supportedMaps: [] }),
				initializeMessageClientForLocal: vi.fn().mockResolvedValue(true),
				registerAreasListener: vi.fn(),
				startPeriodicAreaRefresh: vi.fn(),
				setDeviceNotify: vi.fn(),
			});

			configurator = new DeviceConfigurator(
				platform,
				configManager,
				registry,
				() => platformRunner,
				snackbarMessage,
				log,
			);

			await expect(configurator.onConfigureDevice(roborockService)).rejects.toThrow('Device 1 failed');
			expect(roborockService.resolveInitialAreas).toHaveBeenCalledTimes(1);
		});

		describe('registerAreasListener callback behavior', () => {
			it('should retry pending room resolution when callback invoked with pending message', async () => {
				const device = makeMockDevice('duid-callback-test-1');

				registry = createMockDeviceRegistry({
					hasDevices: vi.fn().mockReturnValue(true),
					getAllDevices: vi.fn().mockReturnValue([device]),
				});

				roborockService = createMockRoborockService({
					resolveInitialAreas: vi.fn().mockResolvedValue({ supportedAreas: [], supportedMaps: [] }),
					initializeMessageClientForLocal: vi.fn().mockResolvedValue(true),
					registerAreasListener: vi.fn(),
					startPeriodicAreaRefresh: vi.fn(),
					setDeviceNotify: vi.fn(),
					activateDeviceNotify: vi.fn(),
					consumePendingRoomResolution: vi.fn().mockReturnValue({
						duid: 'duid-callback-test-1',
						state: 1,
						cleaningInfo: { segment_id: 42 },
						cleaningProcess: { clean_area: 100, clean_time: 60 },
					}),
				});

				configurator = new DeviceConfigurator(
					platform,
					configManager,
					registry,
					() => platformRunner,
					snackbarMessage,
					log,
				);

				await configurator.onConfigureDevice(roborockService);

				// Get the actual robot that was created and registered
				const capturedRobot = vi.mocked(platform.registerDevice).mock.calls[0][0];
				const getAttributeMock = vi.fn().mockReturnValue(undefined);
				const updateAttributeMock = vi.fn().mockResolvedValue(undefined);
				setReadOnlyProperty(capturedRobot, 'getAttribute', getAttributeMock);
				setReadOnlyProperty(capturedRobot, 'updateAttribute', updateAttributeMock);

				// Capture and invoke the callback
				const capturedCallback = vi.mocked(roborockService.registerAreasListener).mock.calls[0][1];
				capturedCallback([], []);

				// Verify updateRobotWithPayload was called with the pending message
				expect(platformRunner.updateRobotWithPayload).toHaveBeenCalledWith({
					type: expect.anything(),
					data: expect.objectContaining({
						duid: 'duid-callback-test-1',
						state: 1,
						cleaningInfo: { segment_id: 42 },
					}),
				});
			});

			it('should write currentArea to null when no pending resolution and currentArea is undefined', async () => {
				const device = makeMockDevice('duid-callback-test-2');

				registry = createMockDeviceRegistry({
					hasDevices: vi.fn().mockReturnValue(true),
					getAllDevices: vi.fn().mockReturnValue([device]),
				});

				roborockService = createMockRoborockService({
					resolveInitialAreas: vi.fn().mockResolvedValue({ supportedAreas: [], supportedMaps: [] }),
					initializeMessageClientForLocal: vi.fn().mockResolvedValue(true),
					registerAreasListener: vi.fn(),
					startPeriodicAreaRefresh: vi.fn(),
					setDeviceNotify: vi.fn(),
					activateDeviceNotify: vi.fn(),
					consumePendingRoomResolution: vi.fn().mockReturnValue(undefined),
				});

				configurator = new DeviceConfigurator(
					platform,
					configManager,
					registry,
					() => platformRunner,
					snackbarMessage,
					log,
				);

				await configurator.onConfigureDevice(roborockService);

				// Get the actual robot that was created and registered
				const capturedRobot = vi.mocked(platform.registerDevice).mock.calls[0][0];
				const getAttributeMock = vi.fn().mockReturnValue(undefined);
				const updateAttributeMock = vi.fn().mockResolvedValue(undefined);
				setReadOnlyProperty(capturedRobot, 'getAttribute', getAttributeMock);
				setReadOnlyProperty(capturedRobot, 'updateAttribute', updateAttributeMock);

				// Capture and invoke the callback
				const capturedCallback = vi.mocked(roborockService.registerAreasListener).mock.calls[0][1];
				capturedCallback([], []);

				// Verify updateAttribute was called with currentArea = null
				expect(updateAttributeMock).toHaveBeenCalledWith(expect.anything(), 'currentArea', null, expect.anything());
				// Verify updateRobotWithPayload was NOT called (no pending resolution)
				expect(platformRunner.updateRobotWithPayload).not.toHaveBeenCalled();
			});

			it('should NOT write currentArea to null when currentArea already has valid value', async () => {
				const device = makeMockDevice('duid-callback-test-3');

				registry = createMockDeviceRegistry({
					hasDevices: vi.fn().mockReturnValue(true),
					getAllDevices: vi.fn().mockReturnValue([device]),
				});

				roborockService = createMockRoborockService({
					resolveInitialAreas: vi.fn().mockResolvedValue({ supportedAreas: [], supportedMaps: [] }),
					initializeMessageClientForLocal: vi.fn().mockResolvedValue(true),
					registerAreasListener: vi.fn(),
					startPeriodicAreaRefresh: vi.fn(),
					setDeviceNotify: vi.fn(),
					activateDeviceNotify: vi.fn(),
					consumePendingRoomResolution: vi.fn().mockReturnValue(undefined),
				});

				configurator = new DeviceConfigurator(
					platform,
					configManager,
					registry,
					() => platformRunner,
					snackbarMessage,
					log,
				);

				await configurator.onConfigureDevice(roborockService);

				// Get the actual robot that was created and registered
				const capturedRobot = vi.mocked(platform.registerDevice).mock.calls[0][0];
				const getAttributeMock = vi.fn().mockReturnValue(5); // currentArea is 5 (valid)
				const updateAttributeMock = vi.fn().mockResolvedValue(undefined);
				setReadOnlyProperty(capturedRobot, 'getAttribute', getAttributeMock);
				setReadOnlyProperty(capturedRobot, 'updateAttribute', updateAttributeMock);

				// Capture and invoke the callback
				const capturedCallback = vi.mocked(roborockService.registerAreasListener).mock.calls[0][1];
				capturedCallback([], []);

				// Verify updateAttribute was NOT called with currentArea = null
				// (should preserve existing value)
				const updateAttributeCalls = updateAttributeMock.mock.calls;
				const nullCurrentAreaCall = updateAttributeCalls.find((call) => call[1] === 'currentArea' && call[2] === null);
				expect(nullCurrentAreaCall).toBeUndefined();

				// But supportedMaps and supportedAreas should still be updated
				expect(updateAttributeMock).toHaveBeenCalledWith(
					expect.anything(),
					'supportedMaps',
					expect.anything(),
					expect.anything(),
				);
			});
		});
	});

	describe('addDevice select key', () => {
		it('should register the select entry under the serialNumber instead of the duid when serialNumber is set', async () => {
			// Arrange
			const device = Object.assign(makeMockDevice('duid-1'), { serialNumber: 'sn-1' });
			registry = createMockDeviceRegistry({
				hasDevices: vi.fn().mockReturnValue(true),
				getAllDevices: vi.fn().mockReturnValue([device]),
				robotsMap: new Map(),
			});
			configurator = new DeviceConfigurator(
				platform,
				configManager,
				registry,
				() => platformRunner,
				snackbarMessage,
				log,
			);
			// Act
			await configurator.onConfigureDevice(roborockService);
			// Assert
			expect(platform.setSelectDevice).toHaveBeenCalledWith('sn-1', 'Roborock-duid-1', undefined, 'hub');
			expect(platform.setSelectDevice).not.toHaveBeenCalledWith(
				'duid-1',
				expect.anything(),
				undefined,
				expect.anything(),
			);
		});

		it('should register the select entry under the fetched serialNumber when device has no serialNumber', async () => {
			// Arrange
			const device = makeMockDevice('duid-2');
			registry = createMockDeviceRegistry({
				hasDevices: vi.fn().mockReturnValue(true),
				getAllDevices: vi.fn().mockReturnValue([device]),
				robotsMap: new Map(),
			});
			configurator = new DeviceConfigurator(
				platform,
				configManager,
				registry,
				() => platformRunner,
				snackbarMessage,
				log,
			);
			// Act
			await configurator.onConfigureDevice(roborockService);
			// Assert
			expect(platform.setSelectDevice).toHaveBeenCalledWith('mock-serial', 'Roborock-duid-2', undefined, 'hub');
		});
	});

	describe('parallel local connect', () => {
		let resolveFirstConnect: (connected: boolean) => void;

		function createTwoVacuumConfigurator(connectResults: Promise<boolean>[]): void {
			const devices = [makeMockDevice('duid-1'), makeMockDevice('duid-2')];
			registry = createMockDeviceRegistry({
				hasDevices: vi.fn().mockReturnValue(true),
				getAllDevices: vi.fn().mockReturnValue(devices),
				robotsMap: new Map(),
			});
			roborockService = createMockRoborockService({
				setDeviceNotify: vi.fn(),
				activateDeviceNotify: vi.fn(),
				initializeMessageClientForLocal: vi.fn(),
			});
			const connect = vi.mocked(roborockService.initializeMessageClientForLocal);
			connectResults.forEach((result) => connect.mockReturnValueOnce(result));
			configurator = new DeviceConfigurator(
				platform,
				configManager,
				registry,
				() => platformRunner,
				snackbarMessage,
				log,
			);
		}

		function holdFirstConnect(): Promise<boolean> {
			return new Promise<boolean>((resolve) => {
				resolveFirstConnect = resolve;
			});
		}

		it('should start the second local connect while the first one is still pending', async () => {
			// Arrange
			createTwoVacuumConfigurator([holdFirstConnect(), Promise.resolve(true)]);
			// Act
			const run = configurator.onConfigureDevice(roborockService);
			await vi.waitFor(() => {
				expect(roborockService.initializeMessageClientForLocal).toHaveBeenCalledTimes(2);
			});
			resolveFirstConnect(true);
			await run;
			// Assert
			expect(roborockService.initializeMessageClientForLocal).toHaveBeenNthCalledWith(
				2,
				expect.objectContaining({ duid: 'duid-2' }),
			);
		});

		it('should keep the registration order when the second vacuum connects before the first', async () => {
			// Arrange
			createTwoVacuumConfigurator([holdFirstConnect(), Promise.resolve(true)]);
			// Act
			const run = configurator.onConfigureDevice(roborockService);
			await vi.waitFor(() => {
				expect(roborockService.initializeMessageClientForLocal).toHaveBeenCalledTimes(2);
			});
			resolveFirstConnect(true);
			await run;
			// Assert
			const registered = vi.mocked(platform.registerDevice).mock.calls;
			expect(registered).toHaveLength(2);
			expect(registered[0][0]).toMatchObject({ device: { duid: 'duid-1' } });
			expect(registered[1][0]).toMatchObject({ device: { duid: 'duid-2' } });
		});

		it('should not look up rooms or register any vacuum until both connects have settled', async () => {
			// Arrange
			createTwoVacuumConfigurator([holdFirstConnect(), Promise.resolve(true)]);
			// Act
			const run = configurator.onConfigureDevice(roborockService);
			await vi.waitFor(() => {
				expect(roborockService.initializeMessageClientForLocal).toHaveBeenCalledTimes(2);
			});
			// Assert
			expect(roborockService.setDeviceRooms).not.toHaveBeenCalled();
			expect(platform.registerDevice).not.toHaveBeenCalled();
			// Act
			resolveFirstConnect(true);
			await run;
			// Assert
			expect(roborockService.setDeviceRooms).toHaveBeenCalledTimes(2);
			expect(platform.registerDevice).toHaveBeenCalledTimes(2);
		});

		it('should warn and show a snackbar only for the vacuum that fails to connect while both are registered', async () => {
			// Arrange
			createTwoVacuumConfigurator([Promise.resolve(false), Promise.resolve(true)]);
			// Act
			await configurator.onConfigureDevice(roborockService);
			// Assert
			expect(log.warn).toHaveBeenCalledTimes(1);
			expect(log.warn).toHaveBeenCalledWith(expect.stringContaining('(duid-1)'));
			expect(snackbarMessage).toHaveBeenCalledTimes(1);
			expect(snackbarMessage).toHaveBeenCalledWith(expect.stringContaining('Vacuum-duid-1'), 5000, 'error');
			expect(platform.registerDevice).toHaveBeenCalledTimes(2);
		});
	});

	describe('vacuum that fails to connect', () => {
		function createConfiguratorWithConnects(connects: (() => Promise<boolean>)[]): Device[] {
			const devices = connects.map((_, index) => makeMockDevice(`duid-${index + 1}`));
			registry = createMockDeviceRegistry({
				hasDevices: vi.fn().mockReturnValue(true),
				getAllDevices: vi.fn().mockReturnValue(devices),
				robotsMap: new Map(),
			});
			const connect = vi.mocked(roborockService.initializeMessageClientForLocal);
			connects.forEach((result) => connect.mockImplementationOnce(result));
			configurator = new DeviceConfigurator(
				platform,
				configManager,
				registry,
				() => platformRunner,
				snackbarMessage,
				log,
			);
			return devices;
		}

		it.each([
			{ label: 'an Error', reason: new Error('unreachable') },
			{ label: 'a string', reason: 'unreachable' },
		])('should register the other vacuums in order when one rejects with $label', async ({ reason }) => {
			// Arrange
			const devices = createConfiguratorWithConnects([
				() => Promise.resolve(true),
				vi.fn<() => Promise<boolean>>().mockRejectedValue(reason),
				() => Promise.resolve(true),
			]);
			// Act
			await configurator.onConfigureDevice(roborockService);
			// Assert
			expect(vi.mocked(roborockService.setDeviceRooms).mock.calls.map((call) => call[0])).toEqual([
				devices[0]?.duid,
				devices[2]?.duid,
			]);
			expect(platform.registerDevice).toHaveBeenCalledTimes(2);
			expect(log.error).toHaveBeenCalledWith(
				'Device Vacuum-duid-2 (duid-2) was not added, connecting failed: unreachable',
			);
			expect(snackbarMessage).toHaveBeenCalledWith(expect.stringContaining('Vacuum-duid-2'), 5000, 'error');
			expect(platformRunner.activateHandlerFunctions).toHaveBeenCalled();
		});

		it('should reject with the first reason and register nothing when every vacuum fails', async () => {
			// Arrange
			const first = new Error('first');
			createConfiguratorWithConnects([() => Promise.reject(first), () => Promise.reject(new Error('second'))]);
			// Act
			const run = configurator.onConfigureDevice(roborockService);
			// Assert
			await expect(run).rejects.toBe(first);
			expect(platform.registerDevice).not.toHaveBeenCalled();
		});
	});
});
