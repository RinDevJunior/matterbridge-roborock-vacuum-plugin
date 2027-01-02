import { PlatformMatterbridge } from 'matterbridge';
import { AnsiLogger } from 'matterbridge/logger';
import type { LocalStorage } from 'node-persist';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createDefaultSettingsSections, RoborockPluginPlatformConfig } from '../model/RoborockPluginPlatformConfig.js';
import { RoborockMatterbridgePlatform } from '../module.js';
import type { PlatformSchema } from '../platform/schemaWatcher.js';
import { watchSchema } from '../platform/schemaWatcher.js';
import { DeviceModel } from '../roborockCommunication/models/deviceModel.js';
import type { Device, DeviceSpecs } from '../roborockCommunication/models/index.js';
import { asPartial, asType, createMockLocalStorage, createMockLogger } from './helpers/testUtils.js';

vi.mock('../platform/schemaWatcher.js', () => ({
	watchSchema: vi.fn(),
}));

function createMockMatterbridge(): PlatformMatterbridge {
	return asPartial<PlatformMatterbridge>({
		matterbridgeVersion: '3.5.5',
		matterbridgePluginDirectory: '/tmp',
		matterbridgeDirectory: '/tmp',
	});
}

function createMockConfig(whiteList: string[]): RoborockPluginPlatformConfig {
	const defaults = createDefaultSettingsSections();
	return asType<RoborockPluginPlatformConfig>({
		name: 'TestPlatform',
		authentication: { username: 'test', region: 'US', password: 'test', authenticationMethod: 'Password' },
		...defaults,
		devices: { ...defaults.devices, whiteList },
		troubleshooting: { debug: false, sanitizeSensitiveLogs: false, unregisterOnShutdown: false },
		persistDirectory: '/tmp',
	});
}

function createShippedSchema(): PlatformSchema {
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
									items: { properties: { serialNumber: { title: 'Serial number', type: 'string' } } },
								},
							},
						},
					},
				},
			},
		},
	});
}

function makeSerialDevice(duid: string, name: string, sn: string): Device {
	return asPartial<Device>({
		duid,
		name,
		sn,
		specs: asPartial<DeviceSpecs>({ model: asType<DeviceModel>(DeviceModel.S7) }),
	});
}

function optionTitles(schema: PlatformSchema): string[] {
	const root = asType<{ properties: { devices: { properties: { whiteList: Record<string, unknown> } } } }>(schema);
	return asType<string[]>(root.properties.devices.properties.whiteList['ui:enumNames']);
}

function nameTitles(schema: PlatformSchema): string[] {
	const root = asType<{
		properties: {
			deviceNaming: {
				dependencies: {
					overrideMatterConfiguration: {
						then: {
							properties: {
								deviceProductNames: { items: { properties: { serialNumber: { oneOf: { title: string }[] } } } };
							};
						};
					};
				};
			};
		};
	}>(schema);
	const serial =
		root.properties.deviceNaming.dependencies.overrideMatterConfiguration.then.properties.deviceProductNames.items
			.properties.serialNumber;
	return serial.oneOf.map((option) => option.title);
}

describe('module.ts vacuum picker wiring', () => {
	let mockLogger: AnsiLogger;
	let mockPersist: LocalStorage;

	beforeEach(() => {
		vi.clearAllMocks();
		mockLogger = createMockLogger();
		mockPersist = createMockLocalStorage({
			init: vi.fn().mockResolvedValue(undefined),
			getItem: vi.fn().mockResolvedValue(undefined),
			setItem: vi.fn().mockResolvedValue(undefined),
		});
		vi.mocked(watchSchema).mockReturnValue(() => undefined);
	});

	afterEach(() => {
		vi.clearAllMocks();
	});

	async function startPlatform(whiteList: string[]): Promise<RoborockMatterbridgePlatform> {
		const platform = new RoborockMatterbridgePlatform(
			createMockMatterbridge(),
			mockLogger,
			createMockConfig(whiteList),
		);
		Object.defineProperty(platform, 'ready', { value: Promise.resolve() });
		Object.defineProperty(platform, 'clearSelect', { value: vi.fn().mockResolvedValue(undefined) });
		platform.persist = mockPersist;
		vi.spyOn(platform.discovery, 'discoverDevices').mockResolvedValue(false);
		await platform.onStart();
		return platform;
	}

	function captureWatcherCallback(): (schema: PlatformSchema) => void {
		const call = vi.mocked(watchSchema).mock.calls[0];
		return call[0];
	}

	it('should pass a dropdown schema to setSchema when vacuums are known', async () => {
		// Arrange
		const platform = await startPlatform([]);
		platform.discovery.devices = [makeSerialDevice('duid-alpha', 'Alpha', 'SN-ALPHA')];
		const setSchema = vi.spyOn(platform, 'setSchema').mockImplementation(() => undefined);
		const shipped = createShippedSchema();
		// Act
		captureWatcherCallback()(shipped);
		// Assert
		expect(setSchema).toHaveBeenCalledTimes(1);
		expect(optionTitles(vi.mocked(setSchema).mock.calls[0][0])).toEqual(['Alpha']);
	});

	it('should pass the schema through unchanged when no vacuum is known', async () => {
		// Arrange
		const platform = await startPlatform([]);
		platform.discovery.devices = [];
		const setSchema = vi.spyOn(platform, 'setSchema').mockImplementation(() => undefined);
		const shipped = createShippedSchema();
		// Act
		captureWatcherCallback()(shipped);
		// Assert
		expect(setSchema).toHaveBeenCalledTimes(1);
		expect(vi.mocked(setSchema).mock.calls[0][0]).toBe(shipped);
	});

	it('should build the dropdown from the current config whiteList, not the one read at startup', async () => {
		// Arrange
		const platform = await startPlatform(['SN-ALPHA']);
		platform.discovery.devices = [makeSerialDevice('duid-alpha', 'Alpha', 'SN-ALPHA')];
		platform.config = { ...platform.config, devices: { ...platform.config.devices, whiteList: ['SN-OLD'] } };
		const setSchema = vi.spyOn(platform, 'setSchema').mockImplementation(() => undefined);
		// Act
		captureWatcherCallback()(createShippedSchema());
		// Assert
		expect(optionTitles(vi.mocked(setSchema).mock.calls[0][0])).toEqual([
			'Alpha',
			'Unknown vacuum 1 (not in your account)',
		]);
	});

	it('should build the model name picker from the current config rows, not the ones read at startup', async () => {
		// Arrange
		const platform = await startPlatform([]);
		platform.discovery.devices = [makeSerialDevice('duid-alpha', 'Alpha', 'SN-ALPHA')];
		platform.config = {
			...platform.config,
			deviceNaming: {
				...platform.config.deviceNaming,
				overrideMatterConfiguration: true,
				deviceProductNames: [{ serialNumber: 'SN-OLD', productName: 'Old' }],
			},
		};
		const setSchema = vi.spyOn(platform, 'setSchema').mockImplementation(() => undefined);
		// Act
		captureWatcherCallback()(createShippedSchema());
		// Assert
		expect(nameTitles(vi.mocked(setSchema).mock.calls[0][0])).toEqual([
			'Alpha',
			'Unknown vacuum 1 (not in your account)',
		]);
	});

	it('should build the dropdown with no saved entries when the config has no devices section', async () => {
		// Arrange
		const platform = await startPlatform(['SN-OLD']);
		platform.discovery.devices = [makeSerialDevice('duid-alpha', 'Alpha', 'SN-ALPHA')];
		const config = { ...platform.config };
		Reflect.deleteProperty(config, 'devices');
		platform.config = config;
		const setSchema = vi.spyOn(platform, 'setSchema').mockImplementation(() => undefined);
		// Act
		captureWatcherCallback()(createShippedSchema());
		// Assert
		expect(optionTitles(vi.mocked(setSchema).mock.calls[0][0])).toEqual(['Alpha']);
	});
});
