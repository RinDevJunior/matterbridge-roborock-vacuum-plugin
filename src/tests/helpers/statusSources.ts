import { RvcOperationalState, ServiceArea } from 'matterbridge/matter/clusters';
import { vi } from 'vitest';

import {
	createDefaultSettingsSections,
	type RoborockPluginPlatformConfig,
} from '../../model/RoborockPluginPlatformConfig.js';
import type { DeviceDiscovery } from '../../platform/deviceDiscovery.js';
import { DeviceRegistry } from '../../platform/deviceRegistry.js';
import { PlatformConfigManager } from '../../platform/platformConfigManager.js';
import { PlatformState } from '../../platform/platformState.js';
import type { StatusSources } from '../../platform/statusPage/statusSnapshot.js';
import { type Device, DeviceModel, type DeviceSpecs } from '../../roborockCommunication/models/index.js';
import type { RoborockService } from '../../services/roborockService.js';
import type { RoborockVacuumCleaner } from '../../types/roborockVacuumCleaner.js';
import { asPartial, asType, createMockLogger, createMockMatterbridge, createMockRoborockService } from './testUtils.js';

export const NOW = 10_000_000;

export function makeDevice(duid = 'duid-1', overrides: Partial<Device> = {}): Device {
	return asPartial<Device>({
		duid,
		name: `Vacuum ${duid}`,
		sn: `sn-${duid}`,
		pv: '1.0',
		fv: '02.00.00',
		productId: 'product-1',
		specs: asPartial<DeviceSpecs>({ model: DeviceModel.S8 }),
		store: asPartial<Device['store']>({
			homeData: asPartial<Device['store']['homeData']>({
				products: [asType({ id: 'product-1', name: 'Roborock S8' })],
			}),
		}),
		...overrides,
	});
}

/** Attribute values by name; the three clusters that share `currentMode` use their own key. */
export interface RobotAttributes {
	operationalState?: number;
	runMode?: number;
	cleanMode?: number;
	batPercentRemaining?: number | null;
	currentArea?: number | null;
}

export function makeRobot(
	attributes: RobotAttributes = {},
	overrides: Partial<RoborockVacuumCleaner> = {},
	cluster: { runMode: number; cleanMode: number } = { runMode: 0, cleanMode: 0 },
): RoborockVacuumCleaner {
	const getAttribute = vi.fn((clusterId: number, name: string): unknown => {
		if (name === 'currentMode') return clusterId === cluster.cleanMode ? attributes.cleanMode : attributes.runMode;
		return new Map<string, unknown>(Object.entries(attributes)).get(name);
	});

	return asPartial<RoborockVacuumCleaner>({
		device: makeDevice(),
		lifecycle: asPartial<RoborockVacuumCleaner['lifecycle']>({ isReady: true }),
		lastUpdateAt: NOW,
		lastHeardAt: NOW,
		lastVacuumErrorCode: undefined,
		cleanModeSetting: undefined,
		dockStationStatus: undefined,
		homeInFo: asPartial<RoborockVacuumCleaner['homeInFo']>({ activeMapId: -1 }),
		getAttribute: asType<RoborockVacuumCleaner['getAttribute']>(getAttribute),
		...overrides,
	});
}

export function makeArea(areaId: number, mapId: number, locationName: string | undefined): ServiceArea.Area {
	return new ServiceArea.Area({
		areaId,
		mapId,
		areaInfo: new ServiceArea.AreaInfo({
			locationInfo: locationName === undefined ? null : { locationName, floorNumber: 0, areaType: null },
			landmarkInfo: null,
		}),
	});
}

export function makeService(overrides: Partial<RoborockService> = {}): RoborockService {
	return createMockRoborockService({
		getSupportedMaps: vi.fn().mockReturnValue([]),
		getSupportedAreasIndexMap: vi.fn().mockReturnValue(undefined),
		getConnectionRoute: vi.fn().mockReturnValue('local'),
		...overrides,
	});
}

export function makeConfig(overrides: Partial<PlatformConfigManager> = {}): PlatformConfigManager {
	return asPartial<PlatformConfigManager>({
		refreshInterval: 60,
		isServerModeEnabled: false,
		isMultipleMapEnabled: false,
		isLiveMapUpdatesEnabled: false,
		isCustomCleanModeMappingEnabled: false,
		includeVacuumErrorStatus: false,
		includeDockStationStatus: false,
		isFilterMonitoringEnabled: false,
		isReachabilityEnabled: false,
		validateConfig: () => true,
		isDeviceAllowed: () => true,
		...overrides,
	});
}

export interface SourcesOptions {
	robots?: RoborockVacuumCleaner[];
	devices?: Device[];
	registered?: Device[];
	finished?: boolean;
	completed?: boolean;
	problem?: DeviceDiscovery['problem'];
	configManager?: PlatformConfigManager;
	roborockService?: RoborockService;
}

/** A finished, successful start unless the options say otherwise. */
export function makeSources(options: SourcesOptions = {}): StatusSources {
	const registry = new DeviceRegistry();
	for (const device of options.registered ?? []) registry.registerDevice(device);
	for (const robot of options.robots ?? []) registry.registerRobot(robot);

	const state = new PlatformState();
	state.setStartFinished(options.finished ?? true);
	state.setStartupCompleted(options.completed ?? true);

	return {
		registry,
		state,
		log: createMockLogger(),
		discovery: asPartial<DeviceDiscovery>({ devices: options.devices ?? [], problem: options.problem }),
		configManager: options.configManager ?? makeConfig(),
		roborockService: 'roborockService' in options ? options.roborockService : makeService(),
		matterbridge: createMockMatterbridge({ matterbridgeVersion: '3.11.9', bridgeMode: 'childbridge' }),
	};
}

export const SECRET_MARK = 'SECRET-';
export const SECRET_IP = '192.168.77.88';
export const secret = (name: string): string => `${SECRET_MARK}${name}`;

/** A vacuum whose secret and personal values all carry `SECRET_MARK`. */
export function makeSecretDevice(id: string): Device {
	return asType<Device>({
		...makeDevice(secret(`duid-${id}`), { name: 'Robby' }),
		sn: secret('sn'),
		serialNumber: secret('serial'),
		localKey: secret('local-key'),
		ip: SECRET_IP,
		specs: asPartial<DeviceSpecs>({
			model: DeviceModel.S8,
			id: secret('spec-id'),
			serialNumber: secret('spec-serial'),
		}),
		store: {
			localKey: secret('store-local-key'),
			userData: {
				username: secret('store-user'),
				token: secret('token'),
				rruid: secret('rruid'),
				rriot: { u: secret('u'), s: secret('s'), h: secret('h'), k: secret('k') },
			},
			homeData: { name: secret('home'), products: [] },
		},
	});
}

/** A running vacuum and a missing one, with secrets in the account, email and device settings. */
export function makeSecretSources(serviceOverrides: Partial<RoborockService> = {}): StatusSources {
	const config = asPartial<RoborockPluginPlatformConfig>({
		name: 'Test',
		authentication: {
			username: secret('user@example.com'),
			password: secret('password'),
			verificationCode: secret('code'),
			region: 'US',
			authenticationMethod: 'Password',
		},
		...createDefaultSettingsSections(),
	});
	config.email = {
		...config.email,
		enableEmailNotification: true,
		smtpHost: secret('smtp-host'),
		smtpUser: secret('smtp-user'),
		smtpPassword: secret('smtp-password'),
		recipient: secret('recipient@example.com'),
	};
	const device = makeSecretDevice('a');
	const robot = makeRobot(
		{ operationalState: RvcOperationalState.OperationalState.Running, currentArea: 1 },
		{ device, serialNumber: secret('robot-serial'), lastVacuumErrorCode: 1 },
	);
	return makeSources({
		robots: [robot],
		devices: [device, makeSecretDevice('b')],
		configManager: PlatformConfigManager.create(config, createMockLogger()),
		roborockService: makeService({
			getSupportedAreas: vi.fn().mockReturnValue([makeArea(1, 0, 'Kitchen')]),
			...serviceOverrides,
		}),
	});
}
