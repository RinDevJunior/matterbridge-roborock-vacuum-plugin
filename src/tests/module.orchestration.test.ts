import type { PlatformMatterbridge } from 'matterbridge';
import type { LocalStorage } from 'node-persist';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { RoborockPluginPlatformConfig } from '../model/RoborockPluginPlatformConfig.js';
import { RoborockMatterbridgePlatform } from '../module.js';
import type { BurstPollingManager } from '../platform/burstPollingManager.js';
import type { PlatformRunner } from '../platformRunner.js';
import type { RoborockService } from '../services/roborockService.js';
import {
	asPartial,
	asType,
	createMockLocalStorage,
	createMockLogger,
	createMockMatterbridge,
} from './helpers/testUtils.js';

function createMockConfig(overrides: Partial<RoborockPluginPlatformConfig> = {}): RoborockPluginPlatformConfig {
	return {
		name: 'TestPlatform',
		authentication: {
			username: 'test',
			region: 'US',
			forceAuthentication: false,
			password: 'test',
			authenticationMethod: 'Password',
		},
		pluginConfiguration: {
			whiteList: [],
			sanitizeSensitiveLogs: false,
			enableMultipleMap: false,
			unregisterOnShutdown: false,
			refreshInterval: 60,
			debug: false,
			enableServerMode: false,
		},
		advancedFeature: {
			enableAdvancedFeature: false,
			settings: {
				clearStorageOnStartup: false,
				enableLiveMapUpdates: false,
				showRoutinesAsRoom: false,
				includeDockStationStatus: false,
				includeVacuumErrorStatus: false,
				forceRunAtDefault: false,
				useVacationModeToSendVacuumToDock: false,
				enableCleanModeMapping: false,
				cleanModeSettings: {
					vacuuming: { fanMode: 'Silent', mopRouteMode: 'Standard' },
					mopping: { waterFlowMode: 'Low', mopRouteMode: 'Standard', distanceOff: 0 },
					vacmop: { fanMode: 'Silent', waterFlowMode: 'Low', mopRouteMode: 'Standard', distanceOff: 0 },
				},
				overrideMatterConfiguration: false,
				matterOverrideSettings: {
					matterVendorName: 'xxx',
					matterVendorId: 123,
					matterProductName: 'yy',
					matterProductId: 456,
				},
				enableEmailNotification: false,
				emailNotificationSettings: {},
			},
		},
		...overrides,
	} satisfies Partial<RoborockPluginPlatformConfig> as RoborockPluginPlatformConfig;
}

describe('RoborockMatterbridgePlatform - orchestration', () => {
	let mockLogger: ReturnType<typeof createMockLogger>;
	let mockMatterbridge: PlatformMatterbridge;
	let mockPersist: LocalStorage;
	let platform: RoborockMatterbridgePlatform;

	beforeEach(() => {
		vi.useFakeTimers();
		mockLogger = createMockLogger();
		mockMatterbridge = createMockMatterbridge();
		mockPersist = createMockLocalStorage({
			init: vi.fn().mockResolvedValue(undefined),
			clear: vi.fn().mockResolvedValue(undefined),
		});

		platform = new RoborockMatterbridgePlatform(mockMatterbridge, mockLogger, createMockConfig());
		// Replace the FilterLogger-wrapped log with the mock logger so spy assertions work
		(platform as any).log = mockLogger;
		(platform as { ready?: Promise<void> }).ready = Promise.resolve();
		platform.persist = mockPersist;
		vi.spyOn(platform.configManager, 'validateConfig');
		Object.defineProperty(platform, 'clearSelect', { value: vi.fn().mockResolvedValue(undefined), configurable: true });
		Object.defineProperty(platform, 'unregisterAllDevices', {
			value: vi.fn().mockResolvedValue(undefined),
			configurable: true,
		});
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
			const config = asType<RoborockPluginPlatformConfig>(platform.config);
			config.advancedFeature.enableAdvancedFeature = true;
			config.advancedFeature.settings.clearStorageOnStartup = true;
			const discoverSpy = vi.spyOn(platform.discovery, 'discoverDevices');
			// Act
			await platform.onStart('test');
			// Assert
			expect(mockPersist.init).toHaveBeenCalled();
			expect(platform.configManager.validateConfig).not.toHaveBeenCalled();
			expect(discoverSpy).not.toHaveBeenCalled();
			expect(platform['pendingLegacyClearStorage']).toBe(true);
		});

		it('should clear persistence and continue startup when legacy forceAuthentication is true', async () => {
			// Arrange
			const config = asType<RoborockPluginPlatformConfig>(platform.config);
			config.authentication.forceAuthentication = true;
			const discoverSpy = vi.spyOn(platform.discovery, 'discoverDevices').mockImplementation(async () => {
				platform.discovery.roborockService = asPartial<RoborockService>({});
				return true;
			});
			vi.spyOn(platform.configurator, 'onConfigureDevice').mockResolvedValue(undefined);
			// Act
			await platform.onStart('test');
			// Assert
			expect(mockPersist.clear).toHaveBeenCalled();
			expect(discoverSpy).toHaveBeenCalled();
		});

		it('should save the config with legacy keys removed exactly once when a legacy key was present', async () => {
			// Arrange
			const config = asType<RoborockPluginPlatformConfig>(platform.config);
			config.authentication.forceAuthentication = false;
			const saveSpy = vi.spyOn(platform, 'saveConfig').mockImplementation(() => {});
			vi.spyOn(platform.discovery, 'discoverDevices').mockImplementation(async () => {
				platform.discovery.roborockService = asPartial<RoborockService>({});
				return true;
			});
			vi.spyOn(platform.configurator, 'onConfigureDevice').mockResolvedValue(undefined);
			// Act
			await platform.onStart('test');
			// Assert
			expect(saveSpy).toHaveBeenCalledTimes(1);
			const savedConfig = asType<RoborockPluginPlatformConfig>(saveSpy.mock.calls[0]?.[0]);
			expect(Object.hasOwn(savedConfig.authentication, 'forceAuthentication')).toBe(false);
			expect(Object.hasOwn(savedConfig.advancedFeature.settings, 'clearStorageOnStartup')).toBe(false);
		});

		it('should not save the config when no legacy keys are present', async () => {
			// Arrange
			const config = asType<RoborockPluginPlatformConfig>(platform.config);
			delete config.authentication.forceAuthentication;
			delete config.advancedFeature.settings.clearStorageOnStartup;
			const saveSpy = vi.spyOn(platform, 'saveConfig').mockImplementation(() => {});
			vi.spyOn(platform.discovery, 'discoverDevices').mockImplementation(async () => {
				platform.discovery.roborockService = asPartial<RoborockService>({});
				return true;
			});
			vi.spyOn(platform.configurator, 'onConfigureDevice').mockResolvedValue(undefined);
			// Act
			await platform.onStart('test');
			// Assert
			expect(saveSpy).not.toHaveBeenCalled();
		});

		it('should warn and continue startup when saving the migrated config throws', async () => {
			// Arrange
			const config = asType<RoborockPluginPlatformConfig>(platform.config);
			config.authentication.forceAuthentication = false;
			vi.spyOn(platform, 'saveConfig').mockImplementation(() => {
				throw new Error('read-only file system');
			});
			vi.spyOn(platform.discovery, 'discoverDevices').mockImplementation(async () => {
				platform.discovery.roborockService = asPartial<RoborockService>({});
				return true;
			});
			vi.spyOn(platform.configurator, 'onConfigureDevice').mockResolvedValue(undefined);
			// Act
			await platform.onStart('test');
			// Assert
			expect(mockLogger.warn).toHaveBeenCalledWith(
				expect.stringContaining('Could not save the migrated config: read-only file system'),
			);
			expect(platform.state.isStartupCompleted).toBe(true);
		});

		it('should not clear persistence and should remove keys when both legacy switches are false', async () => {
			// Arrange
			const config = asType<RoborockPluginPlatformConfig>(platform.config);
			config.authentication.forceAuthentication = false;
			config.advancedFeature.settings.clearStorageOnStartup = false;
			vi.spyOn(platform, 'saveConfig').mockImplementation(() => {});
			vi.spyOn(platform.discovery, 'discoverDevices').mockImplementation(async () => {
				platform.discovery.roborockService = asPartial<RoborockService>({});
				return true;
			});
			vi.spyOn(platform.configurator, 'onConfigureDevice').mockResolvedValue(undefined);
			// Act
			await platform.onStart('test');
			// Assert
			expect(mockPersist.clear).not.toHaveBeenCalled();
			expect(platform.state.isStartupCompleted).toBe(true);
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
			const handleSpy = vi.spyOn(platform['maintenanceActionHandler'], 'handle').mockResolvedValue(true);
			// Act
			await platform.onConfigure();
			await platform.onConfigure();
			// Assert
			expect(handleSpy).toHaveBeenCalledTimes(1);
			expect(handleSpy).toHaveBeenCalledWith('clearStorage');
			expect(platform['pendingLegacyClearStorage']).toBe(false);
		});

		it('should not run CLEAR STORAGE when no legacy clear is pending', async () => {
			// Arrange
			const handleSpy = vi.spyOn(platform['maintenanceActionHandler'], 'handle').mockResolvedValue(true);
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
					pluginConfiguration: {
						whiteList: [],
						sanitizeSensitiveLogs: false,
						enableMultipleMap: false,
						unregisterOnShutdown: true,
						refreshInterval: 60,
						debug: false,
						enableServerMode: false,
					},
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
		it('should send test email notification when enabled and roborockService is available', async () => {
			platform.state.setStartupCompleted(true);
			platform.platformRunner = asPartial<PlatformRunner>({
				requestHomeData: vi.fn().mockResolvedValue(undefined),
				startWatchdog: vi.fn(),
				stopWatchdog: vi.fn(),
			});

			const mockSendTestEmail = vi.fn().mockResolvedValue(undefined);
			platform.discovery.roborockService = asPartial<RoborockService>({
				sendTestEmailNotification: mockSendTestEmail,
			});

			Object.defineProperty(platform.configManager, 'isEmailNotificationEnabled', {
				get: () => true,
				configurable: true,
			});

			await platform.onConfigure();

			expect(mockSendTestEmail).toHaveBeenCalledOnce();
		});

		it('should not send test email when email notification is disabled', async () => {
			platform.state.setStartupCompleted(true);
			platform.platformRunner = asPartial<PlatformRunner>({
				requestHomeData: vi.fn().mockResolvedValue(undefined),
				startWatchdog: vi.fn(),
				stopWatchdog: vi.fn(),
			});

			const mockSendTestEmail = vi.fn().mockResolvedValue(undefined);
			platform.discovery.roborockService = asPartial<RoborockService>({
				sendTestEmailNotification: mockSendTestEmail,
			});

			Object.defineProperty(platform.configManager, 'isEmailNotificationEnabled', {
				get: () => false,
				configurable: true,
			});

			await platform.onConfigure();

			expect(mockSendTestEmail).not.toHaveBeenCalled();
		});

		it('should not send test email when roborockService is undefined', async () => {
			platform.state.setStartupCompleted(true);
			platform.platformRunner = asPartial<PlatformRunner>({
				requestHomeData: vi.fn().mockResolvedValue(undefined),
				startWatchdog: vi.fn(),
				stopWatchdog: vi.fn(),
			});
			platform.discovery.roborockService = undefined;

			Object.defineProperty(platform.configManager, 'isEmailNotificationEnabled', {
				get: () => true,
				configurable: true,
			});

			await platform.onConfigure();

			expect(platform.log.notice).toHaveBeenCalledWith('onConfigure called');
		});
	});
});
