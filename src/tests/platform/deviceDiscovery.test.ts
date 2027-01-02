import type { MatterbridgeDynamicPlatform } from 'matterbridge';
import type { AnsiLogger } from 'matterbridge/logger';
import { afterEach, beforeEach, describe, expect, it, type MockedFunction, vi } from 'vitest';

import { DeviceDiscovery } from '../../platform/deviceDiscovery.js';
import type { DeviceRegistry } from '../../platform/deviceRegistry.js';
import type { PlatformConfigManager } from '../../platform/platformConfigManager.js';
import type { PlatformSchema } from '../../platform/schemaWatcher.js';
import { RoborockAuthenticateApi } from '../../roborockCommunication/api/authClient.js';
import { DeviceModel } from '../../roborockCommunication/models/deviceModel.js';
import type { Device, DeviceSpecs } from '../../roborockCommunication/models/index.js';
import { RoborockService } from '../../services/roborockService.js';
import type { WssSendSnackbarMessage } from '../../types/WssSendSnackbarMessage.js';
import { asType } from '../helpers/testUtils.js';
import {
	asPartial,
	createMockConfigManager,
	createMockDeviceRegistry,
	createMockLocalStorage,
	createMockLogger,
} from '../helpers/testUtils.js';

const mockAuthenticate = vi.hoisted(() => vi.fn());
const mockListDevices = vi.hoisted(() => vi.fn());
const mockInitializeMessageClient = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));

vi.mock('axios', () => ({
	default: { get: vi.fn(), post: vi.fn() },
}));

vi.mock('../../roborockCommunication/api/authClient.js', () => ({
	RoborockAuthenticateApi: vi.fn(function () {
		return {};
	}),
}));

vi.mock('../../initialData/regionUrls.js', () => ({
	REGION_URLS: { US: 'https://US', EU: 'https://EU', CN: 'https://CN', RU: 'https://RU' },
	getBaseUrl: vi.fn().mockReturnValue('https://api.example.com'),
}));

vi.mock('../../services/roborockService.js', () => ({
	RoborockService: vi.fn().mockImplementation(function () {
		return {
			authenticate: mockAuthenticate,
			listDevices: mockListDevices,
			initializeMessageClient: mockInitializeMessageClient,
			stopService: vi.fn(),
		};
	}),
}));

function makeDevice(duid: string, model: DeviceModel | string, name = 'TestVac', serialNumber = '123'): Device {
	return asPartial<Device>({
		duid,
		name,
		serialNumber,
		specs: asPartial<DeviceSpecs>({ model: asType<DeviceModel>(model) }),
	});
}

describe('DeviceDiscovery', () => {
	let log: AnsiLogger;
	let platform: MatterbridgeDynamicPlatform;
	let configManager: PlatformConfigManager;
	let registry: DeviceRegistry;
	let toastMessage: WssSendSnackbarMessage;
	let discovery: DeviceDiscovery;

	beforeEach(() => {
		log = createMockLogger();
		platform = asPartial<MatterbridgeDynamicPlatform>({
			onConfigChanged: vi.fn().mockResolvedValue(undefined),
			setSelectDevice: vi.fn(),
		});
		configManager = createMockConfigManager();

		Object.defineProperty(configManager, 'cleanModeSettings', { get: () => undefined, configurable: true });
		Object.defineProperty(configManager, 'isAdvancedFeatureEnabled', { get: () => false, configurable: true });
		Object.defineProperty(configManager, 'alwaysExecuteAuthentication', { get: () => false, configurable: true });
		Object.defineProperty(configManager, 'refreshInterval', { get: () => 60, configurable: true });
		Object.defineProperty(configManager, 'region', { get: () => 'US', configurable: true });
		Object.defineProperty(configManager, 'isServerModeEnabled', { get: () => true, configurable: true });
		Object.defineProperty(configManager, 'isDeviceAllowed', {
			value: vi.fn().mockReturnValue(true),
			configurable: true,
			writable: true,
		});

		registry = createMockDeviceRegistry();
		toastMessage = vi.fn() as WssSendSnackbarMessage;

		const persist = createMockLocalStorage({
			getItem: vi.fn().mockResolvedValue('existing-session-id'),
		});

		discovery = new DeviceDiscovery(platform, configManager, registry, () => persist, toastMessage, log);

		mockAuthenticate.mockResolvedValue({ userData: { rriot: {} }, shouldContinue: true, isSuccess: false });
		mockListDevices.mockResolvedValue([]);
		mockInitializeMessageClient.mockResolvedValue(undefined);
	});

	afterEach(() => {
		vi.clearAllMocks();
	});

	it('should log warning when device is not allowed', async () => {
		const allowedDevice = makeDevice('duid-1', 'roborock.vacuum.s7');
		const disallowedDevice = makeDevice('duid-2', 'roborock.vacuum.q7');
		mockListDevices.mockResolvedValue([allowedDevice, disallowedDevice]);

		Object.defineProperty(configManager, 'isDeviceAllowed', {
			value: (device: { duid?: string }) => device.duid === 'duid-1',
			configurable: true,
		});

		await discovery.discoverDevices();

		expect(log.warn).toHaveBeenCalledWith(expect.stringContaining('duid-2'));
		expect(log.warn).toHaveBeenCalledWith(expect.stringContaining('isDeviceAllowed = false'));
	});

	it('should log warning when device model is not supported', async () => {
		const unsupportedDevice = makeDevice('duid-3', 'other.device.model');
		mockListDevices.mockResolvedValue([unsupportedDevice]);

		Object.defineProperty(configManager, 'isDeviceAllowed', {
			value: () => true,
			configurable: true,
		});

		await discovery.discoverDevices();

		expect(log.warn).toHaveBeenCalledWith(expect.stringContaining('isDeviceSupported = false'));
	});

	it('should return false when authentication fails', async () => {
		mockAuthenticate.mockResolvedValue({ userData: undefined, shouldContinue: false, isSuccess: false });

		const result = await discovery.discoverDevices();

		expect(result).toBe(false);
	});

	describe('region lookup', () => {
		it.each([
			{ region: 'AUTO', lookupUrls: ['https://US', 'https://EU', 'https://CN', 'https://RU'] },
			{ region: 'US', lookupUrls: undefined },
		])('should build the auth api with lookup urls $lookupUrls when region is $region', async (testCase) => {
			// Arrange
			Object.defineProperty(configManager, 'region', { get: () => testCase.region, configurable: true });
			await discovery.discoverDevices();
			const factories = vi.mocked(RoborockService).mock.calls[0][0];
			// Act
			factories.authenticateApiFactory?.(log, 'https://base');
			// Assert
			expect(RoborockAuthenticateApi).toHaveBeenCalledWith(
				log,
				expect.anything(),
				'existing-session-id',
				'https://base',
				testCase.lookupUrls,
			);
		});
	});

	describe('onLoginWorked', () => {
		let onLoginWorked: MockedFunction<() => Promise<void>>;

		beforeEach(() => {
			onLoginWorked = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
			const persist = createMockLocalStorage({ getItem: vi.fn().mockResolvedValue('existing-session-id') });
			discovery = new DeviceDiscovery(
				platform,
				configManager,
				registry,
				() => persist,
				toastMessage,
				log,
				onLoginWorked,
			);
		});

		it('should call it once after listDevices resolves', async () => {
			await discovery.discoverDevices();

			expect(onLoginWorked).toHaveBeenCalledTimes(1);
			expect(mockListDevices.mock.invocationCallOrder[0]).toBeLessThan(onLoginWorked.mock.invocationCallOrder[0]);
		});

		it('should not call it when authentication fails', async () => {
			mockAuthenticate.mockResolvedValue({ userData: undefined, shouldContinue: false, isSuccess: false });

			await discovery.discoverDevices();

			expect(onLoginWorked).not.toHaveBeenCalled();
		});

		it('should not call it when listDevices rejects', async () => {
			mockListDevices.mockRejectedValue(new Error('token rejected'));

			await expect(discovery.discoverDevices()).rejects.toThrow('token rejected');

			expect(onLoginWorked).not.toHaveBeenCalled();
		});
	});

	it('should return false when no vacuums found after filtering', async () => {
		const unsupportedDevice = makeDevice('duid-x', 'unsupported.model');
		mockListDevices.mockResolvedValue([unsupportedDevice]);

		Object.defineProperty(configManager, 'isDeviceAllowed', {
			value: () => true,
			configurable: true,
		});

		const result = await discovery.discoverDevices();

		expect(result).toBe(false);
		expect(log.error).toHaveBeenCalledWith('Initializing: No device found');
	});

	describe('select devices', () => {
		let setSelectDevice: MockedFunction<MatterbridgeDynamicPlatform['setSelectDevice']>;

		beforeEach(() => {
			setSelectDevice = vi.mocked(platform.setSelectDevice);
		});

		it('should register every supported device by duid when no white list filter applies', async () => {
			// Arrange
			mockListDevices.mockResolvedValue([
				makeDevice('duid-1', 'roborock.vacuum.s7', 'Vac One', 'sn-1'),
				makeDevice('duid-2', 'roborock.vacuum.q7', 'Vac Two', 'sn-2'),
			]);
			// Act
			await discovery.discoverDevices();
			// Assert
			expect(setSelectDevice).toHaveBeenCalledWith('duid-1', 'Vac One', undefined, 'wifi');
			expect(setSelectDevice).toHaveBeenCalledWith('duid-2', 'Vac Two', undefined, 'wifi');
			expect(setSelectDevice).not.toHaveBeenCalledWith('sn-1', expect.anything(), undefined, expect.anything());
		});

		it('should register the select entry under sn when sn is set', async () => {
			// Arrange
			mockListDevices.mockResolvedValue([
				Object.assign(makeDevice('duid-1', 'roborock.vacuum.s7', 'Vac One'), { sn: 'SN-1' }),
			]);
			// Act
			await discovery.discoverDevices();
			// Assert
			expect(setSelectDevice).toHaveBeenCalledWith('SN-1', 'Vac One', undefined, 'wifi');
			expect(setSelectDevice).not.toHaveBeenCalledWith('duid-1', expect.anything(), undefined, expect.anything());
		});

		it('should register the select entry under duid when sn is empty', async () => {
			// Arrange
			mockListDevices.mockResolvedValue([
				Object.assign(makeDevice('duid-1', 'roborock.vacuum.s7', 'Vac One'), { sn: '' }),
			]);
			// Act
			await discovery.discoverDevices();
			// Assert
			expect(setSelectDevice).toHaveBeenCalledWith('duid-1', 'Vac One', undefined, 'wifi');
		});

		it('should register the select entry under duid when sn is missing', async () => {
			// Arrange
			mockListDevices.mockResolvedValue([makeDevice('duid-2', 'roborock.vacuum.q7', 'Vac Two')]);
			// Act
			await discovery.discoverDevices();
			// Assert
			expect(setSelectDevice).toHaveBeenCalledWith('duid-2', 'Vac Two', undefined, 'wifi');
		});

		it('should pass both sn and duid to isDeviceAllowed when sn is set', async () => {
			// Arrange
			mockListDevices.mockResolvedValue([
				Object.assign(makeDevice('duid-1', 'roborock.vacuum.s7', 'Vac One'), { sn: 'SN-1' }),
			]);
			const isDeviceAllowed = vi.fn().mockReturnValue(true);
			Object.defineProperty(configManager, 'isDeviceAllowed', { value: isDeviceAllowed, configurable: true });
			// Act
			await discovery.discoverDevices();
			// Assert
			expect(isDeviceAllowed).toHaveBeenCalledWith({ duid: 'duid-1', serialNumber: 'SN-1' });
		});

		it('should pass duid and an undefined serialNumber to isDeviceAllowed when sn is missing', async () => {
			// Arrange
			mockListDevices.mockResolvedValue([makeDevice('duid-2', 'roborock.vacuum.q7', 'Vac Two')]);
			const isDeviceAllowed = vi.fn().mockReturnValue(true);
			Object.defineProperty(configManager, 'isDeviceAllowed', { value: isDeviceAllowed, configurable: true });
			// Act
			await discovery.discoverDevices();
			// Assert
			expect(isDeviceAllowed).toHaveBeenCalledWith(
				expect.objectContaining({ duid: 'duid-2', serialNumber: undefined }),
			);
		});

		it('should still register devices hidden by the white list while only allowed devices are registered', async () => {
			// Arrange
			mockListDevices.mockResolvedValue([
				makeDevice('duid-1', 'roborock.vacuum.s7', 'Vac One'),
				makeDevice('duid-2', 'roborock.vacuum.q7', 'Vac Two'),
			]);
			Object.defineProperty(configManager, 'isDeviceAllowed', {
				value: (device: { duid?: string }) => device.duid === 'duid-1',
				configurable: true,
			});
			// Act
			const result = await discovery.discoverDevices();
			// Assert
			expect(setSelectDevice).toHaveBeenCalledTimes(2);
			expect(setSelectDevice).toHaveBeenCalledWith('duid-2', 'Vac Two', undefined, 'wifi');
			expect(log.warn).toHaveBeenCalledWith(expect.stringContaining('duid-2'));
			expect(registry.registerDevice).toHaveBeenCalledTimes(1);
			expect(result).toBe(true);
		});

		it('should not register an unsupported model for selection', async () => {
			// Arrange
			mockListDevices.mockResolvedValue([makeDevice('duid-3', 'other.device.model', 'Other')]);
			// Act
			await discovery.discoverDevices();
			// Assert
			expect(setSelectDevice).not.toHaveBeenCalled();
		});

		it('should register only the supported device when the list mixes supported and unsupported models', async () => {
			// Arrange
			mockListDevices.mockResolvedValue([
				makeDevice('duid-1', 'roborock.vacuum.s7', 'Vac One'),
				makeDevice('duid-3', 'other.device.model', 'Other'),
			]);
			// Act
			await discovery.discoverDevices();
			// Assert
			expect(setSelectDevice).toHaveBeenCalledTimes(1);
			expect(setSelectDevice).toHaveBeenCalledWith('duid-1', 'Vac One', undefined, 'wifi');
		});

		it('should not register any device and return false when the device list is empty', async () => {
			// Arrange
			mockListDevices.mockResolvedValue([]);
			// Act
			const result = await discovery.discoverDevices();
			// Assert
			expect(setSelectDevice).not.toHaveBeenCalled();
			expect(result).toBe(false);
		});

		it('should call setSelectDevice before the white list filter runs', async () => {
			// Arrange
			mockListDevices.mockResolvedValue([makeDevice('duid-1', 'roborock.vacuum.s7', 'Vac One')]);
			const isDeviceAllowed = vi.fn().mockReturnValue(true);
			Object.defineProperty(configManager, 'isDeviceAllowed', { value: isDeviceAllowed, configurable: true });
			// Act
			await discovery.discoverDevices();
			// Assert
			expect(setSelectDevice.mock.invocationCallOrder[0]).toBeLessThan(isDeviceAllowed.mock.invocationCallOrder[0]);
		});

		it('should not register any device when authentication is incomplete', async () => {
			// Arrange
			mockAuthenticate.mockResolvedValue({ userData: undefined, shouldContinue: false, isSuccess: false });
			// Act
			await discovery.discoverDevices();
			// Assert
			expect(setSelectDevice).not.toHaveBeenCalled();
		});
	});

	describe('vacuum picker publish', () => {
		let setSchema: MockedFunction<MatterbridgeDynamicPlatform['setSchema']>;
		let getSchema: MockedFunction<MatterbridgeDynamicPlatform['getSchema']>;
		let pickerDiscovery: DeviceDiscovery;

		function shippedSchema(): PlatformSchema {
			return asType<PlatformSchema>({
				properties: {
					devices: {
						description: 'To choose vacuums, log in and restart Matterbridge first.',
						properties: {
							whiteList: { type: 'array', items: { type: 'string' }, uniqueItems: true, 'ui:widget': 'hidden' },
						},
					},
					deviceNaming: {
						dependencies: {
							overrideMatterConfiguration: {
								then: {
									properties: {
										deviceProductNames: {
											items: {
												properties: {
													serialNumber: { title: 'Serial number', type: 'string' },
													productName: { title: 'Model name', type: 'string' },
												},
											},
										},
									},
								},
							},
						},
					},
				},
			});
		}

		function pickerOptionValues(schema: unknown): string[] {
			const root = asType<{
				properties: { devices: { properties: { whiteList: { items: { enum: string[] } } } } };
			}>(schema);
			return root.properties.devices.properties.whiteList.items.enum;
		}

		function nameOneOf(schema: unknown): { const: string; title: string }[] | undefined {
			const root = asType<{
				properties: {
					deviceNaming: {
						dependencies: {
							overrideMatterConfiguration: {
								then: {
									properties: {
										deviceProductNames: {
											items: { properties: { serialNumber: { oneOf?: { const: string; title: string }[] } } };
										};
									};
								};
							};
						};
					};
				};
			}>(schema);
			return root.properties.deviceNaming.dependencies.overrideMatterConfiguration.then.properties.deviceProductNames
				.items.properties.serialNumber.oneOf;
		}

		function makeSerialDevice(duid: string, name: string, sn: string): Device {
			return Object.assign(makeDevice(duid, 'roborock.vacuum.s7', name), { sn });
		}

		beforeEach(() => {
			getSchema = vi.fn<MatterbridgeDynamicPlatform['getSchema']>().mockResolvedValue(shippedSchema());
			setSchema = vi.fn<MatterbridgeDynamicPlatform['setSchema']>();
			const schemaPlatform = asPartial<MatterbridgeDynamicPlatform>({
				onConfigChanged: vi.fn().mockResolvedValue(undefined),
				setSelectDevice: vi.fn(),
				getSchema,
				setSchema,
			});
			Object.defineProperty(configManager, 'whiteList', { get: () => [], configurable: true });
			pickerDiscovery = new DeviceDiscovery(
				schemaPlatform,
				configManager,
				registry,
				() => createMockLocalStorage({ getItem: vi.fn().mockResolvedValue('existing-session-id') }),
				toastMessage,
				log,
			);
		});

		it('should publish the dropdown with every listed supported vacuum when the whitelist rejects them', async () => {
			// Arrange
			mockListDevices.mockResolvedValue([
				makeSerialDevice('duid-a', 'Alpha', 'SN-A'),
				makeSerialDevice('duid-b', 'Beta', ''),
			]);
			Object.defineProperty(configManager, 'isDeviceAllowed', {
				value: vi.fn().mockReturnValue(false),
				configurable: true,
				writable: true,
			});
			// Act
			await pickerDiscovery.discoverDevices();
			// Assert
			expect(setSchema).toHaveBeenCalledTimes(1);
			expect(pickerOptionValues(setSchema.mock.calls[0][0])).toEqual(['SN-A', 'duid-b']);
		});

		it('should publish a saved entry that is not in the account as its own option', async () => {
			// Arrange
			Object.defineProperty(configManager, 'whiteList', { get: () => ['SN-OLD'], configurable: true });
			mockListDevices.mockResolvedValue([makeSerialDevice('duid-a', 'Alpha', 'SN-A')]);
			// Act
			await pickerDiscovery.discoverDevices();
			// Assert
			expect(pickerOptionValues(setSchema.mock.calls[0][0])).toEqual(['SN-A', 'SN-OLD']);
		});

		it('should still publish the dropdown when discovery then returns false for no device', async () => {
			// Arrange
			mockListDevices.mockResolvedValue([makeSerialDevice('duid-a', 'Alpha', 'SN-A')]);
			Object.defineProperty(configManager, 'isDeviceAllowed', {
				value: vi.fn().mockReturnValue(false),
				configurable: true,
				writable: true,
			});
			// Act
			const result = await pickerDiscovery.discoverDevices();
			// Assert
			expect(result).toBe(false);
			expect(setSchema).toHaveBeenCalledTimes(1);
		});

		it('should keep the listed devices on discovery.devices', async () => {
			// Arrange
			const listed = [makeSerialDevice('duid-a', 'Alpha', 'SN-A'), makeSerialDevice('duid-b', 'Beta', 'SN-B')];
			mockListDevices.mockResolvedValue(listed);
			// Act
			await pickerDiscovery.discoverDevices();
			// Assert
			expect(pickerDiscovery.devices).toEqual(listed);
		});

		it('should return true and warn once when getSchema rejects on every try', async () => {
			// Arrange
			getSchema.mockRejectedValue(new Error('no response'));
			mockListDevices.mockResolvedValue([makeSerialDevice('duid-a', 'Alpha', 'SN-A')]);
			// Act
			const result = await pickerDiscovery.discoverDevices();
			// Assert
			expect(result).toBe(true);
			expect(getSchema).toHaveBeenCalledTimes(3);
			expect(setSchema).not.toHaveBeenCalled();
			expect(log.warn).toHaveBeenCalledWith(expect.stringContaining('Could not update the vacuum list'));
		});

		it('should not call getSchema when the listed vacuums are all unsupported', async () => {
			// Arrange
			mockListDevices.mockResolvedValue([makeDevice('duid-x', 'other.device.model', 'Other')]);
			// Act
			await pickerDiscovery.discoverDevices();
			// Assert
			expect(getSchema).not.toHaveBeenCalled();
		});

		it('should publish the model name picker with the saved rows when the config manager has a raw config', async () => {
			// Arrange
			Object.defineProperty(configManager, 'rawConfig', {
				get: () => ({
					deviceNaming: {
						overrideMatterConfiguration: true,
						deviceProductNames: [{ serialNumber: 'SN-OLD', productName: 'Old' }],
					},
				}),
				configurable: true,
			});
			mockListDevices.mockResolvedValue([makeSerialDevice('duid-a', 'Alpha', 'SN-A')]);
			// Act
			await pickerDiscovery.discoverDevices();
			// Assert
			expect(nameOneOf(setSchema.mock.calls[0][0])).toEqual([
				{ const: 'SN-A', title: 'Alpha' },
				{ const: 'SN-OLD', title: 'Unknown vacuum 1 (not in your account)' },
			]);
		});

		it('should leave the model name picker off when the config manager has no raw config', async () => {
			// Arrange
			mockListDevices.mockResolvedValue([makeSerialDevice('duid-a', 'Alpha', 'SN-A')]);
			// Act
			await pickerDiscovery.discoverDevices();
			// Assert
			expect(nameOneOf(setSchema.mock.calls[0][0])).toBeUndefined();
		});
	});

	describe('problem', () => {
		const vacuum = () => makeDevice('duid-1', 'roborock.vacuum.s7');

		it('should be login when authentication is incomplete', async () => {
			mockAuthenticate.mockResolvedValue({ userData: undefined, shouldContinue: false, isSuccess: false });

			const result = await discovery.discoverDevices();

			expect(result).toBe(false);
			expect(discovery.problem).toBe('login');
		});

		it('should be account and pass the error through when listDevices rejects', async () => {
			const error = new Error('token rejected');
			mockListDevices.mockRejectedValue(error);

			await expect(discovery.discoverDevices()).rejects.toBe(error);

			expect(discovery.problem).toBe('account');
		});

		it('should be noVacuum when there is no usable vacuum', async () => {
			mockListDevices.mockResolvedValue([]);

			await discovery.discoverDevices();

			expect(discovery.problem).toBe('noVacuum');
		});

		it('should be connection when initializeMessageClient rejects', async () => {
			mockListDevices.mockResolvedValue([vacuum()]);
			mockInitializeMessageClient.mockRejectedValue(new Error('no broker'));

			await expect(discovery.discoverDevices()).rejects.toThrow('no broker');

			expect(discovery.problem).toBe('connection');
		});

		it('should clear an earlier problem when a later discovery works', async () => {
			mockListDevices.mockResolvedValue([]);
			await discovery.discoverDevices();
			mockListDevices.mockResolvedValue([vacuum()]);

			const result = await discovery.discoverDevices();

			expect(result).toBe(true);
			expect(discovery.problem).toBeUndefined();
		});
	});
});
