import type { AnsiLogger } from 'matterbridge/logger';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
	AuthenticationConfiguration,
	createDefaultSettingsSections,
	RoborockPluginPlatformConfig,
} from '../../model/RoborockPluginPlatformConfig.js';
import { PlatformConfigManager } from '../../platform/platformConfigManager.js';
import { asPartial, asType, createMockLogger } from '../helpers/testUtils.js';

function createMockConfig(overrides: Partial<RoborockPluginPlatformConfig> = {}): RoborockPluginPlatformConfig {
	return asType<RoborockPluginPlatformConfig>({
		authentication: {
			username: 'testuser',
			region: 'US',
			authenticationMethod: 'Password',
			password: 'pass',
		},
		...createDefaultSettingsSections(),
		...overrides,
	});
}

/** Every on/off getter, with the section and key it reads. */
const SWITCH_GETTERS = [
	['isServerModeEnabled', 'devices', 'enableServerMode'],
	['isMultipleMapEnabled', 'homeApp', 'enableMultipleMap'],
	['showRoutinesAsRoom', 'homeApp', 'showRoutinesAsRoom'],
	['useVacationModeToSendVacuumToDock', 'homeApp', 'useVacationModeToSendVacuumToDock'],
	['includeVacuumErrorStatus', 'homeApp', 'includeVacuumErrorStatus'],
	['includeDockStationStatus', 'homeApp', 'includeDockStationStatus'],
	['isFilterMonitoringEnabled', 'homeApp', 'enableFilterMonitoring'],
	['forceRunAtDefault', 'cleanModes', 'forceRunAtDefault'],
	['isCustomCleanModeMappingEnabled', 'cleanModes', 'enableCleanModeMapping'],
	['overrideMatterConfiguration', 'deviceNaming', 'overrideMatterConfiguration'],
	['isEmailNotificationEnabled', 'email', 'enableEmailNotification'],
	['isLiveMapUpdatesEnabled', 'advanced', 'enableLiveMapUpdates'],
	['isReachabilityEnabled', 'advanced', 'enableReachability'],
	['isEstimatedEndTimeEnabled', 'advanced', 'enableEstimatedEndTime'],
	['isPersistCleaningStateEnabled', 'advanced', 'enablePersistCleaningState'],
	['unregisterOnShutdown', 'troubleshooting', 'unregisterOnShutdown'],
] as const;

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

		it('should return false when username is missing', () => {
			// Arrange
			config.authentication.username = '';
			manager = PlatformConfigManager.create(config, mockLogger);
			// Act
			const result = manager.validateConfig();
			// Assert
			expect(result).toBe(false);
		});
	});

	describe('validateAuthentication', () => {
		it('should return true for valid password auth', () => {
			expect(manager.validateAuthentication()).toBe(true);
		});

		it('should return false and log error when authentication is missing', () => {
			// Arrange
			config = asPartial<RoborockPluginPlatformConfig>({ ...config, authentication: undefined });
			manager = PlatformConfigManager.create(config, mockLogger);
			// Act
			const result = manager.validateAuthentication();
			// Assert
			expect(result).toBe(false);
			expect(mockLogger.error).toHaveBeenCalledWith(
				'Platform config validation failed: "authentication" object is required',
			);
		});

		it('should return false and log info when password is missing', () => {
			// Arrange
			config.authentication = asPartial<AuthenticationConfiguration>({ authenticationMethod: 'Password' });
			manager = PlatformConfigManager.create(config, mockLogger);
			// Act
			const result = manager.validateAuthentication();
			// Assert
			expect(result).toBe(false);
			expect(mockLogger.info).toHaveBeenCalledWith('Platform config validation: password not provided');
		});

		it('should return false and log info when verificationCode is missing for VerificationCode method', () => {
			// Arrange
			config.authentication = asPartial<AuthenticationConfiguration>({ authenticationMethod: 'VerificationCode' });
			manager = PlatformConfigManager.create(config, mockLogger);
			// Act
			const result = manager.validateAuthentication();
			// Assert
			expect(result).toBe(false);
			expect(mockLogger.info).toHaveBeenCalledWith('Platform config validation: verification code not provided');
		});

		it('should return true when verificationCode is present for VerificationCode method', () => {
			// Arrange
			config.authentication = asPartial<AuthenticationConfiguration>({
				authenticationMethod: 'VerificationCode',
				verificationCode: '1234',
			});
			manager = PlatformConfigManager.create(config, mockLogger);
			// Act
			const result = manager.validateAuthentication();
			// Assert
			expect(result).toBe(true);
		});
	});

	describe('authentication getters', () => {
		it('should return username, password, verificationCode and authenticationMethod', () => {
			expect(manager.username).toBe('testuser');
			expect(manager.password).toBe('pass');
			expect(manager.verificationCode).toBe('');
			expect(manager.authenticationMethod).toBe('Password');
		});

		it('should return the username without surrounding spaces', () => {
			// Arrange
			config.authentication.username = '  a@b.c ';
			manager = PlatformConfigManager.create(config, mockLogger);
			// Act
			const username = manager.username;
			// Assert
			expect(username).toBe('a@b.c');
		});

		it('should return an empty string for username when not configured', () => {
			// Arrange
			Reflect.deleteProperty(config.authentication, 'username');
			manager = PlatformConfigManager.create(config, mockLogger);
			// Act
			const username = manager.username;
			// Assert
			expect(username).toBe('');
		});

		it('should return empty string for password when not configured', () => {
			// Arrange
			Reflect.deleteProperty(config.authentication, 'password');
			manager = PlatformConfigManager.create(config, mockLogger);
			// Act
			const password = manager.password;
			// Assert
			expect(password).toBe('');
		});

		it('should default region to US when not configured', () => {
			// Arrange
			Reflect.deleteProperty(config.authentication, 'region');
			manager = PlatformConfigManager.create(config, mockLogger);
			// Act
			const region = manager.region;
			// Assert
			expect(region).toBe('US');
		});

		it('should return the configured non-US region', () => {
			// Arrange
			config.authentication.region = 'EU';
			manager = PlatformConfigManager.create(config, mockLogger);
			// Act
			const region = manager.region;
			// Assert
			expect(region).toBe('EU');
		});

		it('should default authenticationMethod to Password when undefined', () => {
			// Arrange
			Reflect.deleteProperty(config.authentication, 'authenticationMethod');
			manager = PlatformConfigManager.create(config, mockLogger);
			// Act
			const method = manager.authenticationMethod;
			// Assert
			expect(method).toBe('Password');
		});
	});

	describe('switch getters', () => {
		it.each(SWITCH_GETTERS)('should return true for %s when its setting is true', (getter, section, key) => {
			// Arrange
			const base = createDefaultSettingsSections();
			const configured = createMockConfig(
				asType<Partial<RoborockPluginPlatformConfig>>({ [section]: { ...base[section], [key]: true } }),
			);
			manager = PlatformConfigManager.create(configured, mockLogger);
			// Act
			const value = manager[getter];
			// Assert
			expect(value).toBe(true);
		});

		it.each(SWITCH_GETTERS)('should return false for %s when its setting is missing', (getter, section) => {
			// Arrange
			const empty = createMockConfig(asType<Partial<RoborockPluginPlatformConfig>>({ [section]: {} }));
			manager = PlatformConfigManager.create(empty, mockLogger);
			// Act
			const value = manager[getter];
			// Assert
			expect(value).toBe(false);
		});
	});

	describe('constructor defaults', () => {
		it('should create every section with defaults when the config only has authentication', () => {
			// Arrange
			const bare = asType<RoborockPluginPlatformConfig>({
				authentication: { username: 'user', region: 'US', authenticationMethod: 'Password', password: 'pw' },
			});
			// Act
			const created = PlatformConfigManager.create(bare, mockLogger).rawConfig;
			// Assert
			expect(created.devices).toEqual(createDefaultSettingsSections().devices);
			expect(created.homeApp).toEqual(createDefaultSettingsSections().homeApp);
			expect(created.cleanModes.enableCleanModeMapping).toBe(false);
			expect(created.deviceNaming.matterProductName).toBe('Robotic Vacuum Cleaner');
			expect(created.email.enableEmailNotification).toBe(false);
			expect(created.advanced.refreshInterval).toBe(60);
			expect(created.troubleshooting.sanitizeSensitiveLogs).toBe(true);
		});

		it('should clamp a refresh interval below 30 to 30 and warn', () => {
			// Arrange
			config.advanced.refreshInterval = 5;
			// Act
			manager = PlatformConfigManager.create(config, mockLogger);
			// Assert
			expect(manager.refreshInterval).toBe(30);
			expect(mockLogger.warn).toHaveBeenCalled();
		});

		it('should return the default refresh interval when advanced.refreshInterval is undefined', () => {
			// Arrange
			Reflect.deleteProperty(config.advanced, 'refreshInterval');
			manager = PlatformConfigManager.create(config, mockLogger);
			// Act
			const interval = manager.refreshInterval;
			// Assert
			expect(interval).toBe(60);
		});
	});

	describe('whiteList and device filtering', () => {
		it('should return the whiteList entries and hasWhiteListConfig true when populated', () => {
			// Arrange
			config.devices.whiteList = ['device-1', 'device-2'];
			manager = PlatformConfigManager.create(config, mockLogger);
			// Act & Assert
			expect(manager.whiteList).toEqual(['device-1', 'device-2']);
			expect(manager.hasWhiteListConfig).toBe(true);
		});

		it('should return hasWhiteListConfig false when whiteList is empty', () => {
			expect(manager.hasWhiteListConfig).toBe(false);
		});

		it('should allow only devices in the whiteList when it is set', () => {
			// Arrange
			config.devices.whiteList = ['abc'];
			manager = PlatformConfigManager.create(config, mockLogger);
			// Act & Assert
			expect(manager.isDeviceAllowed({ duid: 'abc' })).toBe(true);
			expect(manager.isDeviceAllowed({ duid: 'other' })).toBe(false);
		});

		it('should allow every device when the whiteList is empty', () => {
			expect(manager.isDeviceAllowed({ duid: 'anything' })).toBe(true);
		});

		it('should reject a device without a duid when the whiteList is set', () => {
			// Arrange
			config.devices.whiteList = ['abc'];
			manager = PlatformConfigManager.create(config, mockLogger);
			// Act & Assert
			expect(manager.isDeviceAllowed({})).toBe(false);
		});

		it('should allow a device when its serialNumber matches a whiteList entry', () => {
			// Arrange
			config.devices.whiteList = ['sn-1'];
			manager = PlatformConfigManager.create(config, mockLogger);
			// Act
			const allowed = manager.isDeviceAllowed({ duid: 'duid-1', serialNumber: 'sn-1' });
			// Assert
			expect(allowed).toBe(true);
		});

		it('should allow a device when its duid matches a whiteList entry saved by an older selection', () => {
			// Arrange
			config.devices.whiteList = ['duid-1'];
			manager = PlatformConfigManager.create(config, mockLogger);
			// Act
			const allowed = manager.isDeviceAllowed({ duid: 'duid-1', serialNumber: 'sn-1' });
			// Assert
			expect(allowed).toBe(true);
		});

		it('should reject a device when neither its serialNumber nor its duid matches a whiteList entry', () => {
			// Arrange
			config.devices.whiteList = ['other-id'];
			manager = PlatformConfigManager.create(config, mockLogger);
			// Act
			const allowed = manager.isDeviceAllowed({ duid: 'duid-1', serialNumber: 'sn-1' });
			// Assert
			expect(allowed).toBe(false);
		});

		it('should never match an empty whiteList entry against a device with empty ids', () => {
			// Arrange
			config.devices.whiteList = [''];
			manager = PlatformConfigManager.create(config, mockLogger);
			// Act
			const allowed = manager.isDeviceAllowed({ duid: '', serialNumber: '' });
			// Assert
			expect(allowed).toBe(false);
		});
	});

	describe('cleanModeSettings', () => {
		it('should return defaults when mapping is off even if values are saved', () => {
			// Arrange
			config.cleanModes.vacuuming.fanMode = 'Max';
			manager = PlatformConfigManager.create(config, mockLogger);
			// Act
			const settings = manager.cleanModeSettings;
			// Assert
			expect(settings.vacuuming.fanMode).toBe('Balanced');
		});

		it('should fill a partial section from defaults when mapping is on', () => {
			// Arrange
			config.cleanModes.enableCleanModeMapping = true;
			config.cleanModes.mopping = asPartial<RoborockPluginPlatformConfig['cleanModes']['mopping']>({
				waterFlowMode: 'High',
			});
			manager = PlatformConfigManager.create(config, mockLogger);
			// Act
			const settings = manager.cleanModeSettings;
			// Assert
			expect(settings.mopping).toEqual({ waterFlowMode: 'High', mopRouteMode: 'Standard', distanceOff: 25 });
			expect(settings.vacuuming.fanMode).toBe('Balanced');
		});
	});

	describe('matterOverrideSettings', () => {
		it('should return defaults when override is off even if values are saved', () => {
			// Arrange
			config.deviceNaming.matterVendorName = 'Saved Vendor';
			manager = PlatformConfigManager.create(config, mockLogger);
			// Act
			const settings = manager.matterOverrideSettings;
			// Assert
			expect(settings.matterVendorName).toBe('Matterbridge');
			expect(settings.matterVendorId).toBe(65521);
		});

		it('should fall back per field when override is on and a field is missing', () => {
			// Arrange
			config.deviceNaming.overrideMatterConfiguration = true;
			Reflect.deleteProperty(config.deviceNaming, 'matterProductName');
			config.deviceNaming.matterVendorName = 'Acme';
			manager = PlatformConfigManager.create(config, mockLogger);
			// Act
			const settings = manager.matterOverrideSettings;
			// Assert
			expect(settings.matterVendorName).toBe('Acme');
			expect(settings.matterProductName).toBe('Robotic Vacuum Cleaner');
			expect(settings.deviceProductNames).toEqual([]);
		});
	});

	describe('device product names', () => {
		it('should return undefined from getProductNameForDevice when override is off', () => {
			// Arrange
			config.deviceNaming.deviceProductNames = [{ serialNumber: 'SN1', productName: 'Kitchen' }];
			manager = PlatformConfigManager.create(config, mockLogger);
			// Act
			const name = manager.getProductNameForDevice('SN1');
			// Assert
			expect(name).toBeUndefined();
		});

		it('should return the saved name from getProductNameForDevice when override is on', () => {
			// Arrange
			config.deviceNaming.overrideMatterConfiguration = true;
			config.deviceNaming.deviceProductNames = [{ serialNumber: 'SN1', productName: 'Kitchen' }];
			manager = PlatformConfigManager.create(config, mockLogger);
			// Act
			const name = manager.getProductNameForDevice('SN1');
			// Assert
			expect(name).toBe('Kitchen');
		});

		it('should write a new entry into config.deviceNaming.deviceProductNames when override is on', () => {
			// Arrange
			config.deviceNaming.overrideMatterConfiguration = true;
			config.deviceNaming.deviceProductNames = [];
			manager = PlatformConfigManager.create(config, mockLogger);
			// Act
			const added = manager.ensureDeviceProductNameEntry('SN2', 'Robotic Vacuum Cleaner');
			// Assert
			expect(added).toBe(true);
			expect(config.deviceNaming.deviceProductNames).toEqual([
				{ serialNumber: 'SN2', productName: 'Robotic Vacuum Cleaner' },
			]);
		});

		it('should not add a duplicate entry for the same serial number', () => {
			// Arrange
			config.deviceNaming.overrideMatterConfiguration = true;
			config.deviceNaming.deviceProductNames = [{ serialNumber: 'SN2', productName: 'Kitchen' }];
			manager = PlatformConfigManager.create(config, mockLogger);
			// Act
			const added = manager.ensureDeviceProductNameEntry('SN2', 'Robotic Vacuum Cleaner');
			// Assert
			expect(added).toBe(false);
			expect(config.deviceNaming.deviceProductNames).toHaveLength(1);
		});

		it('should return false and write nothing from ensureDeviceProductNameEntry when override is off', () => {
			// Arrange
			config.deviceNaming.deviceProductNames = [];
			manager = PlatformConfigManager.create(config, mockLogger);
			// Act
			const added = manager.ensureDeviceProductNameEntry('SN3', 'Robotic Vacuum Cleaner');
			// Assert
			expect(added).toBe(false);
			expect(config.deviceNaming.deviceProductNames).toEqual([]);
		});
	});

	describe('email notification', () => {
		it('should return undefined from emailNotificationSettings when email is off', () => {
			// Arrange
			config.email = { enableEmailNotification: false, smtpHost: 'smtp.example.com' };
			manager = PlatformConfigManager.create(config, mockLogger);
			// Act & Assert
			expect(manager.emailNotificationSettings).toBeUndefined();
		});

		it('should return the email section from emailNotificationSettings when email is on', () => {
			// Arrange
			config.email = { enableEmailNotification: true, smtpHost: 'smtp.example.com', smtpPort: 465 };
			manager = PlatformConfigManager.create(config, mockLogger);
			// Act
			const settings = manager.emailNotificationSettings;
			// Assert
			expect(settings).toBe(config.email);
		});

		it.each([
			{ provider: 'gmail' as const, host: 'smtp.gmail.com' },
			{ provider: 'icloud' as const, host: 'smtp.mail.me.com' },
		])(
			'should return the $provider preset host, port and TLS and keep the typed credentials when stale values are saved',
			({ provider, host }) => {
				// Arrange
				const stored = {
					enableEmailNotification: true,
					smtpProvider: provider,
					smtpHost: 'old.example.com',
					smtpPort: 465,
					smtpSecure: true,
					smtpUser: 'user@example.com',
					smtpPassword: 'pw',
					recipient: 'to@example.com',
				};
				config.email = { ...stored };
				manager = PlatformConfigManager.create(config, mockLogger);
				// Act
				const settings = manager.emailNotificationSettings;
				// Assert
				expect(settings).toEqual({ ...stored, smtpHost: host, smtpPort: 587, smtpSecure: false });
				expect(config.email).toEqual(stored);
			},
		);

		it('should return the same email object when the provider is other', () => {
			// Arrange
			config.email = {
				enableEmailNotification: true,
				smtpProvider: 'other',
				smtpHost: 'typed.example.com',
				smtpPort: 2525,
			};
			manager = PlatformConfigManager.create(config, mockLogger);
			// Act
			const settings = manager.emailNotificationSettings;
			// Assert
			expect(settings).toBe(config.email);
		});
	});

	describe('smtpPairingWarning', () => {
		it.each([
			{ label: 'port 587 with TLS on', port: 587, secure: true },
			{ label: 'port 465 with TLS off', port: 465, secure: false },
		])('should return no pairing warning for gmail when stored values are $label', ({ port, secure }) => {
			// Arrange
			config.email = {
				enableEmailNotification: true,
				smtpProvider: 'gmail',
				smtpHost: 'old.example.com',
				smtpPort: port,
				smtpSecure: secure,
			};
			manager = PlatformConfigManager.create(config, mockLogger);
			// Act
			const warning = manager.smtpPairingWarning;
			// Assert
			expect(warning).toBeUndefined();
		});

		function withEmail(smtpPort: number | undefined, smtpSecure: boolean | undefined, enabled = true): void {
			config.email = {
				enableEmailNotification: enabled,
				smtpHost: 'smtp.example.com',
				smtpPort,
				smtpSecure,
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

	describe('reachability', () => {
		it('should report every experimental switch off and a 600 second delay on factory defaults', () => {
			// Arrange
			const defaults = PlatformConfigManager.create(createMockConfig(), mockLogger);
			// Act & Assert
			expect(defaults.isLiveMapUpdatesEnabled).toBe(false);
			expect(defaults.isReachabilityEnabled).toBe(false);
			expect(defaults.isEstimatedEndTimeEnabled).toBe(false);
			expect(defaults.isPersistCleaningStateEnabled).toBe(false);
			expect(defaults.isCustomCleanModeMappingEnabled).toBe(false);
			expect(defaults.forceRunAtDefault).toBe(false);
			expect(defaults.rawConfig.advanced.reachabilityDelaySeconds).toBe(600);
			expect(defaults.reachabilityDelayMs).toBe(600_000);
		});

		it('should return 600000 ms for reachabilityDelayMs by default', () => {
			expect(manager.reachabilityDelayMs).toBe(600_000);
		});

		it('should raise reachabilityDelayMs to the 120 second minimum', () => {
			// Arrange
			config.advanced.reachabilityDelaySeconds = 30;
			manager = PlatformConfigManager.create(config, mockLogger);
			// Act & Assert
			expect(manager.reachabilityDelayMs).toBe(120_000);
		});
	});

	describe('troubleshooting', () => {
		it('should default unregisterOnShutdown to false when not configured', () => {
			// Arrange
			config.troubleshooting = asPartial<RoborockPluginPlatformConfig['troubleshooting']>({});
			manager = PlatformConfigManager.create(config, mockLogger);
			// Act & Assert
			expect(manager.unregisterOnShutdown).toBe(false);
		});
	});

	describe('default section values', () => {
		it('should default matterProductName to Robotic Vacuum Cleaner', () => {
			expect(createDefaultSettingsSections().deviceNaming.matterProductName).toBe('Robotic Vacuum Cleaner');
		});

		it('should not contain a master switch or advancedFeature in the default sections', () => {
			const serialized = JSON.stringify(createDefaultSettingsSections());
			expect(serialized).not.toContain('enableAdvancedFeature');
			expect(serialized).not.toContain('advancedFeature');
		});
	});
});
