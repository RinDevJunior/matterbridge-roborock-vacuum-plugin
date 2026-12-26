import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { RoborockPluginPlatformConfig } from '../../model/RoborockPluginPlatformConfig.js';
import { runConfigMigrations } from '../../platform/configMigration.js';
import { PlatformConfigManager } from '../../platform/platformConfigManager.js';
import { asType, createMockLogger } from '../helpers/testUtils.js';

const NO_CHANGE = { configChanged: false, clearLogin: false, clearStorage: false };

const GATED_SETTING_KEYS = [
	'showRoutinesAsRoom',
	'useVacationModeToSendVacuumToDock',
	'includeVacuumErrorStatus',
	'includeDockStationStatus',
	'enableFilterMonitoring',
	'forceRunAtDefault',
	'enableCleanModeMapping',
	'overrideMatterConfiguration',
	'enableEmailNotification',
	'enableLiveMapUpdates',
	'enableReachability',
	'enableEstimatedEndTime',
	'enablePersistCleaningState',
] as const;

/** Old (v1) layout. Every gated switch is set to `switchValue`, every plain value is non-default. */
function buildOldConfig(masterOn: boolean | undefined, switchValue = true): RoborockPluginPlatformConfig {
	const switches = Object.fromEntries(GATED_SETTING_KEYS.map((key) => [key, switchValue]));
	return asType<RoborockPluginPlatformConfig>({
		name: 'matterbridge-roborock-vacuum-plugin',
		type: 'DynamicPlatform',
		configVersion: 1,
		authentication: {
			username: 'user@example.com',
			region: 'EU',
			authenticationMethod: 'Password',
			password: 'pw',
		},
		pluginConfiguration: {
			whiteList: ['DUID1'],
			enableServerMode: true,
			enableMultipleMap: true,
			refreshInterval: 120,
			debug: true,
			sanitizeSensitiveLogs: false,
			unregisterOnShutdown: true,
		},
		advancedFeature: {
			...(masterOn === undefined ? {} : { enableAdvancedFeature: masterOn }),
			settings: {
				...switches,
				reachabilityDelaySeconds: 900,
				cleanModeSettings: {
					vacuuming: { fanMode: 'Max', mopRouteMode: 'Deep' },
					mopping: { waterFlowMode: 'High', mopRouteMode: 'DeepPlus', distanceOff: 40 },
					vacmop: { fanMode: 'Quiet', waterFlowMode: 'Low', mopRouteMode: 'Fast', distanceOff: 10 },
				},
				matterOverrideSettings: {
					matterVendorName: 'Acme',
					matterVendorId: 4242,
					matterProductName: 'Robo',
					matterProductId: 1234,
					deviceProductNames: [{ serialNumber: 'SN1', productName: 'Kitchen' }],
				},
				emailNotificationSettings: {
					smtpHost: 'smtp.example.com',
					smtpPort: 465,
					smtpSecure: true,
					smtpUser: 'mailer',
					smtpPassword: 'mail-pw',
					recipient: 'me@example.com',
				},
			},
		},
	});
}

describe('settings restructure migration (step 2)', () => {
	let mockLogger: ReturnType<typeof createMockLogger>;

	beforeEach(() => {
		vi.clearAllMocks();
		mockLogger = createMockLogger();
	});

	describe('master switch on', () => {
		it('should move every value to its new section and report configChanged when migrating from configVersion 1', () => {
			// Arrange
			const config = buildOldConfig(true);
			// Act
			const result = runConfigMigrations(config, mockLogger);
			// Assert
			expect(result).toEqual({ configChanged: true, clearLogin: false, clearStorage: false });
			expect(config.configVersion).toBe(2);
			expect(config.devices).toEqual({ whiteList: ['DUID1'], enableServerMode: true });
			expect(config.homeApp).toEqual({
				showRoutinesAsRoom: true,
				enableMultipleMap: true,
				useVacationModeToSendVacuumToDock: true,
				includeVacuumErrorStatus: true,
				includeDockStationStatus: true,
				enableFilterMonitoring: true,
			});
			expect(config.cleanModes).toEqual({
				forceRunAtDefault: true,
				enableCleanModeMapping: true,
				vacuuming: { fanMode: 'Max', mopRouteMode: 'Deep' },
				mopping: { waterFlowMode: 'High', mopRouteMode: 'DeepPlus', distanceOff: 40 },
				vacmop: { fanMode: 'Quiet', waterFlowMode: 'Low', mopRouteMode: 'Fast', distanceOff: 10 },
			});
			expect(config.deviceNaming).toEqual({
				overrideMatterConfiguration: true,
				matterVendorName: 'Acme',
				matterVendorId: 4242,
				matterProductName: 'Robo',
				matterProductId: 1234,
				deviceProductNames: [{ serialNumber: 'SN1', productName: 'Kitchen' }],
			});
			expect(config.email).toEqual({
				enableEmailNotification: true,
				smtpHost: 'smtp.example.com',
				smtpPort: 465,
				smtpSecure: true,
				smtpUser: 'mailer',
				recipient: 'me@example.com',
				smtpPassword: 'mail-pw',
			});
			expect(config.advanced).toEqual({
				refreshInterval: 120,
				enableLiveMapUpdates: true,
				enableReachability: true,
				reachabilityDelaySeconds: 900,
				enableEstimatedEndTime: true,
				enablePersistCleaningState: true,
			});
			expect(config.troubleshooting).toEqual({
				debug: true,
				sanitizeSensitiveLogs: false,
				unregisterOnShutdown: true,
			});
		});

		it('should delete the smtpPassword and the two old lists and keep the other old values', () => {
			// Arrange
			const config = buildOldConfig(true);
			// Act
			runConfigMigrations(config, mockLogger);
			// Assert
			const oldEmail = asType<Record<string, unknown>>(config.advancedFeature?.settings?.['emailNotificationSettings']);
			expect(Object.hasOwn(oldEmail, 'smtpPassword')).toBe(false);
			expect(oldEmail['smtpHost']).toBe('smtp.example.com');
			expect(Object.hasOwn(config.pluginConfiguration ?? {}, 'whiteList')).toBe(false);
			const oldNaming = asType<Record<string, unknown>>(config.advancedFeature?.settings?.['matterOverrideSettings']);
			expect(Object.hasOwn(oldNaming, 'deviceProductNames')).toBe(false);
			expect(oldNaming['matterVendorName']).toBe('Acme');
			expect(config.pluginConfiguration?.['enableServerMode']).toBe(true);
			expect(config.advancedFeature?.settings?.['showRoutinesAsRoom']).toBe(true);
			expect(config.authentication.password).toBe('pw');
		});
	});

	describe('master switch off', () => {
		it('should set every gated switch to false and still carry the plain values', () => {
			// Arrange
			const config = buildOldConfig(false);
			// Act
			const result = runConfigMigrations(config, mockLogger);
			// Assert
			expect(result.configChanged).toBe(true);
			expect(config.homeApp).toEqual({
				showRoutinesAsRoom: false,
				enableMultipleMap: true,
				useVacationModeToSendVacuumToDock: false,
				includeVacuumErrorStatus: false,
				includeDockStationStatus: false,
				enableFilterMonitoring: false,
			});
			expect(config.cleanModes).toEqual({
				forceRunAtDefault: false,
				enableCleanModeMapping: false,
				vacuuming: { fanMode: 'Max', mopRouteMode: 'Deep' },
				mopping: { waterFlowMode: 'High', mopRouteMode: 'DeepPlus', distanceOff: 40 },
				vacmop: { fanMode: 'Quiet', waterFlowMode: 'Low', mopRouteMode: 'Fast', distanceOff: 10 },
			});
			expect(config.deviceNaming).toMatchObject({
				overrideMatterConfiguration: false,
				matterVendorName: 'Acme',
				matterVendorId: 4242,
				matterProductId: 1234,
			});
			expect(config.email).toMatchObject({
				enableEmailNotification: false,
				smtpHost: 'smtp.example.com',
				smtpPort: 465,
				smtpUser: 'mailer',
				recipient: 'me@example.com',
			});
			expect(config.advanced).toEqual({
				refreshInterval: 120,
				enableLiveMapUpdates: false,
				enableReachability: false,
				reachabilityDelaySeconds: 900,
				enableEstimatedEndTime: false,
				enablePersistCleaningState: false,
			});
			expect(config.devices).toEqual({ whiteList: ['DUID1'], enableServerMode: true });
		});

		it('should set every gated switch to false when the master switch is missing entirely', () => {
			// Arrange
			const config = buildOldConfig(undefined);
			// Act
			runConfigMigrations(config, mockLogger);
			// Assert
			expect(config.homeApp?.showRoutinesAsRoom).toBe(false);
			expect(config.cleanModes?.forceRunAtDefault).toBe(false);
			expect(config.deviceNaming?.overrideMatterConfiguration).toBe(false);
			expect(config.email?.enableEmailNotification).toBe(false);
			expect(config.advanced?.enableLiveMapUpdates).toBe(false);
			expect(config.devices?.whiteList).toEqual(['DUID1']);
		});

		it('should log the switches that were kept off at info level', () => {
			// Arrange
			const config = buildOldConfig(false);
			// Act
			runConfigMigrations(config, mockLogger);
			// Assert
			expect(mockLogger.info).toHaveBeenCalledWith(expect.stringContaining('homeApp.showRoutinesAsRoom'));
			expect(mockLogger.info).toHaveBeenCalledWith(expect.stringContaining('advanced.enableLiveMapUpdates'));
		});
	});

	describe('switch values', () => {
		it('should store false for a switch that was off while the master switch is on', () => {
			// Arrange
			const config = buildOldConfig(true);
			asType<Record<string, unknown>>(config.advancedFeature?.settings)['enableReachability'] = false;
			// Act
			runConfigMigrations(config, mockLogger);
			// Assert
			expect(config.advanced?.enableReachability).toBe(false);
			expect(Object.hasOwn(config.advanced ?? {}, 'enableReachability')).toBe(true);
		});

		it('should not create a new path when the old switch is absent', () => {
			// Arrange
			const config = buildOldConfig(true);
			delete config.advancedFeature?.settings?.['enableLiveMapUpdates'];
			// Act
			runConfigMigrations(config, mockLogger);
			// Assert
			expect(Object.hasOwn(config.advanced ?? {}, 'enableLiveMapUpdates')).toBe(false);
		});

		it('should not overwrite a gated or plain new path that is already set', () => {
			// Arrange
			const config = buildOldConfig(true);
			config.homeApp = {
				showRoutinesAsRoom: false,
				enableMultipleMap: false,
				useVacationModeToSendVacuumToDock: false,
				includeVacuumErrorStatus: false,
				includeDockStationStatus: false,
				enableFilterMonitoring: false,
			};
			config.devices = { whiteList: ['NEW-DUID'], enableServerMode: false };
			// Act
			runConfigMigrations(config, mockLogger);
			// Assert
			expect(config.homeApp.showRoutinesAsRoom).toBe(false);
			expect(config.devices.whiteList).toEqual(['NEW-DUID']);
			expect(config.devices.enableServerMode).toBe(false);
		});
	});

	describe('secrets and lists', () => {
		it('should copy smtpPassword to email.smtpPassword and remove it from the old path', () => {
			// Arrange
			const config = buildOldConfig(true);
			// Act
			runConfigMigrations(config, mockLogger);
			// Assert
			expect(config.email?.smtpPassword).toBe('mail-pw');
			expect(Object.hasOwn(config.advancedFeature?.settings?.['emailNotificationSettings'] ?? {}, 'smtpPassword')).toBe(
				false,
			);
		});

		it('should copy the old whiteList and deviceProductNames when the new lists are empty', () => {
			// Arrange
			const config = buildOldConfig(true);
			config.devices = { whiteList: [], enableServerMode: false };
			config.deviceNaming = {
				overrideMatterConfiguration: true,
				matterVendorName: 'Matterbridge',
				matterVendorId: 65521,
				matterProductName: 'Robotic Vacuum Cleaner',
				matterProductId: 32768,
				deviceProductNames: [],
			};
			// Act
			runConfigMigrations(config, mockLogger);
			// Assert
			expect(config.devices.whiteList).toEqual(['DUID1']);
			expect(config.deviceNaming.deviceProductNames).toEqual([{ serialNumber: 'SN1', productName: 'Kitchen' }]);
		});

		it('should keep emptied lists empty when configVersion is deleted and the migration runs again', () => {
			// Arrange
			const config = buildOldConfig(true);
			runConfigMigrations(config, mockLogger);
			config.devices = { ...config.devices, whiteList: [] };
			config.deviceNaming = { ...config.deviceNaming, deviceProductNames: [] };
			delete config.configVersion;
			// Act
			const result = runConfigMigrations(config, mockLogger);
			// Assert
			expect(result).toEqual(NO_CHANGE);
			expect(config.devices?.whiteList).toEqual([]);
			expect(config.deviceNaming?.deviceProductNames).toEqual([]);
		});

		it('should keep a non-empty new whiteList over the old list', () => {
			// Arrange
			const config = buildOldConfig(true);
			config.devices = { whiteList: ['NEW-DUID'], enableServerMode: false };
			// Act
			runConfigMigrations(config, mockLogger);
			// Assert
			expect(config.devices.whiteList).toEqual(['NEW-DUID']);
			expect(Object.hasOwn(config.pluginConfiguration ?? {}, 'whiteList')).toBe(false);
		});

		it('should still copy the other troubleshooting values when clearStorage is already present', () => {
			// Arrange
			const config = buildOldConfig(true);
			config.troubleshooting = asType<RoborockPluginPlatformConfig['troubleshooting']>({ clearStorage: false });
			// Act
			runConfigMigrations(config, mockLogger);
			// Assert
			expect(config.troubleshooting).toEqual({
				debug: true,
				sanitizeSensitiveLogs: false,
				unregisterOnShutdown: true,
				clearStorage: false,
			});
		});
	});

	describe('configs without old sections', () => {
		it('should report no change, create no section, and stamp configVersion 2 when there is no old layout', () => {
			// Arrange
			const config = asType<RoborockPluginPlatformConfig>({
				name: 'matterbridge-roborock-vacuum-plugin',
				authentication: { username: 'user@example.com', region: 'US', authenticationMethod: 'Password' },
			});
			// Act
			const result = runConfigMigrations(config, mockLogger);
			// Assert
			expect(result).toEqual(NO_CHANGE);
			expect(config.configVersion).toBe(2);
			expect(Object.hasOwn(config, 'devices')).toBe(false);
			expect(Object.hasOwn(config, 'homeApp')).toBe(false);
			expect(Object.hasOwn(config, 'email')).toBe(false);
		});

		it('should report no change when configVersion is deleted after a first run', () => {
			// Arrange
			const config = buildOldConfig(true);
			runConfigMigrations(config, mockLogger);
			const afterFirstRun = structuredClone(config);
			delete config.configVersion;
			// Act
			const result = runConfigMigrations(config, mockLogger);
			// Assert
			expect(result).toEqual(NO_CHANGE);
			expect(config.configVersion).toBe(2);
			expect(config).toEqual(afterFirstRun);
		});

		it('should report clearStorage from step 1 and still migrate when configVersion is 0 and the old clear switch was on', () => {
			// Arrange
			const config = buildOldConfig(true);
			config.configVersion = 0;
			asType<Record<string, unknown>>(config.advancedFeature?.settings)['clearStorageOnStartup'] = true;
			// Act
			const result = runConfigMigrations(config, mockLogger);
			// Assert
			expect(result).toEqual({ configChanged: true, clearLogin: false, clearStorage: true });
			expect(config.configVersion).toBe(2);
			expect(config.homeApp?.showRoutinesAsRoom).toBe(true);
		});
	});

	describe('logging', () => {
		it('should log exactly one notice when a value moved', () => {
			// Arrange
			const config = buildOldConfig(true);
			// Act
			runConfigMigrations(config, mockLogger);
			// Assert
			expect(mockLogger.notice).toHaveBeenCalledTimes(1);
			expect(mockLogger.notice).toHaveBeenCalledWith(expect.stringContaining('Plugin settings were moved'));
		});

		it('should log no notice when nothing moved', () => {
			// Arrange
			const config = asType<RoborockPluginPlatformConfig>({
				name: 'matterbridge-roborock-vacuum-plugin',
				authentication: { username: 'user@example.com', region: 'US', authenticationMethod: 'Password' },
			});
			// Act
			runConfigMigrations(config, mockLogger);
			// Assert
			expect(mockLogger.notice).not.toHaveBeenCalled();
		});
	});

	describe('behaviour kept after migration', () => {
		it('should return the same feature states as the old layout with the master switch on', () => {
			// Arrange
			const config = buildOldConfig(true);
			runConfigMigrations(config, mockLogger);
			// Act
			const manager = PlatformConfigManager.create(config, mockLogger);
			// Assert
			expect(manager.isServerModeEnabled).toBe(true);
			expect(manager.whiteList).toEqual(['DUID1']);
			expect(manager.refreshInterval).toBe(120);
			expect(manager.reachabilityDelayMs).toBe(900_000);
			expect(manager.unregisterOnShutdown).toBe(true);
			expect(manager.isMultipleMapEnabled).toBe(true);
			expect(manager.showRoutinesAsRoom).toBe(true);
			expect(manager.useVacationModeToSendVacuumToDock).toBe(true);
			expect(manager.includeVacuumErrorStatus).toBe(true);
			expect(manager.includeDockStationStatus).toBe(true);
			expect(manager.isFilterMonitoringEnabled).toBe(true);
			expect(manager.forceRunAtDefault).toBe(true);
			expect(manager.isCustomCleanModeMappingEnabled).toBe(true);
			expect(manager.cleanModeSettings).toEqual({
				vacuuming: { fanMode: 'Max', mopRouteMode: 'Deep' },
				mopping: { waterFlowMode: 'High', mopRouteMode: 'DeepPlus', distanceOff: 40 },
				vacmop: { fanMode: 'Quiet', waterFlowMode: 'Low', mopRouteMode: 'Fast', distanceOff: 10 },
			});
			expect(manager.overrideMatterConfiguration).toBe(true);
			expect(manager.matterOverrideSettings).toEqual({
				matterVendorName: 'Acme',
				matterVendorId: 4242,
				matterProductName: 'Robo',
				matterProductId: 1234,
				deviceProductNames: [{ serialNumber: 'SN1', productName: 'Kitchen' }],
			});
			expect(manager.isEmailNotificationEnabled).toBe(true);
			expect(manager.emailNotificationSettings).toMatchObject({ smtpHost: 'smtp.example.com', smtpPort: 465 });
			expect(manager.isLiveMapUpdatesEnabled).toBe(true);
			expect(manager.isReachabilityEnabled).toBe(true);
			expect(manager.isEstimatedEndTimeEnabled).toBe(true);
			expect(manager.isPersistCleaningStateEnabled).toBe(true);
		});

		it('should return the same feature states as the old layout with the master switch off', () => {
			// Arrange
			const config = buildOldConfig(false);
			runConfigMigrations(config, mockLogger);
			// Act
			const manager = PlatformConfigManager.create(config, mockLogger);
			// Assert
			expect(manager.isServerModeEnabled).toBe(true);
			expect(manager.whiteList).toEqual(['DUID1']);
			expect(manager.refreshInterval).toBe(120);
			expect(manager.reachabilityDelayMs).toBe(900_000);
			expect(manager.unregisterOnShutdown).toBe(true);
			expect(manager.isMultipleMapEnabled).toBe(true);
			expect(manager.showRoutinesAsRoom).toBe(false);
			expect(manager.useVacationModeToSendVacuumToDock).toBe(false);
			expect(manager.includeVacuumErrorStatus).toBe(false);
			expect(manager.includeDockStationStatus).toBe(false);
			expect(manager.isFilterMonitoringEnabled).toBe(false);
			expect(manager.forceRunAtDefault).toBe(false);
			expect(manager.isCustomCleanModeMappingEnabled).toBe(false);
			expect(manager.cleanModeSettings).toEqual({
				vacuuming: { fanMode: 'Balanced', mopRouteMode: 'Standard' },
				mopping: { waterFlowMode: 'Medium', mopRouteMode: 'Standard', distanceOff: 25 },
				vacmop: { fanMode: 'Balanced', waterFlowMode: 'Medium', mopRouteMode: 'Standard', distanceOff: 25 },
			});
			expect(manager.overrideMatterConfiguration).toBe(false);
			expect(manager.matterOverrideSettings).toEqual({
				matterVendorName: 'Matterbridge',
				matterVendorId: 65521,
				matterProductName: 'Robotic Vacuum Cleaner',
				matterProductId: 32768,
				deviceProductNames: [],
			});
			expect(manager.isEmailNotificationEnabled).toBe(false);
			expect(manager.emailNotificationSettings).toBeUndefined();
			expect(manager.isLiveMapUpdatesEnabled).toBe(false);
			expect(manager.isReachabilityEnabled).toBe(false);
			expect(manager.isEstimatedEndTimeEnabled).toBe(false);
			expect(manager.isPersistCleaningStateEnabled).toBe(false);
		});
	});
});
