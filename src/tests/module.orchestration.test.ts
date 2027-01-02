import type { PlatformMatterbridge } from 'matterbridge';
import type { LocalStorage } from 'node-persist';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
	createDefaultSettingsSections,
	type RoborockPluginPlatformConfig,
} from '../model/RoborockPluginPlatformConfig.js';
import initializePlugin, { RoborockMatterbridgePlatform } from '../module.js';
import type { BurstPollingManager } from '../platform/burstPollingManager.js';
import { mirrorOldSettings } from '../platform/configMigration.js';
import type { PlatformRunner } from '../platformRunner.js';
import type { RoborockService } from '../services/roborockService.js';
import {
	asPartial,
	asType,
	createMockLocalStorage,
	createMockLogger,
	createMockMatterbridge,
	setReadOnlyProperty,
} from './helpers/testUtils.js';

/** Current layout plus the legacy keys (`advancedFeature`, `forceAuthentication`) that migration reads. */
type LegacyConfig = RoborockPluginPlatformConfig & {
	authentication: RoborockPluginPlatformConfig['authentication'] & { forceAuthentication?: boolean };
	advancedFeature: {
		enableAdvancedFeature: boolean;
		settings: Record<string, unknown> & { clearStorageOnStartup?: boolean };
	};
};

function createMockConfig(overrides: Partial<RoborockPluginPlatformConfig> = {}): LegacyConfig {
	return asType<LegacyConfig>({
		name: 'TestPlatform',
		authentication: {
			username: 'test',
			region: 'US',
			forceAuthentication: false,
			password: 'test',
			authenticationMethod: 'Password',
		},
		...createDefaultSettingsSections(),
		troubleshooting: { debug: false, sanitizeSensitiveLogs: false, unregisterOnShutdown: false },
		advancedFeature: { enableAdvancedFeature: false, settings: { clearStorageOnStartup: false } },
		...overrides,
	});
}

describe('RoborockMatterbridgePlatform - orchestration', () => {
	let mockLogger: ReturnType<typeof createMockLogger>;
	let mockMatterbridge: PlatformMatterbridge;
	let mockPersist: LocalStorage;
	let platform: RoborockMatterbridgePlatform;

	/** Applies the same stubs as beforeEach to a platform built through the module factory. */
	function prepareStartupStubs(target: RoborockMatterbridgePlatform): void {
		// Replace the FilterLogger-wrapped log with the mock logger so spy assertions work
		setReadOnlyProperty(target, 'log', mockLogger);
		(target as { ready?: Promise<void> }).ready = Promise.resolve();
		target.persist = mockPersist;
		// Without a running Matterbridge the real getSchema waits on fake timers.
		Object.defineProperty(target, 'getSchema', { value: vi.fn().mockResolvedValue(undefined), configurable: true });
		vi.spyOn(target.configManager, 'validateConfig');
		Object.defineProperty(target, 'clearSelect', { value: vi.fn().mockResolvedValue(undefined), configurable: true });
		Object.defineProperty(target, 'unregisterAllDevices', {
			value: vi.fn().mockResolvedValue(undefined),
			configurable: true,
		});
	}

	/** Builds the platform through initializePlugin so the config migration runs before onStart. */
	function createPlatformFromFactory(config: RoborockPluginPlatformConfig): RoborockMatterbridgePlatform {
		const created = initializePlugin(mockMatterbridge, mockLogger, config);
		prepareStartupStubs(created);
		vi.spyOn(created, 'saveConfig').mockImplementation(() => {});
		return created;
	}

	beforeEach(() => {
		vi.useFakeTimers();
		mockLogger = createMockLogger();
		mockMatterbridge = createMockMatterbridge();
		mockPersist = createMockLocalStorage({
			init: vi.fn().mockResolvedValue(undefined),
			clear: vi.fn().mockResolvedValue(undefined),
		});

		platform = new RoborockMatterbridgePlatform(mockMatterbridge, mockLogger, createMockConfig());
		prepareStartupStubs(platform);
	});

	afterEach(() => {
		vi.clearAllMocks();
		vi.clearAllTimers();
		vi.useRealTimers();
	});

	describe('onStart', () => {
		it('should complete startup successfully', async () => {
			vi.spyOn(platform.discovery, 'discoverDevices').mockImplementation(async () => {
				platform.discovery.roborockService = asPartial<RoborockService>({});
				return true;
			});
			const onConfigureSpy = vi.spyOn(platform.configurator, 'onConfigureDevice').mockResolvedValue(undefined);

			await platform.onStart('test reason');

			expect(platform.log.notice).toHaveBeenCalledWith('onStart called with reason:', 'test reason');
			expect(platform.configManager.validateConfig).toHaveBeenCalled();
			expect(onConfigureSpy).toHaveBeenCalled();
			expect(platform.log.notice).toHaveBeenCalledWith('onStart finished');
			expect(platform.state.isStartupCompleted).toBe(true);
		});

		it('should handle missing reason parameter', async () => {
			vi.spyOn(platform.discovery, 'discoverDevices').mockImplementation(async () => {
				platform.discovery.roborockService = asPartial<RoborockService>({});
				return true;
			});
			vi.spyOn(platform.configurator, 'onConfigureDevice').mockResolvedValue(undefined);

			await platform.onStart();

			expect(platform.log.notice).toHaveBeenCalledWith('onStart called with reason:', 'none');
		});

		it('should fail when config validation fails', async () => {
			platform.configManager.validateConfig = vi.fn().mockReturnValue(false);

			await platform.onStart('test');

			expect(platform.log.error).toHaveBeenCalledWith('"username" (email address) is required in the config');
			expect(platform.state.isStartupCompleted).toBe(false);
		});

		it('should fail when device discovery fails', async () => {
			vi.spyOn(platform.discovery, 'discoverDevices').mockResolvedValue(false);

			await platform.onStart('test');

			expect(platform.log.error).toHaveBeenCalledWith('Device discovery failed to start.');
			expect(platform.state.isStartupCompleted).toBe(false);
		});

		it('should publish the login schema before discovering devices', async () => {
			const publishSpy = vi.spyOn(platform['loginSchema'], 'publish').mockResolvedValue(undefined);
			const discoverSpy = vi.spyOn(platform.discovery, 'discoverDevices').mockResolvedValue(false);

			await platform.onStart('test');

			expect(publishSpy).toHaveBeenCalledTimes(1);
			expect(publishSpy.mock.invocationCallOrder[0]).toBeLessThan(discoverSpy.mock.invocationCallOrder[0]);
		});

		it('should wait for platform to be ready', async () => {
			let readyResolver: () => void = () => {};
			const readyPromise = new Promise<void>((resolve) => {
				readyResolver = resolve;
			});
			(platform as { ready?: Promise<void> }).ready = readyPromise;

			vi.spyOn(platform.discovery, 'discoverDevices').mockImplementation(async () => {
				platform.discovery.roborockService = asPartial<RoborockService>({});
				return true;
			});
			vi.spyOn(platform.configurator, 'onConfigureDevice').mockResolvedValue(undefined);

			const clearSelectSpy = (platform as any).clearSelect;
			const startPromise = platform.onStart('test');

			expect(clearSelectSpy).not.toHaveBeenCalled();

			readyResolver();
			await startPromise;

			expect(clearSelectSpy).toHaveBeenCalled();
		});

		it('should initialize persistence storage', async () => {
			vi.spyOn(platform.discovery, 'discoverDevices').mockImplementation(async () => {
				platform.discovery.roborockService = asPartial<RoborockService>({});
				return true;
			});
			vi.spyOn(platform.configurator, 'onConfigureDevice').mockResolvedValue(undefined);

			await platform.onStart('test');

			expect(mockPersist.init).toHaveBeenCalled();
		});

		it('should return early before validateConfig when legacy clearStorageOnStartup is enabled with advanced features on', async () => {
			// Arrange
			const config = createMockConfig();
			config.advancedFeature.enableAdvancedFeature = true;
			config.advancedFeature.settings.clearStorageOnStartup = true;
			const factoryPlatform = createPlatformFromFactory(config);
			const discoverSpy = vi.spyOn(factoryPlatform.discovery, 'discoverDevices');
			// Act
			await factoryPlatform.onStart('test');
			// Assert
			expect(mockPersist.init).toHaveBeenCalled();
			expect(factoryPlatform.configManager.validateConfig).not.toHaveBeenCalled();
			expect(discoverSpy).not.toHaveBeenCalled();
			expect(factoryPlatform['pendingLegacyClearStorage']).toBe(true);
		});

		it('should clear persistence and continue startup when legacy forceAuthentication is true', async () => {
			// Arrange
			const config = createMockConfig();
			config.authentication.forceAuthentication = true;
			const factoryPlatform = createPlatformFromFactory(config);
			const discoverSpy = vi.spyOn(factoryPlatform.discovery, 'discoverDevices').mockImplementation(async () => {
				factoryPlatform.discovery.roborockService = asPartial<RoborockService>({});
				return true;
			});
			vi.spyOn(factoryPlatform.configurator, 'onConfigureDevice').mockResolvedValue(undefined);
			// Act
			await factoryPlatform.onStart('test');
			// Assert
			expect(mockPersist.clear).toHaveBeenCalled();
			expect(discoverSpy).toHaveBeenCalled();
		});

		it('should save the config with legacy keys removed exactly once when a legacy key was present', async () => {
			// Arrange
			const config = createMockConfig();
			config.authentication.forceAuthentication = false;
			const factoryPlatform = createPlatformFromFactory(config);
			const saveSpy = vi.spyOn(factoryPlatform, 'saveConfig').mockImplementation(() => {});
			vi.spyOn(factoryPlatform.discovery, 'discoverDevices').mockImplementation(async () => {
				factoryPlatform.discovery.roborockService = asPartial<RoborockService>({});
				return true;
			});
			vi.spyOn(factoryPlatform.configurator, 'onConfigureDevice').mockResolvedValue(undefined);
			// Act
			await factoryPlatform.onStart('test');
			// Assert
			expect(saveSpy).toHaveBeenCalledTimes(1);
			const savedConfig = asType<RoborockPluginPlatformConfig>(saveSpy.mock.calls[0]?.[0]);
			expect(Object.hasOwn(savedConfig.authentication, 'forceAuthentication')).toBe(false);
			expect(Object.hasOwn(savedConfig.advancedFeature?.settings ?? {}, 'clearStorageOnStartup')).toBe(false);
		});

		it('should not save the config when no legacy keys are present', async () => {
			// Arrange
			const config = createMockConfig();
			delete config.authentication.forceAuthentication;
			delete config.advancedFeature.settings.clearStorageOnStartup;
			mirrorOldSettings(config);
			const factoryPlatform = createPlatformFromFactory(config);
			const saveSpy = vi.spyOn(factoryPlatform, 'saveConfig').mockImplementation(() => {});
			vi.spyOn(factoryPlatform.discovery, 'discoverDevices').mockImplementation(async () => {
				factoryPlatform.discovery.roborockService = asPartial<RoborockService>({});
				return true;
			});
			vi.spyOn(factoryPlatform.configurator, 'onConfigureDevice').mockResolvedValue(undefined);
			// Act
			await factoryPlatform.onStart('test');
			// Assert
			expect(saveSpy).not.toHaveBeenCalled();
			expect(factoryPlatform.config.configVersion).toBe(2);
		});

		it('should save the old sections before returning early for legacy clearStorageOnStartup when no marker is present', async () => {
			// Arrange
			const config = createMockConfig();
			config.advancedFeature.enableAdvancedFeature = true;
			config.advancedFeature.settings.clearStorageOnStartup = true;
			const factoryPlatform = createPlatformFromFactory(config);
			const saveSpy = vi.spyOn(factoryPlatform, 'saveConfig').mockImplementation(() => {});
			// Act
			await factoryPlatform.onStart('test');
			// Assert
			expect(saveSpy).toHaveBeenCalledTimes(1);
			const savedConfig = asType<RoborockPluginPlatformConfig>(saveSpy.mock.calls[0]?.[0]);
			expect(savedConfig.pluginConfiguration).toBeDefined();
			expect(savedConfig.oldSettingsCopied).toBe(true);
			expect(factoryPlatform['pendingLegacyClearStorage']).toBe(true);
		});

		it('should warn and continue startup when saving the migrated config throws', async () => {
			// Arrange
			const config = createMockConfig();
			config.authentication.forceAuthentication = false;
			const factoryPlatform = createPlatformFromFactory(config);
			vi.spyOn(factoryPlatform, 'saveConfig').mockImplementation(() => {
				throw new Error('read-only file system');
			});
			vi.spyOn(factoryPlatform.discovery, 'discoverDevices').mockImplementation(async () => {
				factoryPlatform.discovery.roborockService = asPartial<RoborockService>({});
				return true;
			});
			vi.spyOn(factoryPlatform.configurator, 'onConfigureDevice').mockResolvedValue(undefined);
			// Act
			await factoryPlatform.onStart('test');
			// Assert
			expect(mockLogger.warn).toHaveBeenCalledWith(
				expect.stringContaining('Could not save the migrated config: read-only file system'),
			);
			expect(factoryPlatform.state.isStartupCompleted).toBe(true);
		});

		it('should not clear persistence and should remove keys when both legacy switches are false', async () => {
			// Arrange
			const config = createMockConfig();
			config.authentication.forceAuthentication = false;
			config.advancedFeature.settings.clearStorageOnStartup = false;
			const factoryPlatform = createPlatformFromFactory(config);
			vi.spyOn(factoryPlatform.discovery, 'discoverDevices').mockImplementation(async () => {
				factoryPlatform.discovery.roborockService = asPartial<RoborockService>({});
				return true;
			});
			vi.spyOn(factoryPlatform.configurator, 'onConfigureDevice').mockResolvedValue(undefined);
			// Act
			await factoryPlatform.onStart('test');
			// Assert
			expect(mockPersist.clear).not.toHaveBeenCalled();
			expect(factoryPlatform.state.isStartupCompleted).toBe(true);
			expect(Object.hasOwn(config.authentication, 'forceAuthentication')).toBe(false);
		});

		it('should log the SMTP pairing warning when smtpPairingWarning returns a string', async () => {
			// Arrange
			Object.defineProperty(platform.configManager, 'smtpPairingWarning', {
				get: () => 'SMTP warning text',
				configurable: true,
			});
			vi.spyOn(platform.discovery, 'discoverDevices').mockImplementation(async () => {
				platform.discovery.roborockService = asPartial<RoborockService>({});
				return true;
			});
			vi.spyOn(platform.configurator, 'onConfigureDevice').mockResolvedValue(undefined);
			// Act
			await platform.onStart('test');
			// Assert
			expect(mockLogger.warn).toHaveBeenCalledWith('SMTP warning text');
		});

		it('should not log an SMTP pairing warning when smtpPairingWarning returns undefined', async () => {
			// Arrange
			Object.defineProperty(platform.configManager, 'smtpPairingWarning', {
				get: () => undefined,
				configurable: true,
			});
			vi.spyOn(platform.discovery, 'discoverDevices').mockImplementation(async () => {
				platform.discovery.roborockService = asPartial<RoborockService>({});
				return true;
			});
			vi.spyOn(platform.configurator, 'onConfigureDevice').mockResolvedValue(undefined);
			// Act
			await platform.onStart('test');
			// Assert
			expect(mockLogger.warn).not.toHaveBeenCalledWith(expect.stringContaining('SMTP'));
		});

		it('should fail when roborockService is undefined after discovery', async () => {
			vi.spyOn(platform.discovery, 'discoverDevices').mockImplementation(async () => {
				platform.discovery.roborockService = undefined;
				return true;
			});

			await platform.onStart('test');

			expect(platform.log.error).toHaveBeenCalledWith('Initializing: RoborockService is undefined');
			expect(platform.state.isStartupCompleted).toBe(false);
		});
	});

	describe('onConfigure', () => {
		it('should publish the login schema again after the legacy storage clear', async () => {
			platform['pendingLegacyClearStorage'] = true;
			platform.state.setStartupCompleted(false);
			const clearSpy = vi
				.spyOn(platform['maintenanceActionHandler'], 'clearStorageWithoutConfirmation')
				.mockResolvedValue(undefined);
			const publishSpy = vi.spyOn(platform['loginSchema'], 'publish').mockResolvedValue(undefined);

			await platform.onConfigure();

			expect(publishSpy).toHaveBeenCalledTimes(1);
			expect(clearSpy.mock.invocationCallOrder[0]).toBeLessThan(publishSpy.mock.invocationCallOrder[0]);
		});

		it('should set up polling interval when startup is completed', async () => {
			platform.state.setStartupCompleted(true);
			platform.platformRunner = asPartial<PlatformRunner>({
				requestHomeData: vi.fn().mockResolvedValue(undefined),
				startWatchdog: vi.fn(),
				stopWatchdog: vi.fn(),
			});

			await platform.onConfigure();

			expect(platform.log.notice).toHaveBeenCalledWith('onConfigure called');

			vi.advanceTimersByTime(61000);

			expect(platform.platformRunner.requestHomeData).toHaveBeenCalled();
		});

		it('should not set up interval when startup is not completed', async () => {
			platform.state.setStartupCompleted(false);
			platform.platformRunner = asPartial<PlatformRunner>({
				requestHomeData: vi.fn().mockResolvedValue(undefined),
				startWatchdog: vi.fn(),
				stopWatchdog: vi.fn(),
			});

			await platform.onConfigure();

			expect(platform.log.notice).toHaveBeenCalledWith('onConfigure called');

			vi.advanceTimersByTime(61000);

			expect(platform.platformRunner.requestHomeData).not.toHaveBeenCalled();
		});

		it('should handle requestHomeData errors gracefully', async () => {
			platform.state.setStartupCompleted(true);
			platform.platformRunner = asPartial<PlatformRunner>({
				requestHomeData: vi.fn().mockRejectedValue(new Error('Network error')),
				startWatchdog: vi.fn(),
				stopWatchdog: vi.fn(),
			});

			await platform.onConfigure();

			await vi.advanceTimersByTimeAsync(61000);

			expect(platform.log.error).toHaveBeenCalledWith('requestHomeData (interval) failed: Network error');
		});

		it('should handle non-Error exceptions in requestHomeData', async () => {
			platform.state.setStartupCompleted(true);
			platform.platformRunner = asPartial<PlatformRunner>({
				requestHomeData: vi.fn().mockRejectedValue('string error'),
				startWatchdog: vi.fn(),
				stopWatchdog: vi.fn(),
			});

			await platform.onConfigure();

			await vi.advanceTimersByTimeAsync(61000);

			expect(platform.log.error).toHaveBeenCalledWith('requestHomeData (interval) failed: string error');
		});

		it('should run CLEAR STORAGE once via the MaintenanceActionHandler when a legacy clear was pending', async () => {
			// Arrange
			platform['pendingLegacyClearStorage'] = true;
			const handleSpy = vi
				.spyOn(platform['maintenanceActionHandler'], 'clearStorageWithoutConfirmation')
				.mockResolvedValue();
			// Act
			await platform.onConfigure();
			await platform.onConfigure();
			// Assert
			expect(handleSpy).toHaveBeenCalledTimes(1);
			expect(platform['pendingLegacyClearStorage']).toBe(false);
		});

		it('should not run CLEAR STORAGE when no legacy clear is pending', async () => {
			// Arrange
			const handleSpy = vi
				.spyOn(platform['maintenanceActionHandler'], 'clearStorageWithoutConfirmation')
				.mockResolvedValue();
			// Act
			await platform.onConfigure();
			// Assert
			expect(handleSpy).not.toHaveBeenCalled();
		});
	});

	describe('onShutdown', () => {
		it('should clean up interval and reset state', async () => {
			platform.state.setStartupCompleted(true);

			await platform.onShutdown('test reason');

			expect(platform.log.notice).toHaveBeenCalledWith('onShutdown called with reason:', 'test reason');
			expect(platform.state.isStartupCompleted).toBe(false);
		});

		it('should handle missing reason parameter', async () => {
			await platform.onShutdown();

			expect(platform.log.notice).toHaveBeenCalledWith('onShutdown called with reason:', 'none');
		});

		it('should clear polling interval if it exists', async () => {
			platform.state.setStartupCompleted(true);
			platform.platformRunner = asPartial<PlatformRunner>({
				requestHomeData: vi.fn().mockResolvedValue(undefined),
				startWatchdog: vi.fn(),
				stopWatchdog: vi.fn(),
				burstPolling: asPartial<BurstPollingManager>({ stopAllBurstPolling: vi.fn() }),
			});

			await platform.onConfigure();
			await platform.onShutdown('test');

			vi.advanceTimersByTime(61000);

			expect(platform.platformRunner.requestHomeData).not.toHaveBeenCalled();
		});

		it('should stop roborock service when available', async () => {
			const mockService = asPartial<RoborockService>({
				stopService: vi.fn(),
			});
			platform.roborockService = mockService;

			await platform.onShutdown('test');

			expect(mockService.stopService).toHaveBeenCalled();
			expect(platform.roborockService).toBeUndefined();
		});

		it('should handle undefined roborock service', async () => {
			platform.roborockService = undefined;

			await platform.onShutdown('test');

			expect(platform.roborockService).toBeUndefined();
		});

		it('should unregister devices when configured', async () => {
			const p = new RoborockMatterbridgePlatform(
				mockMatterbridge,
				mockLogger,
				createMockConfig({
					troubleshooting: { debug: false, sanitizeSensitiveLogs: false, unregisterOnShutdown: true },
				}),
			);
			(p as { ready?: Promise<void> }).ready = Promise.resolve();
			Object.defineProperty(p, 'unregisterAllDevices', {
				value: vi.fn().mockResolvedValue(undefined),
				configurable: true,
			});

			await p.onShutdown('test');

			expect((p as any).unregisterAllDevices).toHaveBeenCalledWith(500);
		});

		it('should not unregister devices when not configured', async () => {
			await platform.onShutdown('test');

			expect((platform as any).unregisterAllDevices).not.toHaveBeenCalled();
		});

		it('should handle shutdown when no interval was set', async () => {
			await platform.onShutdown('test');

			expect(platform.state.isStartupCompleted).toBe(false);
		});

		it('should call stopAllBurstPolling on shutdown when platformRunner is set', async () => {
			platform.platformRunner = asPartial<PlatformRunner>({
				requestHomeData: vi.fn().mockResolvedValue(undefined),
				startWatchdog: vi.fn(),
				stopWatchdog: vi.fn(),
				burstPolling: asPartial<BurstPollingManager>({ stopAllBurstPolling: vi.fn() }),
			});

			await platform.onShutdown('test');

			expect(platform.platformRunner.burstPolling.stopAllBurstPolling).toHaveBeenCalled();
		});
	});

	describe('onConfigure - email notification', () => {
		it('should complete onConfigure without sending a start email when email notification is enabled', async () => {
			// Arrange
			platform.state.setStartupCompleted(true);
			platform.platformRunner = asPartial<PlatformRunner>({
				requestHomeData: vi.fn().mockResolvedValue(undefined),
				startWatchdog: vi.fn(),
				stopWatchdog: vi.fn(),
			});
			platform.discovery.roborockService = asPartial<RoborockService>({});
			Object.defineProperty(platform.configManager, 'isEmailNotificationEnabled', {
				get: () => true,
				configurable: true,
			});
			const snackbarSpy = vi.fn();
			platform['snackbarMessage'] = snackbarSpy;
			// Act
			await platform.onConfigure();
			// Assert
			expect(snackbarSpy).toHaveBeenCalledWith('Roborock Vacuum Plugin is ready', 5, 'success');
			expect(platform.discovery.roborockService).not.toHaveProperty('sendTestEmailNotification');
		});
	});
});
