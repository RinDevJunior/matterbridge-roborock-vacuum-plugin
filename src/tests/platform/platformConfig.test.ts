import type { AnsiLogger } from 'matterbridge/logger';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
	AuthenticationConfiguration,
	createDefaultAdvancedFeature,
	MatterOverrideSettings,
	PluginConfiguration,
	RoborockPluginPlatformConfig,
} from '../../model/RoborockPluginPlatformConfig.js';
import { PlatformConfigManager } from '../../platform/platformConfigManager.js';
import { asPartial, asType } from '../helpers/testUtils.js';

function createMockLogger(): AnsiLogger {
	return asType<AnsiLogger>({
		debug: vi.fn(),
		info: vi.fn(),
		warn: vi.fn(),
		error: vi.fn(),
		notice: vi.fn(),
		log: vi.fn(),
	});
}

function createMockConfig(overrides: Partial<RoborockPluginPlatformConfig> = {}): RoborockPluginPlatformConfig {
	return {
		authentication: {
			username: 'testuser',
			region: 'US',
			forceAuthentication: false,
			authenticationMethod: 'Password',
			password: 'pass',
		},
		pluginConfiguration: {
			whiteList: [],
			enableServerMode: false,
			enableMultipleMap: false,
			sanitizeSensitiveLogs: true,
			refreshInterval: 60,
			debug: false,
			unregisterOnShutdown: false,
		} satisfies PluginConfiguration,
		advancedFeature: createDefaultAdvancedFeature(),
		...overrides,
	} as RoborockPluginPlatformConfig;
}

describe('PlatformConfigManager', () => {
	let mockLogger: AnsiLogger;
	let config: RoborockPluginPlatformConfig;
	let manager: PlatformConfigManager;

	beforeEach(() => {
		mockLogger = createMockLogger();
		config = createMockConfig();
		manager = PlatformConfigManager.create(config, mockLogger);
	});

	afterEach(() => {
		vi.clearAllMocks();
	});

	describe('validateConfig', () => {
		it('should return true for valid config', () => {
			expect(manager.validateConfig()).toBe(true);
		});
		it('should return false and log error if username is missing', () => {
			config.authentication.username = '';
			manager = PlatformConfigManager.create(config, mockLogger);
			expect(manager.validateConfig()).toBe(false);
		});
	});

	describe('validateAuthentication', () => {
		it('should return true for valid password auth', () => {
			expect(manager.validateAuthentication()).toBe(true);
		});
		it('should return false and log error if authentication is missing', () => {
			config = asPartial<RoborockPluginPlatformConfig>({ ...config, authentication: undefined });
			manager = PlatformConfigManager.create(config, mockLogger);
			expect(manager.validateAuthentication()).toBe(false);
			expect(mockLogger.error).toHaveBeenCalledWith(
				'Platform config validation failed: "authentication" object is required',
			);
		});
		it('should return false and log info if password is missing', () => {
			config.authentication = asPartial<AuthenticationConfiguration>({ authenticationMethod: 'Password' });
			manager = PlatformConfigManager.create(config, mockLogger);
			expect(manager.validateAuthentication()).toBe(false);
			expect(mockLogger.info).toHaveBeenCalledWith('Platform config validation: password not provided');
		});
		it('should return false and log info if verificationCode is missing for VerificationCode method', () => {
			config.authentication = asPartial<AuthenticationConfiguration>({ authenticationMethod: 'VerificationCode' });
			manager = PlatformConfigManager.create(config, mockLogger);
			expect(manager.validateAuthentication()).toBe(false);
			expect(mockLogger.info).toHaveBeenCalledWith('Platform config validation: verification code not provided');
		});
		it('should return true if verificationCode is present for VerificationCode method', () => {
			config.authentication = asPartial<AuthenticationConfiguration>({
				authenticationMethod: 'VerificationCode',
				verificationCode: '1234',
			});
			manager = PlatformConfigManager.create(config, mockLogger);
			expect(manager.validateAuthentication()).toBe(true);
		});
	});

	describe('getters', () => {
		it('should return username, password, verificationCode, authenticationMethod', () => {
			expect(manager.username).toBe('testuser');
			expect(manager.password).toBe('pass');
			expect(manager.verificationCode).toBe('');
			expect(manager.authenticationMethod).toBe('Password');
		});
		it('should return region in uppercase or default to US', () => {
			expect(manager.region).toBe('US');
			config.authentication.region = 'EU';
			manager = PlatformConfigManager.create(config, mockLogger);
			expect(manager.region).toBe('EU');
		});
		it('should return refreshInterval or default', () => {
			expect(manager.refreshInterval).toBe(60);
			config.pluginConfiguration = asPartial<PluginConfiguration>({
				...config.pluginConfiguration,
				refreshInterval: undefined,
			});
			manager = PlatformConfigManager.create(config, mockLogger);
			expect(manager.refreshInterval).toBeDefined();
		});
		it('should return unregisterOnShutdown, rawConfig', () => {
			expect(manager.unregisterOnShutdown).toBe(false);
			expect(manager.rawConfig).toBe(config);
		});
	});

	describe('settings normalization in constructor', () => {
		it('should raise refreshInterval 5 to 30 and warn once when created', () => {
			// Arrange
			config.pluginConfiguration.refreshInterval = 5;
			const warnSpy = vi.mocked(mockLogger.warn);
			// Act
			manager = PlatformConfigManager.create(config, mockLogger);
			// Assert
			expect(manager.refreshInterval).toBe(30);
			expect(warnSpy).toHaveBeenCalledOnce();
		});

		it('should set matterVendorId to 65521 when out of range and overrideMatterConfiguration is enabled', () => {
			// Arrange
			config.advancedFeature.enableAdvancedFeature = true;
			config.advancedFeature.settings.overrideMatterConfiguration = true;
			config.advancedFeature.settings.matterOverrideSettings = asPartial<MatterOverrideSettings>({
				matterVendorId: 70000,
				matterProductId: 456,
			});
			// Act
			manager = PlatformConfigManager.create(config, mockLogger);
			// Assert
			expect(manager.matterOverrideSettings.matterVendorId).toBe(65521);
		});

		it('should not warn from the constructor when all values are valid', () => {
			// Arrange
			config.pluginConfiguration.refreshInterval = 60;
			const warnSpy = vi.mocked(mockLogger.warn);
			// Act
			manager = PlatformConfigManager.create(config, mockLogger);
			// Assert
			expect(warnSpy).not.toHaveBeenCalled();
		});
	});

	describe('experimental features', () => {
		it('should return experimental feature flags and settings', () => {
			expect(manager.isAdvancedFeatureEnabled).toBe(manager.rawConfig.advancedFeature.enableAdvancedFeature);
			expect(manager.advancedFeatureSettings).toBe(manager.rawConfig.advancedFeature.settings);
		});
		it('should return cleanModeSettings in all cases when enabled', () => {
			expect(manager.cleanModeSettings).not.toBeUndefined();
			config.advancedFeature.enableAdvancedFeature = true;
			config.advancedFeature.settings = {
				clearStorageOnStartup: false,
				enableLiveMapUpdates: false,
				showRoutinesAsRoom: false,
				forceRunAtDefault: false,
				includeDockStationStatus: false,
				includeVacuumErrorStatus: false,
				enableCleanModeMapping: true,
				useVacationModeToSendVacuumToDock: false,
				cleanModeSettings: createDefaultAdvancedFeature().settings.cleanModeSettings,
				overrideMatterConfiguration: false,
				matterOverrideSettings: {
					matterVendorName: 'xxx',
					matterVendorId: 123,
					matterProductName: 'yy',
					matterProductId: 456,
				},
				enableEmailNotification: false,
				emailNotificationSettings: {},
			};
			config.advancedFeature.enableAdvancedFeature = true;
			manager = PlatformConfigManager.create(config, mockLogger);
			expect(manager.cleanModeSettings).toBeDefined();
		});
		it('should return correct advanced feature flags', () => {
			config.advancedFeature = {
				enableAdvancedFeature: true,
				settings: {
					clearStorageOnStartup: true,
					enableLiveMapUpdates: false,
					showRoutinesAsRoom: true,
					forceRunAtDefault: true,
					includeDockStationStatus: true,
					includeVacuumErrorStatus: false,
					enableCleanModeMapping: false,
					useVacationModeToSendVacuumToDock: false,
					cleanModeSettings: createDefaultAdvancedFeature().settings.cleanModeSettings,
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
			};
			config.pluginConfiguration.enableServerMode = true;
			config.pluginConfiguration.enableMultipleMap = false;
			manager = PlatformConfigManager.create(config, mockLogger);
			expect(manager.isServerModeEnabled).toBe(true);
			expect(manager.isMultipleMapEnabled).toBe(false);
			expect(manager.showRoutinesAsRoom).toBe(true);
			expect(manager.forceRunAtDefault).toBe(true);
			expect(manager.includeDockStationStatus).toBe(true);
		});

		it('should return includeVacuumErrorStatus from settings when advanced feature is enabled', () => {
			config.advancedFeature = {
				enableAdvancedFeature: true,
				settings: { ...createDefaultAdvancedFeature().settings, includeVacuumErrorStatus: true },
			};
			manager = PlatformConfigManager.create(config, mockLogger);
			expect(manager.includeVacuumErrorStatus).toBe(true);
		});

		it('should return false for includeVacuumErrorStatus when advanced feature is disabled', () => {
			config.advancedFeature = {
				enableAdvancedFeature: false,
				settings: { ...createDefaultAdvancedFeature().settings, includeVacuumErrorStatus: true },
			};
			manager = PlatformConfigManager.create(config, mockLogger);
			expect(manager.includeVacuumErrorStatus).toBe(false);
		});

		it('should return false for useVacationModeToSendVacuumToDock when advanced feature is disabled', () => {
			config.advancedFeature = {
				enableAdvancedFeature: false,
				settings: { ...createDefaultAdvancedFeature().settings, useVacationModeToSendVacuumToDock: true },
			};
			manager = PlatformConfigManager.create(config, mockLogger);
			expect(manager.useVacationModeToSendVacuumToDock).toBe(false);
		});

		it('should return true for useVacationModeToSendVacuumToDock when advanced feature is enabled', () => {
			config.advancedFeature = {
				enableAdvancedFeature: true,
				settings: { ...createDefaultAdvancedFeature().settings, useVacationModeToSendVacuumToDock: true },
			};
			manager = PlatformConfigManager.create(config, mockLogger);
			expect(manager.useVacationModeToSendVacuumToDock).toBe(true);
		});

		it('should return false for overrideMatterConfiguration when advanced feature is disabled', () => {
			config.advancedFeature = {
				enableAdvancedFeature: false,
				settings: { ...createDefaultAdvancedFeature().settings, overrideMatterConfiguration: true },
			};
			manager = PlatformConfigManager.create(config, mockLogger);
			expect(manager.overrideMatterConfiguration).toBe(false);
		});

		it('should return true for overrideMatterConfiguration when advanced feature is enabled', () => {
			config.advancedFeature = {
				enableAdvancedFeature: true,
				settings: { ...createDefaultAdvancedFeature().settings, overrideMatterConfiguration: true },
			};
			manager = PlatformConfigManager.create(config, mockLogger);
			expect(manager.overrideMatterConfiguration).toBe(true);
		});

		it('should return custom matterOverrideSettings when advanced feature is enabled and override is true', () => {
			const customSettings = {
				matterVendorName: 'MyVendor',
				matterVendorId: 9999,
				matterProductName: 'MyProduct',
				matterProductId: 8888,
			};
			config.advancedFeature = {
				enableAdvancedFeature: true,
				settings: {
					...createDefaultAdvancedFeature().settings,
					overrideMatterConfiguration: true,
					matterOverrideSettings: customSettings,
				},
			};
			manager = PlatformConfigManager.create(config, mockLogger);
			expect(manager.matterOverrideSettings).toEqual(customSettings);
		});

		it('should return default matterOverrideSettings when advanced feature is disabled', () => {
			config.advancedFeature = {
				enableAdvancedFeature: false,
				settings: { ...createDefaultAdvancedFeature().settings, overrideMatterConfiguration: true },
			};
			manager = PlatformConfigManager.create(config, mockLogger);
			expect(manager.matterOverrideSettings).toBeDefined();
		});

		it('should return default matterOverrideSettings when overrideMatterConfiguration is false', () => {
			config.advancedFeature = {
				enableAdvancedFeature: true,
				settings: { ...createDefaultAdvancedFeature().settings, overrideMatterConfiguration: false },
			};
			manager = PlatformConfigManager.create(config, mockLogger);
			expect(manager.matterOverrideSettings).toBeDefined();
		});

		it('should return default matterOverrideSettings when enabled+override but matterOverrideSettings is null', () => {
			config.advancedFeature = {
				enableAdvancedFeature: true,
				settings: {
					...createDefaultAdvancedFeature().settings,
					overrideMatterConfiguration: true,
					matterOverrideSettings: null as unknown as ReturnType<
						typeof createDefaultAdvancedFeature
					>['settings']['matterOverrideSettings'],
				},
			};
			manager = PlatformConfigManager.create(config, mockLogger);
			expect(manager.matterOverrideSettings).toBeDefined();
		});

		it('should return false for isCustomCleanModeMappingEnabled when advanced feature is disabled', () => {
			config.advancedFeature = {
				enableAdvancedFeature: false,
				settings: { ...createDefaultAdvancedFeature().settings, enableCleanModeMapping: true },
			};
			manager = PlatformConfigManager.create(config, mockLogger);
			expect(manager.isCustomCleanModeMappingEnabled).toBe(false);
		});

		describe('getProductNameForDevice', () => {
			it('should return undefined when advanced feature is disabled', () => {
				config.advancedFeature = {
					enableAdvancedFeature: false,
					settings: {
						...createDefaultAdvancedFeature().settings,
						overrideMatterConfiguration: true,
						matterOverrideSettings: {
							...createDefaultAdvancedFeature().settings.matterOverrideSettings,
							deviceProductNames: [{ serialNumber: 'SN123', productName: 'My Vacuum' }],
						},
					},
				};
				manager = PlatformConfigManager.create(config, mockLogger);
				expect(manager.getProductNameForDevice('SN123')).toBeUndefined();
			});

			it('should return undefined when overrideMatterConfiguration is false', () => {
				config.advancedFeature = {
					enableAdvancedFeature: true,
					settings: {
						...createDefaultAdvancedFeature().settings,
						overrideMatterConfiguration: false,
						matterOverrideSettings: {
							...createDefaultAdvancedFeature().settings.matterOverrideSettings,
							deviceProductNames: [{ serialNumber: 'SN123', productName: 'My Vacuum' }],
						},
					},
				};
				manager = PlatformConfigManager.create(config, mockLogger);
				expect(manager.getProductNameForDevice('SN123')).toBeUndefined();
			});

			it('should return undefined when serial number does not match', () => {
				config.advancedFeature = {
					enableAdvancedFeature: true,
					settings: {
						...createDefaultAdvancedFeature().settings,
						overrideMatterConfiguration: true,
						matterOverrideSettings: {
							...createDefaultAdvancedFeature().settings.matterOverrideSettings,
							deviceProductNames: [{ serialNumber: 'SN123', productName: 'My Vacuum' }],
						},
					},
				};
				manager = PlatformConfigManager.create(config, mockLogger);
				expect(manager.getProductNameForDevice('SN999')).toBeUndefined();
			});

			it('should return per-device product name when serial number matches', () => {
				config.advancedFeature = {
					enableAdvancedFeature: true,
					settings: {
						...createDefaultAdvancedFeature().settings,
						overrideMatterConfiguration: true,
						matterOverrideSettings: {
							...createDefaultAdvancedFeature().settings.matterOverrideSettings,
							deviceProductNames: [
								{ serialNumber: 'SN123', productName: 'Living Room Vacuum' },
								{ serialNumber: 'SN456', productName: 'Bedroom Vacuum' },
							],
						},
					},
				};
				manager = PlatformConfigManager.create(config, mockLogger);
				expect(manager.getProductNameForDevice('SN123')).toBe('Living Room Vacuum');
				expect(manager.getProductNameForDevice('SN456')).toBe('Bedroom Vacuum');
			});

			it('should return undefined when deviceProductNames is empty', () => {
				config.advancedFeature = {
					enableAdvancedFeature: true,
					settings: {
						...createDefaultAdvancedFeature().settings,
						overrideMatterConfiguration: true,
						matterOverrideSettings: {
							...createDefaultAdvancedFeature().settings.matterOverrideSettings,
							deviceProductNames: [],
						},
					},
				};
				manager = PlatformConfigManager.create(config, mockLogger);
				expect(manager.getProductNameForDevice('SN123')).toBeUndefined();
			});

			it('should return undefined when deviceProductNames is not set', () => {
				config.advancedFeature = {
					enableAdvancedFeature: true,
					settings: {
						...createDefaultAdvancedFeature().settings,
						overrideMatterConfiguration: true,
						matterOverrideSettings: {
							matterVendorName: 'Matterbridge',
							matterVendorId: 65521,
							matterProductName: 'Default Vacuum',
							matterProductId: 32768,
						},
					},
				};
				manager = PlatformConfigManager.create(config, mockLogger);
				expect(manager.getProductNameForDevice('SN123')).toBeUndefined();
			});
		});

		describe('ensureDeviceProductNameEntry', () => {
			beforeEach(() => {
				config.advancedFeature = {
					enableAdvancedFeature: true,
					settings: {
						...createDefaultAdvancedFeature().settings,
						overrideMatterConfiguration: true,
						matterOverrideSettings: {
							...createDefaultAdvancedFeature().settings.matterOverrideSettings,
							deviceProductNames: [],
						},
					},
				};
				manager = PlatformConfigManager.create(config, mockLogger);
			});

			it('should return false when advanced feature is disabled', () => {
				config.advancedFeature.enableAdvancedFeature = false;
				manager = PlatformConfigManager.create(config, mockLogger);
				expect(manager.ensureDeviceProductNameEntry('SN123', 'Vacuum Model')).toBe(false);
			});

			it('should return false when overrideMatterConfiguration is false', () => {
				config.advancedFeature.settings.overrideMatterConfiguration = false;
				manager = PlatformConfigManager.create(config, mockLogger);
				expect(manager.ensureDeviceProductNameEntry('SN123', 'Vacuum Model')).toBe(false);
			});

			it('should return false when matterOverrideSettings is undefined', () => {
				config.advancedFeature = {
					enableAdvancedFeature: true,
					settings: {
						...createDefaultAdvancedFeature().settings,
						overrideMatterConfiguration: true,
						matterOverrideSettings: undefined as unknown as ReturnType<
							typeof createDefaultAdvancedFeature
						>['settings']['matterOverrideSettings'],
					},
				};
				manager = PlatformConfigManager.create(config, mockLogger);
				expect(manager.ensureDeviceProductNameEntry('SN123', 'Vacuum Model')).toBe(false);
			});

			it('should add entry and return true when serial number not present', () => {
				const result = manager.ensureDeviceProductNameEntry('SN123', 'Vacuum Model');
				expect(result).toBe(true);
				expect(manager.getProductNameForDevice('SN123')).toBe('Vacuum Model');
			});

			it('should return false and not duplicate when entry already exists', () => {
				manager.ensureDeviceProductNameEntry('SN123', 'Vacuum Model');
				const result = manager.ensureDeviceProductNameEntry('SN123', 'Other Name');
				expect(result).toBe(false);
				expect(manager.getProductNameForDevice('SN123')).toBe('Vacuum Model');
			});

			it('should add multiple entries for different serial numbers', () => {
				manager.ensureDeviceProductNameEntry('SN123', 'Living Room');
				manager.ensureDeviceProductNameEntry('SN456', 'Bedroom');
				expect(manager.getProductNameForDevice('SN123')).toBe('Living Room');
				expect(manager.getProductNameForDevice('SN456')).toBe('Bedroom');
			});
		});
	});

	describe('email notification', () => {
		it('should return false for isEmailNotificationEnabled when advanced feature is disabled', () => {
			config.advancedFeature = {
				enableAdvancedFeature: false,
				settings: { ...createDefaultAdvancedFeature().settings, enableEmailNotification: true },
			};
			manager = PlatformConfigManager.create(config, mockLogger);
			expect(manager.isEmailNotificationEnabled).toBe(false);
		});

		it('should return false for isEmailNotificationEnabled when enabled flag is false', () => {
			config.advancedFeature = {
				enableAdvancedFeature: true,
				settings: { ...createDefaultAdvancedFeature().settings, enableEmailNotification: false },
			};
			manager = PlatformConfigManager.create(config, mockLogger);
			expect(manager.isEmailNotificationEnabled).toBe(false);
		});

		it('should return true for isEmailNotificationEnabled when advanced feature and email are both enabled', () => {
			config.advancedFeature = {
				enableAdvancedFeature: true,
				settings: { ...createDefaultAdvancedFeature().settings, enableEmailNotification: true },
			};
			manager = PlatformConfigManager.create(config, mockLogger);
			expect(manager.isEmailNotificationEnabled).toBe(true);
		});

		it('should return undefined for emailNotificationSettings when email notification is disabled', () => {
			config.advancedFeature = {
				enableAdvancedFeature: false,
				settings: {
					...createDefaultAdvancedFeature().settings,
					enableEmailNotification: true,
					emailNotificationSettings: {
						smtpHost: 'smtp.example.com',
						smtpUser: 'u',
						smtpPassword: 'p',
						recipient: 'r@r.com',
					},
				},
			};
			manager = PlatformConfigManager.create(config, mockLogger);
			expect(manager.emailNotificationSettings).toBeUndefined();
		});

		it('should return emailNotificationSettings when email notification is enabled', () => {
			const emailSettings = {
				smtpHost: 'smtp.example.com',
				smtpPort: 587,
				smtpUser: 'user@example.com',
				smtpPassword: 'secret',
				recipient: 'alert@example.com',
			};
			config.advancedFeature = {
				enableAdvancedFeature: true,
				settings: {
					...createDefaultAdvancedFeature().settings,
					enableEmailNotification: true,
					emailNotificationSettings: emailSettings,
				},
			};
			manager = PlatformConfigManager.create(config, mockLogger);
			expect(manager.emailNotificationSettings).toEqual(emailSettings);
		});
	});

	describe('new PR getters', () => {
		it('whiteList returns the config whiteList array', () => {
			config.pluginConfiguration.whiteList = ['device-1', 'device-2'];
			manager = PlatformConfigManager.create(config, mockLogger);
			expect(manager.whiteList).toEqual(['device-1', 'device-2']);
		});

		it('whiteList returns empty array when not set', () => {
			config.pluginConfiguration.whiteList = [];
			manager = PlatformConfigManager.create(config, mockLogger);
			expect(manager.whiteList).toEqual([]);
		});

		it('isLiveMapUpdatesEnabled returns true when advanced feature enabled and enableLiveMapUpdates = true', () => {
			config.advancedFeature = {
				enableAdvancedFeature: true,
				settings: { ...createDefaultAdvancedFeature().settings, enableLiveMapUpdates: true },
			};
			manager = PlatformConfigManager.create(config, mockLogger);
			expect(manager.isLiveMapUpdatesEnabled).toBe(true);
		});

		it('isLiveMapUpdatesEnabled returns false when advanced feature disabled', () => {
			config.advancedFeature = {
				enableAdvancedFeature: false,
				settings: { ...createDefaultAdvancedFeature().settings, enableLiveMapUpdates: true },
			};
			manager = PlatformConfigManager.create(config, mockLogger);
			expect(manager.isLiveMapUpdatesEnabled).toBe(false);
		});

		it('isLiveMapUpdatesEnabled returns false when enableLiveMapUpdates = false', () => {
			config.advancedFeature = {
				enableAdvancedFeature: true,
				settings: { ...createDefaultAdvancedFeature().settings, enableLiveMapUpdates: false },
			};
			manager = PlatformConfigManager.create(config, mockLogger);
			expect(manager.isLiveMapUpdatesEnabled).toBe(false);
		});

		it('isEstimatedEndTimeEnabled returns true when advanced feature enabled and enableEstimatedEndTime = true', () => {
			config.advancedFeature = {
				enableAdvancedFeature: true,
				settings: { ...createDefaultAdvancedFeature().settings, enableEstimatedEndTime: true },
			};
			manager = PlatformConfigManager.create(config, mockLogger);
			expect(manager.isEstimatedEndTimeEnabled).toBe(true);
		});

		it('isEstimatedEndTimeEnabled returns false when advanced feature disabled', () => {
			config.advancedFeature = {
				enableAdvancedFeature: false,
				settings: { ...createDefaultAdvancedFeature().settings, enableEstimatedEndTime: true },
			};
			manager = PlatformConfigManager.create(config, mockLogger);
			expect(manager.isEstimatedEndTimeEnabled).toBe(false);
		});

		it('isEstimatedEndTimeEnabled returns false when enableEstimatedEndTime = false', () => {
			config.advancedFeature = {
				enableAdvancedFeature: true,
				settings: { ...createDefaultAdvancedFeature().settings, enableEstimatedEndTime: false },
			};
			manager = PlatformConfigManager.create(config, mockLogger);
			expect(manager.isEstimatedEndTimeEnabled).toBe(false);
		});

		it('createDefaultAdvancedFeature defaults enableEstimatedEndTime to false', () => {
			expect(createDefaultAdvancedFeature().settings.enableEstimatedEndTime).toBe(false);
		});

		it('isFilterMonitoringEnabled returns true when advanced feature enabled and enableFilterMonitoring = true', () => {
			config.advancedFeature = {
				enableAdvancedFeature: true,
				settings: { ...createDefaultAdvancedFeature().settings, enableFilterMonitoring: true },
			};
			manager = PlatformConfigManager.create(config, mockLogger);
			expect(manager.isFilterMonitoringEnabled).toBe(true);
		});

		it('isFilterMonitoringEnabled returns false when advanced feature disabled', () => {
			config.advancedFeature = {
				enableAdvancedFeature: false,
				settings: { ...createDefaultAdvancedFeature().settings, enableFilterMonitoring: true },
			};
			manager = PlatformConfigManager.create(config, mockLogger);
			expect(manager.isFilterMonitoringEnabled).toBe(false);
		});

		it('isFilterMonitoringEnabled returns false when enableFilterMonitoring = false', () => {
			config.advancedFeature = {
				enableAdvancedFeature: true,
				settings: { ...createDefaultAdvancedFeature().settings, enableFilterMonitoring: false },
			};
			manager = PlatformConfigManager.create(config, mockLogger);
			expect(manager.isFilterMonitoringEnabled).toBe(false);
		});

		it('createDefaultAdvancedFeature defaults enableFilterMonitoring to false', () => {
			expect(createDefaultAdvancedFeature().settings.enableFilterMonitoring).toBe(false);
		});

		it('isPersistCleaningStateEnabled returns true when advanced feature enabled and enablePersistCleaningState = true', () => {
			config.advancedFeature = {
				enableAdvancedFeature: true,
				settings: { ...createDefaultAdvancedFeature().settings, enablePersistCleaningState: true },
			};
			manager = PlatformConfigManager.create(config, mockLogger);
			expect(manager.isPersistCleaningStateEnabled).toBe(true);
		});

		it('isPersistCleaningStateEnabled returns false when advanced feature disabled', () => {
			config.advancedFeature = {
				enableAdvancedFeature: false,
				settings: { ...createDefaultAdvancedFeature().settings, enablePersistCleaningState: true },
			};
			manager = PlatformConfigManager.create(config, mockLogger);
			expect(manager.isPersistCleaningStateEnabled).toBe(false);
		});

		it('isPersistCleaningStateEnabled returns false when enablePersistCleaningState = false', () => {
			config.advancedFeature = {
				enableAdvancedFeature: true,
				settings: { ...createDefaultAdvancedFeature().settings, enablePersistCleaningState: false },
			};
			manager = PlatformConfigManager.create(config, mockLogger);
			expect(manager.isPersistCleaningStateEnabled).toBe(false);
		});

		it('isPersistCleaningStateEnabled returns false when enablePersistCleaningState is undefined', () => {
			const settings = { ...createDefaultAdvancedFeature().settings, enablePersistCleaningState: undefined };
			config.advancedFeature = { enableAdvancedFeature: true, settings };
			manager = PlatformConfigManager.create(config, mockLogger);
			expect(manager.isPersistCleaningStateEnabled).toBe(false);
		});

		it('createDefaultAdvancedFeature defaults enablePersistCleaningState to false', () => {
			expect(createDefaultAdvancedFeature().settings.enablePersistCleaningState).toBe(false);
		});
	});

	it('createDefaultAdvancedFeature defaults enableReachability to false and reachabilityDelaySeconds to 600', () => {
		const settings = createDefaultAdvancedFeature().settings;
		expect(settings.enableReachability).toBe(false);
		expect(settings.reachabilityDelaySeconds).toBe(600);
	});

	it('isReachabilityEnabled is false by default', () => {
		expect(manager.isReachabilityEnabled).toBe(false);
	});

	it('isReachabilityEnabled returns true when advanced feature enabled and enableReachability = true', () => {
		config.advancedFeature = {
			enableAdvancedFeature: true,
			settings: { ...createDefaultAdvancedFeature().settings, enableReachability: true },
		};
		manager = PlatformConfigManager.create(config, mockLogger);
		expect(manager.isReachabilityEnabled).toBe(true);
	});

	it('isReachabilityEnabled returns false when advanced feature disabled', () => {
		config.advancedFeature = {
			enableAdvancedFeature: false,
			settings: { ...createDefaultAdvancedFeature().settings, enableReachability: true },
		};
		manager = PlatformConfigManager.create(config, mockLogger);
		expect(manager.isReachabilityEnabled).toBe(false);
	});

	it('reachabilityDelayMs defaults to 600000 when reachabilityDelaySeconds is unset', () => {
		const settings = { ...createDefaultAdvancedFeature().settings, reachabilityDelaySeconds: undefined };
		config.advancedFeature = { enableAdvancedFeature: true, settings };
		manager = PlatformConfigManager.create(config, mockLogger);
		expect(manager.reachabilityDelayMs).toBe(600_000);
	});

	it('reachabilityDelayMs converts a configured value from seconds to milliseconds', () => {
		config.advancedFeature = {
			enableAdvancedFeature: true,
			settings: { ...createDefaultAdvancedFeature().settings, reachabilityDelaySeconds: 300 },
		};
		manager = PlatformConfigManager.create(config, mockLogger);
		expect(manager.reachabilityDelayMs).toBe(300_000);
	});

	it.each([
		{ configured: 30, expected: 120_000 },
		{ configured: 0, expected: 120_000 },
		{ configured: 120, expected: 120_000 },
	])('reachabilityDelayMs clamps $configured seconds to $expected ms (minimum 120s)', ({ configured, expected }) => {
		config.advancedFeature = {
			enableAdvancedFeature: true,
			settings: { ...createDefaultAdvancedFeature().settings, reachabilityDelaySeconds: configured },
		};
		manager = PlatformConfigManager.create(config, mockLogger);
		expect(manager.reachabilityDelayMs).toBe(expected);
	});

	describe('device filtering', () => {
		it('should allow device if whitelist is empty', () => {
			expect(manager.isDeviceAllowed({ duid: 'abc' })).toBe(true);
		});
		it('should allow device if whitelisted by duid', () => {
			config.pluginConfiguration.whiteList = ['abc'];
			manager = PlatformConfigManager.create(config, mockLogger);
			expect(manager.isDeviceAllowed({ duid: 'abc' })).toBe(true);
		});
		it('should deny device if duid is not in whitelist', () => {
			config.pluginConfiguration.whiteList = ['abc'];
			manager = PlatformConfigManager.create(config, mockLogger);
			expect(manager.isDeviceAllowed({ duid: 'xyz' })).toBe(false);
		});
		it('should deny device if whitelist has entries but duid is undefined', () => {
			config.pluginConfiguration.whiteList = ['abc'];
			manager = PlatformConfigManager.create(config, mockLogger);
			expect(manager.isDeviceAllowed({})).toBe(false);
		});
	});
	describe('default fallbacks', () => {
		it('should return empty string for password when not configured', () => {
			// Arrange
			Reflect.deleteProperty(config.authentication, 'password');
			manager = PlatformConfigManager.create(config, mockLogger);
			// Act & Assert
			expect(manager.password).toBe('');
		});

		it('should default authenticationMethod to Password when not configured', () => {
			// Arrange
			Object.assign(config.authentication, { authenticationMethod: undefined });
			manager = PlatformConfigManager.create(config, mockLogger);
			// Act & Assert
			expect(manager.authenticationMethod).toBe('Password');
		});

		it('should default region to US when not configured', () => {
			// Arrange
			Reflect.deleteProperty(config.authentication, 'region');
			manager = PlatformConfigManager.create(config, mockLogger);
			// Act & Assert
			expect(manager.region).toBe('US');
		});

		it('should default unregisterOnShutdown to false when not configured', () => {
			// Arrange
			Reflect.deleteProperty(config.pluginConfiguration, 'unregisterOnShutdown');
			manager = PlatformConfigManager.create(config, mockLogger);
			// Act & Assert
			expect(manager.unregisterOnShutdown).toBe(false);
		});

		it('should return false for includeDockStationStatus when advanced feature is disabled', () => {
			// Arrange
			config.advancedFeature.enableAdvancedFeature = false;
			config.advancedFeature.settings.includeDockStationStatus = true;
			manager = PlatformConfigManager.create(config, mockLogger);
			// Act & Assert
			expect(manager.includeDockStationStatus).toBe(false);
		});

		it('should default overrideMatterConfiguration to false when setting is undefined', () => {
			// Arrange
			config.advancedFeature.enableAdvancedFeature = true;
			Object.assign(config.advancedFeature.settings, { overrideMatterConfiguration: undefined });
			manager = PlatformConfigManager.create(config, mockLogger);
			// Act & Assert
			expect(manager.overrideMatterConfiguration).toBe(false);
		});

		it('should return false for isEmailNotificationEnabled when setting is undefined', () => {
			// Arrange
			config.advancedFeature.enableAdvancedFeature = true;
			Object.assign(config.advancedFeature.settings, { enableEmailNotification: undefined });
			manager = PlatformConfigManager.create(config, mockLogger);
			// Act & Assert
			expect(manager.isEmailNotificationEnabled).toBe(false);
		});

		it('should return false for isLiveMapUpdatesEnabled when setting is undefined', () => {
			// Arrange
			config.advancedFeature.enableAdvancedFeature = true;
			Object.assign(config.advancedFeature.settings, { enableLiveMapUpdates: undefined });
			manager = PlatformConfigManager.create(config, mockLogger);
			// Act & Assert
			expect(manager.isLiveMapUpdatesEnabled).toBe(false);
		});

		it('should return false for isEstimatedEndTimeEnabled when setting is undefined', () => {
			// Arrange
			config.advancedFeature.enableAdvancedFeature = true;
			Object.assign(config.advancedFeature.settings, { enableEstimatedEndTime: undefined });
			manager = PlatformConfigManager.create(config, mockLogger);
			// Act & Assert
			expect(manager.isEstimatedEndTimeEnabled).toBe(false);
		});
	});

	describe('smtpPairingWarning', () => {
		function withEmail(smtpPort: number | undefined, smtpSecure: boolean | undefined, enabled = true) {
			config.advancedFeature = {
				enableAdvancedFeature: true,
				settings: {
					...createDefaultAdvancedFeature().settings,
					enableEmailNotification: enabled,
					emailNotificationSettings: { smtpHost: 'smtp.example.com', smtpPort, smtpSecure },
				},
			};
			manager = PlatformConfigManager.create(config, mockLogger);
		}

		it.each([
			{ label: 'port 587 with TLS on', port: 587, secure: true, expected: 'port 587' },
			{ label: 'port 465 with TLS off', port: 465, secure: false, expected: 'port 465' },
			{ label: 'port 465 with TLS undefined', port: 465, secure: undefined, expected: 'port 465' },
		])('should return a warning mentioning the port when $label', ({ port, secure, expected }) => {
			// Arrange
			withEmail(port, secure);
			// Act
			const warning = manager.smtpPairingWarning;
			// Assert
			expect(warning).toContain(expected);
		});

		it.each([
			{ label: 'port 587 with TLS off', port: 587, secure: false },
			{ label: 'port 465 with TLS on', port: 465, secure: true },
			{ label: 'port undefined and TLS undefined (defaults 587/off)', port: undefined, secure: undefined },
			{ label: 'port 2525 with TLS on', port: 2525, secure: true },
		])('should return undefined when email is enabled and $label', ({ port, secure }) => {
			// Arrange
			withEmail(port, secure);
			// Act
			const warning = manager.smtpPairingWarning;
			// Assert
			expect(warning).toBeUndefined();
		});

		it('should return undefined when email is disabled even with mismatching settings', () => {
			// Arrange
			withEmail(587, true, false);
			// Act
			const warning = manager.smtpPairingWarning;
			// Assert
			expect(warning).toBeUndefined();
		});
	});

	describe('default advanced feature', () => {
		it('should not include clearStorageOnStartup in default advanced settings', () => {
			// Arrange
			// Act
			const settings = createDefaultAdvancedFeature().settings;
			// Assert
			expect(Object.hasOwn(settings, 'clearStorageOnStartup')).toBe(false);
		});

		it('should default matterProductName to Robotic Vacuum Cleaner', () => {
			// Arrange
			// Act
			const productName = createDefaultAdvancedFeature().settings.matterOverrideSettings?.matterProductName;
			// Assert
			expect(productName).toBe('Robotic Vacuum Cleaner');
		});
	});
});
