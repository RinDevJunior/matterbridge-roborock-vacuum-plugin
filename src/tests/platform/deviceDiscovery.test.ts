import type { MatterbridgeDynamicPlatform } from 'matterbridge';
import type { AnsiLogger } from 'matterbridge/logger';
import { afterEach, beforeEach, describe, expect, it, type MockedFunction, vi } from 'vitest';

import { DeviceDiscovery } from '../../platform/deviceDiscovery.js';
import type { DeviceRegistry } from '../../platform/deviceRegistry.js';
import type { PlatformConfigManager } from '../../platform/platformConfigManager.js';
import { DeviceModel } from '../../roborockCommunication/models/deviceModel.js';
import type { Device, DeviceSpecs } from '../../roborockCommunication/models/index.js';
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

vi.mock('../../initialData/regionUrls.js', () => ({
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
});
