import type { PlatformMatterbridge } from 'matterbridge';
import { MatterbridgeDynamicPlatform } from 'matterbridge';
import type { LocalStorage } from 'node-persist';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
	createDefaultSettingsSections,
	type RoborockPluginPlatformConfig,
} from '../model/RoborockPluginPlatformConfig.js';
import initializePlugin, { RoborockMatterbridgePlatform } from '../module.js';
import { mirrorOldSettings } from '../platform/configMigration.js';
import { PlatformConfigManager } from '../platform/platformConfigManager.js';
import type { RoborockService } from '../services/roborockService.js';
import {
	asPartial,
	asType,
	createMockLocalStorage,
	createMockLogger,
	createMockMatterbridge,
	setReadOnlyProperty,
} from './helpers/testUtils.js';

/** A settings-page config with the new sections and no old sections or marker. */
function createFreshConfig(overrides: Partial<RoborockPluginPlatformConfig> = {}): RoborockPluginPlatformConfig {
	return asType<RoborockPluginPlatformConfig>({
		name: 'TestPlatform',
		type: 'DynamicPlatform',
		authentication: { username: 'test', region: 'US', authenticationMethod: 'Password', password: 'test' },
		...createDefaultSettingsSections(),
		...overrides,
	});
}

/** The old sections and the marker are in place, then a new value is changed without a save (stale copy). */
function createStaleConfig(): RoborockPluginPlatformConfig {
	const config = createFreshConfig();
	mirrorOldSettings(config);
	config.advanced.refreshInterval = 45;
	return config;
}

describe('RoborockMatterbridgePlatform - old settings copy', () => {
	let mockLogger: ReturnType<typeof createMockLogger>;
	let mockMatterbridge: PlatformMatterbridge;
	let mockPersist: LocalStorage;

	/** Applies the startup stubs used by the orchestration tests to a platform built through the factory. */
	function prepareStartupStubs(target: RoborockMatterbridgePlatform): void {
		setReadOnlyProperty(target, 'log', mockLogger);
		(target as { ready?: Promise<void> }).ready = Promise.resolve();
		target.persist = mockPersist;
		// Without a running Matterbridge the real getSchema waits on fake timers.
		Object.defineProperty(target, 'getSchema', { value: vi.fn().mockResolvedValue(undefined), configurable: true });
		Object.defineProperty(target, 'clearSelect', { value: vi.fn().mockResolvedValue(undefined), configurable: true });
		Object.defineProperty(target, 'unregisterAllDevices', {
			value: vi.fn().mockResolvedValue(undefined),
			configurable: true,
		});
		vi.spyOn(target.discovery, 'discoverDevices').mockImplementation(async () => {
			target.discovery.roborockService = asPartial<RoborockService>({});
			return true;
		});
		vi.spyOn(target.configurator, 'onConfigureDevice').mockResolvedValue(undefined);
	}

	/** Builds the platform through the factory, so the migration runs before onStart. */
	function createStartedPlatform(config: RoborockPluginPlatformConfig): RoborockMatterbridgePlatform {
		const created = initializePlugin(mockMatterbridge, mockLogger, config);
		prepareStartupStubs(created);
		return created;
	}

	/** Builds a platform on a throwaway config, so the config under test is not filled by the constructor. */
	function createPlatform(): RoborockMatterbridgePlatform {
		const created = new RoborockMatterbridgePlatform(mockMatterbridge, mockLogger, createFreshConfig());
		setReadOnlyProperty(created, 'log', mockLogger);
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
	});

	afterEach(() => {
		vi.clearAllMocks();
		vi.clearAllTimers();
		vi.useRealTimers();
		vi.restoreAllMocks();
	});

	describe('onStart', () => {
		it('should create the old sections and save once when no marker is present', async () => {
			// Arrange
			const started = createStartedPlatform(createFreshConfig());
			const saveSpy = vi.spyOn(started, 'saveConfig').mockImplementation(() => {});
			// Act
			await started.onStart('test');
			// Assert
			expect(started.config.pluginConfiguration).toBeDefined();
			expect(started.config.oldSettingsCopied).toBe(true);
			expect(saveSpy).toHaveBeenCalledTimes(1);
		});

		it('should not change the old values and not save when the marker is present and the copy is stale', async () => {
			// Arrange
			const started = createStartedPlatform(createStaleConfig());
			const saveSpy = vi.spyOn(started, 'saveConfig').mockImplementation(() => {});
			const oldRefresh = structuredClone(started.config.pluginConfiguration);
			// Act
			await started.onStart('test');
			// Assert
			expect(started.config.pluginConfiguration).toEqual(oldRefresh);
			expect(started.config.pluginConfiguration?.['refreshInterval']).toBe(60);
			expect(started.config.advanced.refreshInterval).toBe(45);
			expect(saveSpy).not.toHaveBeenCalled();
		});

		it('should not save again on a second start after the first start copied the sections', async () => {
			// Arrange
			const started = createStartedPlatform(createFreshConfig());
			const saveSpy = vi.spyOn(started, 'saveConfig').mockImplementation(() => {});
			await started.onStart('first');
			saveSpy.mockClear();
			// Act
			await started.onStart('second');
			// Assert
			expect(saveSpy).not.toHaveBeenCalled();
		});
	});

	describe('onConfigChanged', () => {
		it('should update the old values and save once when the copy is stale', async () => {
			// Arrange
			const platform = createPlatform();
			const saveSpy = vi.spyOn(platform, 'saveConfig').mockImplementation(() => {});
			const config = createStaleConfig();
			// Act
			await platform.onConfigChanged(config);
			// Assert
			expect(config.pluginConfiguration?.['refreshInterval']).toBe(45);
			expect(saveSpy).toHaveBeenCalledTimes(1);
			expect(saveSpy).toHaveBeenCalledWith(config);
		});

		it('should not save again when it is called a second time with the same config', async () => {
			// Arrange
			const platform = createPlatform();
			const saveSpy = vi.spyOn(platform, 'saveConfig').mockImplementation(() => {});
			const config = createStaleConfig();
			await platform.onConfigChanged(config);
			// Act
			await platform.onConfigChanged(config);
			// Assert
			expect(saveSpy).toHaveBeenCalledTimes(1);
		});

		it('should leave a pre-upgrade config unchanged and not save when there is no marker and no new sections', async () => {
			// Arrange
			const platform = createPlatform();
			const saveSpy = vi.spyOn(platform, 'saveConfig').mockImplementation(() => {});
			const config = asType<RoborockPluginPlatformConfig>({
				name: 'TestPlatform',
				type: 'DynamicPlatform',
				authentication: { username: 'test', region: 'US', authenticationMethod: 'Password' },
				pluginConfiguration: { whiteList: ['DUID1'], refreshInterval: 120 },
			});
			const before = structuredClone(config);
			// Act
			await platform.onConfigChanged(config);
			// Assert
			expect(config).toEqual(before);
			expect(saveSpy).not.toHaveBeenCalled();
		});

		it('should write an emptied list and a cleared SMTP password to the old sections', async () => {
			// Arrange
			const platform = createPlatform();
			vi.spyOn(platform, 'saveConfig').mockImplementation(() => {});
			const config = createFreshConfig({
				devices: { whiteList: ['DUID1'], enableServerMode: false },
				email: { enableEmailNotification: false, smtpPassword: 'pw' },
			});
			mirrorOldSettings(config);
			config.devices.whiteList = [];
			delete config.email?.smtpPassword;
			// Act
			await platform.onConfigChanged(config);
			// Assert
			expect(config.pluginConfiguration?.['whiteList']).toEqual([]);
			const oldEmail = asType<Record<string, unknown>>(config.advancedFeature?.settings?.['emailNotificationSettings']);
			expect(Object.hasOwn(oldEmail, 'smtpPassword')).toBe(false);
		});

		it('should resolve and log a warning when saving the copy throws', async () => {
			// Arrange
			const platform = createPlatform();
			vi.spyOn(platform, 'saveConfig').mockImplementation(() => {
				throw new Error('read-only file system');
			});
			const config = createStaleConfig();
			// Act
			const outcome = platform.onConfigChanged(config);
			// Assert
			await expect(outcome).resolves.toBeUndefined();
			expect(mockLogger.warn).toHaveBeenCalledWith(
				expect.stringContaining('Could not save the settings copy for older versions: read-only file system'),
			);
		});

		it('should copy an added model name into the old deviceProductNames list', async () => {
			// Arrange
			const platform = createPlatform();
			vi.spyOn(platform, 'saveConfig').mockImplementation(() => {});
			const config = createFreshConfig({
				deviceNaming: {
					overrideMatterConfiguration: true,
					matterVendorName: 'Matterbridge',
					matterVendorId: 65521,
					matterProductName: 'Robotic Vacuum Cleaner',
					matterProductId: 32768,
					deviceProductNames: [],
				},
			});
			mirrorOldSettings(config);
			const manager = PlatformConfigManager.create(config, mockLogger);
			manager.ensureDeviceProductNameEntry('SN9', 'Robotic Vacuum Cleaner');
			// Act
			await platform.onConfigChanged(manager.rawConfig);
			// Assert
			const oldNaming = asType<Record<string, unknown>>(config.advancedFeature?.settings?.['matterOverrideSettings']);
			expect(oldNaming['deviceProductNames']).toEqual([{ serialNumber: 'SN9', productName: 'Robotic Vacuum Cleaner' }]);
		});
	});

	describe('email provider preset', () => {
		const GMAIL = { smtpHost: 'smtp.gmail.com', smtpPort: 587, smtpSecure: false };
		const ICLOUD = { smtpHost: 'smtp.mail.me.com', smtpPort: 587, smtpSecure: false };

		function createEmailConfig(provider: 'gmail' | 'icloud' | 'other', copied: boolean): RoborockPluginPlatformConfig {
			const config = createFreshConfig();
			config.email = { ...config.email, smtpProvider: provider, smtpHost: 'mail.example.com', smtpPort: 465 };
			if (copied) mirrorOldSettings(config);
			return config;
		}

		describe.each([false, true])('when oldSettingsCopied is %s', (copied) => {
			it.each([
				{ provider: 'gmail' as const, preset: GMAIL },
				{ provider: 'icloud' as const, preset: ICLOUD },
			])('should write the $provider server settings on saveConfig', ({ provider, preset }) => {
				// Arrange
				const baseSave = vi.spyOn(MatterbridgeDynamicPlatform.prototype, 'saveConfig').mockImplementation(() => {});
				const platform = createPlatform();
				const config = createEmailConfig(provider, copied);
				// Act
				platform.saveConfig(config);
				// Assert
				expect(config.email).toMatchObject(preset);
				expect(baseSave).toHaveBeenCalledWith(config);
			});

			it('should save once on onConfigChanged and not again when nothing changes', async () => {
				// Arrange
				const platform = createPlatform();
				const saveSpy = vi.spyOn(platform, 'saveConfig').mockImplementation(() => {});
				const config = createEmailConfig('gmail', copied);
				// Act
				await platform.onConfigChanged(config);
				await platform.onConfigChanged(config);
				// Assert
				expect(config.email).toMatchObject(GMAIL);
				expect(saveSpy).toHaveBeenCalledTimes(1);
			});
		});

		it.each([
			{ field: 'smtpPort', value: 25 },
			{ field: 'smtpSecure', value: true },
		])('should restore the preset when only $field differs', async ({ field, value }) => {
			// Arrange
			const platform = createPlatform();
			const saveSpy = vi.spyOn(platform, 'saveConfig').mockImplementation(() => {});
			const config = createFreshConfig();
			config.email = { ...config.email, smtpProvider: 'gmail', ...GMAIL, [field]: value };
			// Act
			await platform.onConfigChanged(config);
			// Assert
			expect(config.email).toMatchObject(GMAIL);
			expect(saveSpy).toHaveBeenCalledTimes(1);
		});

		it('should leave the typed server settings when the provider is other', async () => {
			// Arrange
			const platform = createPlatform();
			const saveSpy = vi.spyOn(platform, 'saveConfig').mockImplementation(() => {});
			const config = createEmailConfig('other', false);
			// Act
			await platform.onConfigChanged(config);
			// Assert
			expect(config.email).toMatchObject({ smtpHost: 'mail.example.com', smtpPort: 465 });
			expect(saveSpy).not.toHaveBeenCalled();
		});

		it('should not add an email section or save when there is none', async () => {
			// Arrange
			const platform = createPlatform();
			const saveSpy = vi.spyOn(platform, 'saveConfig').mockImplementation(() => {});
			const config = createFreshConfig();
			Reflect.deleteProperty(config, 'email');
			// Act
			await platform.onConfigChanged(config);
			// Assert
			expect(Object.hasOwn(config, 'email')).toBe(false);
			expect(saveSpy).not.toHaveBeenCalled();
		});
	});

	describe('saveConfig override', () => {
		it('should pass the config with updated old values to the base save when the marker is present', () => {
			// Arrange
			const baseSave = vi.spyOn(MatterbridgeDynamicPlatform.prototype, 'saveConfig').mockImplementation(() => {});
			const platform = createPlatform();
			const config = createStaleConfig();
			// Act
			platform.saveConfig(config);
			// Assert
			expect(baseSave).toHaveBeenCalledTimes(1);
			const passed = asType<RoborockPluginPlatformConfig>(vi.mocked(baseSave).mock.calls[0]?.[0]);
			expect(passed.pluginConfiguration?.['refreshInterval']).toBe(45);
		});

		it('should pass the config unchanged to the base save when there is no marker', () => {
			// Arrange
			const baseSave = vi.spyOn(MatterbridgeDynamicPlatform.prototype, 'saveConfig').mockImplementation(() => {});
			const platform = createPlatform();
			const config = createFreshConfig();
			const before = structuredClone(config);
			// Act
			platform.saveConfig(config);
			// Assert
			expect(vi.mocked(baseSave).mock.calls[0]?.[0]).toEqual(before);
		});

		it('should call the base save once per save when Matterbridge calls onConfigChanged with a clone', () => {
			// Arrange
			const platform = createPlatform();
			const baseSave = vi.spyOn(MatterbridgeDynamicPlatform.prototype, 'saveConfig').mockImplementation((saved) => {
				void platform.onConfigChanged(structuredClone(saved));
			});
			const config = createStaleConfig();
			// Act
			platform.saveConfig(config);
			// Assert
			expect(baseSave).toHaveBeenCalledTimes(1);
		});
	});
});
