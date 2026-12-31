import { PlatformMatterbridge } from 'matterbridge';
import type { LocalStorage } from 'node-persist';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createDefaultSettingsSections, RoborockPluginPlatformConfig } from '../model/RoborockPluginPlatformConfig.js';
import initializePlugin, { RoborockMatterbridgePlatform } from '../module.js';
import { CleaningRunStateStore } from '../services/cleaningRunStateStore.js';
import { asPartial, asType, createMockLocalStorage, createMockLogger } from './helpers/testUtils.js';

const AUTHENTICATION = { username: 'test', region: 'US', authenticationMethod: 'Password', password: 'test' } as const;

/** Current layout. `persistFlag` drives `advanced.enablePersistCleaningState`. */
function createConfig(persistFlag: boolean): RoborockPluginPlatformConfig {
	return asType<RoborockPluginPlatformConfig>({
		name: 'TestPlatform',
		authentication: { ...AUTHENTICATION },
		...createDefaultSettingsSections(),
		advanced: { ...createDefaultSettingsSections().advanced, enablePersistCleaningState: persistFlag },
	});
}

/** Old (v1) layout with the retired "Clear Storage On Startup" switch on. Migration turns it into a one-time clear. */
function createLegacyClearStorageConfig(): RoborockPluginPlatformConfig {
	return asType<RoborockPluginPlatformConfig>({
		name: 'TestPlatform',
		authentication: { ...AUTHENTICATION },
		advancedFeature: {
			enableAdvancedFeature: true,
			settings: { clearStorageOnStartup: true, enablePersistCleaningState: true },
		},
	});
}

describe('module onStart cleaning-run store wiring', () => {
	let persist: LocalStorage;
	let keys: ReturnType<typeof vi.fn>;
	let removeItem: ReturnType<typeof vi.fn>;
	let matterbridge: PlatformMatterbridge;

	function prepareStartupStubs(platform: RoborockMatterbridgePlatform): RoborockMatterbridgePlatform {
		Object.defineProperty(platform, 'clearSelect', { value: vi.fn().mockResolvedValue(undefined) });
		Object.defineProperty(platform, 'ready', { value: Promise.resolve() });
		// Stop onStart right after the store wiring: discovery fails, so no device setup runs.
		vi.spyOn(platform.discovery, 'discoverDevices').mockResolvedValue(false);
		platform.persist = persist;
		return platform;
	}

	function createPlatform(config: RoborockPluginPlatformConfig): RoborockMatterbridgePlatform {
		return prepareStartupStubs(new RoborockMatterbridgePlatform(matterbridge, createMockLogger(), config));
	}

	/** Builds through initializePlugin so the legacy config migration runs before onStart. */
	function createPlatformFromFactory(config: RoborockPluginPlatformConfig): RoborockMatterbridgePlatform {
		const platform = prepareStartupStubs(initializePlugin(matterbridge, createMockLogger(), config));
		vi.spyOn(platform, 'saveConfig').mockImplementation(() => {});
		return platform;
	}

	beforeEach(() => {
		vi.clearAllMocks();
		keys = vi.fn().mockResolvedValue([]);
		removeItem = vi.fn().mockResolvedValue({});
		persist = createMockLocalStorage({
			init: vi.fn().mockResolvedValue(undefined),
			keys,
			removeItem,
		});
		matterbridge = asPartial<PlatformMatterbridge>({
			matterbridgeVersion: '3.5.5',
			matterbridgePluginDirectory: '/tmp',
			matterbridgeDirectory: '/tmp',
		});
	});

	it('should create a CleaningRunStateStore after onStart when the flag is ON', async () => {
		const platform = createPlatform(createConfig(true));

		await platform.onStart();

		expect(platform.cleaningRunStateStore).toBeInstanceOf(CleaningRunStateStore);
		expect(removeItem).not.toHaveBeenCalled();
	});

	it('should leave cleaningRunStateStore undefined and remove only cleaningRun keys when the flag is OFF', async () => {
		keys.mockResolvedValue(['cleaningRun:duid-a', 'cleaningRun:duid-b', 'otherKey']);
		const platform = createPlatform(createConfig(false));

		await platform.onStart();

		expect(platform.cleaningRunStateStore).toBeUndefined();
		expect(removeItem).toHaveBeenCalledTimes(2);
		expect(removeItem).toHaveBeenCalledWith('cleaningRun:duid-a');
		expect(removeItem).toHaveBeenCalledWith('cleaningRun:duid-b');
		expect(removeItem).not.toHaveBeenCalledWith('otherKey');
	});

	it('should swallow a keys() failure during flag-OFF cleanup and still finish onStart', async () => {
		keys.mockRejectedValue(new Error('keys failed'));
		const platform = createPlatform(createConfig(false));

		await expect(platform.onStart()).resolves.toBeUndefined();
		expect(platform.cleaningRunStateStore).toBeUndefined();
	});

	it('should swallow a non-Error keys() rejection during flag-OFF cleanup and still finish onStart', async () => {
		keys.mockRejectedValue('raw keys failure');
		const platform = createPlatform(createConfig(false));

		await expect(platform.onStart()).resolves.toBeUndefined();
		expect(platform.cleaningRunStateStore).toBeUndefined();
	});

	it('should leave cleaningRunStateStore undefined when clearStorageOnStartup returns early', async () => {
		const platform = createPlatformFromFactory(createLegacyClearStorageConfig());

		await platform.onStart();

		expect(platform.cleaningRunStateStore).toBeUndefined();
		expect(keys).not.toHaveBeenCalled();
	});
});
