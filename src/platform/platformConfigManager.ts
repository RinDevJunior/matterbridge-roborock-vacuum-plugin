/**
 * Platform configuration manager.
 * Provides validation, defaults, and device allow/deny checks using whiteList/blackList.
 */

import type { AnsiLogger } from 'matterbridge/logger';

import { DEFAULT_REFRESH_INTERVAL_SECONDS, SMTP_PROVIDER_PRESETS } from '../constants/index.js';
import {
	CleanModeSettings,
	createDefaultCleanModeSettings,
	createDefaultSettingsSections,
	EmailNotificationSettings,
	MatterOverrideSettings,
	RoborockPluginPlatformConfig,
} from '../model/RoborockPluginPlatformConfig.js';
import { normalizeSettings } from './settingsNormalizer.js';

/**
 * Manages platform configuration with validation and defaults.
 */
export class PlatformConfigManager {
	private constructor(
		private readonly config: RoborockPluginPlatformConfig,
		private readonly log: AnsiLogger,
	) {
		const defaults = createDefaultSettingsSections();
		this.config.devices ??= defaults.devices;
		this.config.devices.whiteList ??= [];
		this.config.homeApp ??= defaults.homeApp;
		this.config.cleanModes ??= defaults.cleanModes;
		this.config.deviceNaming ??= defaults.deviceNaming;
		this.config.email ??= defaults.email;
		this.config.advanced ??= defaults.advanced;
		this.config.troubleshooting ??= defaults.troubleshooting;
		this.config.troubleshooting.sanitizeSensitiveLogs ??= true;
		normalizeSettings(this.config, this.log);
	}

	/**
	 * Create a PlatformConfigManager with defaults applied.
	 */
	public static create(config: RoborockPluginPlatformConfig, log: AnsiLogger): PlatformConfigManager {
		return new PlatformConfigManager(config, log);
	}

	public validateConfig(): boolean {
		if (!this.config.authentication.username || typeof this.config.authentication.username !== 'string') {
			return false;
		}
		return true;
	}

	/**
	 * Validate authentication configuration.
	 * Returns true if authentication can proceed.
	 */
	public validateAuthentication(): boolean {
		const auth = this.config.authentication;
		if (!auth || typeof auth !== 'object') {
			this.log.error('Platform config validation failed: "authentication" object is required');
			return false;
		}

		const method = auth.authenticationMethod;
		if (method === 'VerificationCode') {
			if (!auth.verificationCode) {
				this.log.info('Platform config validation: verification code not provided');
				return false;
			}
		} else {
			if (!auth.password) {
				this.log.info('Platform config validation: password not provided');
				return false;
			}
		}

		return true;
	}

	// ─── Authentication Configuration ─────────────────────────────────────────────

	public get username(): string {
		return this.config.authentication.username?.trim() ?? '';
	}

	public get password(): string {
		return this.config.authentication.password ?? '';
	}

	public get verificationCode(): string {
		return this.config.authentication.verificationCode ?? '';
	}

	public get authenticationMethod(): 'VerificationCode' | 'Password' {
		return this.config.authentication.authenticationMethod ?? 'Password';
	}

	public get region(): string {
		const configRegion = this.config.authentication.region;
		return configRegion?.toUpperCase() ?? 'US';
	}

	public get rawConfig(): RoborockPluginPlatformConfig {
		return this.config;
	}

	// ─── Devices ───────────────────────────────────────────────────────────────────

	public get hasWhiteListConfig(): boolean {
		return (this.config.devices.whiteList ?? []).length > 0;
	}

	public get whiteList(): string[] {
		return this.config.devices.whiteList ?? [];
	}

	public get isServerModeEnabled(): boolean {
		return this.config.devices.enableServerMode ?? false;
	}

	// ─── Home App ──────────────────────────────────────────────────────────────────

	public get showRoutinesAsRoom(): boolean {
		return this.config.homeApp.showRoutinesAsRoom ?? false;
	}

	public get isMultipleMapEnabled(): boolean {
		return this.config.homeApp.enableMultipleMap ?? false;
	}

	public get useVacationModeToSendVacuumToDock(): boolean {
		return this.config.homeApp.useVacationModeToSendVacuumToDock ?? false;
	}

	public get includeVacuumErrorStatus(): boolean {
		return this.config.homeApp.includeVacuumErrorStatus ?? false;
	}

	public get includeDockStationStatus(): boolean {
		return this.config.homeApp.includeDockStationStatus ?? false;
	}

	public get isFilterMonitoringEnabled(): boolean {
		return this.config.homeApp.enableFilterMonitoring ?? false;
	}

	// ─── Clean Modes ───────────────────────────────────────────────────────────────

	public get forceRunAtDefault(): boolean {
		return this.config.cleanModes.forceRunAtDefault ?? false;
	}

	public get isCustomCleanModeMappingEnabled(): boolean {
		return this.config.cleanModes.enableCleanModeMapping ?? false;
	}

	public get cleanModeSettings(): CleanModeSettings {
		const defaults = createDefaultCleanModeSettings();
		if (!this.isCustomCleanModeMappingEnabled) return defaults;
		const { vacuuming, mopping, vacmop } = this.config.cleanModes;
		return {
			vacuuming: { ...defaults.vacuuming, ...vacuuming },
			mopping: { ...defaults.mopping, ...mopping },
			vacmop: { ...defaults.vacmop, ...vacmop },
		};
	}

	// ─── Device Naming ─────────────────────────────────────────────────────────────

	public get overrideMatterConfiguration(): boolean {
		return this.config.deviceNaming.overrideMatterConfiguration ?? false;
	}

	public get matterOverrideSettings(): MatterOverrideSettings {
		const defaults = createDefaultSettingsSections().deviceNaming;
		const source = this.overrideMatterConfiguration ? this.config.deviceNaming : defaults;
		return {
			matterVendorName: source.matterVendorName ?? defaults.matterVendorName,
			matterVendorId: source.matterVendorId ?? defaults.matterVendorId,
			matterProductName: source.matterProductName ?? defaults.matterProductName,
			matterProductId: source.matterProductId ?? defaults.matterProductId,
			deviceProductNames: source.deviceProductNames ?? [],
		};
	}

	public getProductNameForDevice(serialNumber: string): string | undefined {
		if (!this.overrideMatterConfiguration) {
			return undefined;
		}
		const deviceProductNames = this.config.deviceNaming.deviceProductNames ?? [];
		return deviceProductNames.find((d) => d.serialNumber === serialNumber)?.productName;
	}

	public ensureDeviceProductNameEntry(serialNumber: string, defaultProductName: string): boolean {
		if (!this.overrideMatterConfiguration) {
			return false;
		}
		const naming = this.config.deviceNaming;
		naming.deviceProductNames ??= [];
		if (naming.deviceProductNames.some((d) => d.serialNumber === serialNumber)) return false;

		naming.deviceProductNames.push({ serialNumber, productName: defaultProductName });
		return true;
	}

	// ─── Advanced ──────────────────────────────────────────────────────────────────

	public get refreshInterval(): number {
		return this.config.advanced.refreshInterval ?? DEFAULT_REFRESH_INTERVAL_SECONDS;
	}

	public get isLiveMapUpdatesEnabled(): boolean {
		return this.config.advanced.enableLiveMapUpdates ?? false;
	}

	public get isEstimatedEndTimeEnabled(): boolean {
		return this.config.advanced.enableEstimatedEndTime ?? false;
	}

	public get isPersistCleaningStateEnabled(): boolean {
		return this.config.advanced.enablePersistCleaningState ?? false;
	}

	public get isReachabilityEnabled(): boolean {
		return this.config.advanced.enableReachability ?? false;
	}

	public get reachabilityDelayMs(): number {
		return Math.max(120, this.config.advanced.reachabilityDelaySeconds ?? 600) * 1000;
	}

	// ─── Troubleshooting ───────────────────────────────────────────────────────────

	public get unregisterOnShutdown(): boolean {
		return this.config.troubleshooting.unregisterOnShutdown ?? false;
	}

	// ─── Email Notifications ───────────────────────────────────────────────────────

	public get isEmailNotificationEnabled(): boolean {
		return this.config.email.enableEmailNotification ?? false;
	}

	public get emailNotificationSettings(): EmailNotificationSettings | undefined {
		if (!this.isEmailNotificationEnabled) return undefined;
		const settings = this.config.email;
		const preset = SMTP_PROVIDER_PRESETS.get(settings.smtpProvider ?? 'other');
		return preset ? { ...settings, ...preset } : settings;
	}

	public get smtpPairingWarning(): string | undefined {
		const settings = this.emailNotificationSettings;
		if (!settings) return undefined;
		const port = settings.smtpPort ?? 587;
		const secure = settings.smtpSecure ?? false;
		if (port === 587 && secure) {
			return 'Email notification: SMTP port 587 normally needs "Use TLS" turned OFF (it upgrades to TLS by itself). With TLS on, sending will probably fail.';
		}
		if (port === 465 && !secure) {
			return 'Email notification: SMTP port 465 needs "Use TLS" turned ON. With TLS off, sending will probably fail.';
		}
		return undefined;
	}

	// ─── Device Filtering ───────────────────────────────────────────────────────

	public isDeviceAllowed(device: { duid?: string; serialNumber?: string }): boolean {
		if (this.hasWhiteListConfig) {
			// The picker saves serial numbers; older selections hold DUIDs
			return this.config.devices.whiteList.some(
				(entry) => entry !== '' && (entry === device.serialNumber || entry === device.duid),
			);
		}
		return true;
	}
}
