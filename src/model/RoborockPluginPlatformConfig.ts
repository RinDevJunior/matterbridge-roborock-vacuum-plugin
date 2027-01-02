import { PlatformConfig } from 'matterbridge';

export interface SettingsSections {
	devices: DevicesConfiguration;
	homeApp: HomeAppConfiguration;
	cleanModes: CleanModesConfiguration;
	deviceNaming: DeviceNamingConfiguration;
	email: EmailConfiguration;
	advanced: AdvancedConfiguration;
	troubleshooting: TroubleshootingConfiguration;
}

export type RoborockPluginPlatformConfig = PlatformConfig &
	SettingsSections & {
		authentication: AuthenticationConfiguration;
		configVersion?: number;
		/** Set once the old sections hold a copy of the current settings, for downgrades. */
		oldSettingsCopied?: boolean;
		/** @deprecated old layout, read only by migration */
		pluginConfiguration?: Record<string, unknown>;
		/** @deprecated old layout, read only by migration */
		advancedFeature?: LegacyAdvancedFeatureConfiguration;
	};

/** @deprecated old layout, read only by migration */
export interface LegacyAdvancedFeatureConfiguration {
	enableAdvancedFeature?: boolean;
	settings?: Record<string, unknown> & { clearStorageOnStartup?: boolean };
}

export interface DevicesConfiguration {
	whiteList: string[];
	enableServerMode: boolean;
}

export interface HomeAppConfiguration {
	showRoutinesAsRoom: boolean;
	enableMultipleMap: boolean;
	useVacationModeToSendVacuumToDock: boolean;
	includeVacuumErrorStatus: boolean;
	includeDockStationStatus: boolean;
	enableFilterMonitoring: boolean;
}

export interface CleanModesConfiguration extends CleanModeSettings {
	forceRunAtDefault: boolean;
	enableCleanModeMapping: boolean;
}

export interface DeviceNamingConfiguration extends MatterOverrideSettings {
	overrideMatterConfiguration: boolean;
}

export interface EmailConfiguration extends EmailNotificationSettings {
	enableEmailNotification: boolean;
}

export interface AdvancedConfiguration {
	refreshInterval: number;
	enableLiveMapUpdates: boolean;
	enableReachability: boolean;
	reachabilityDelaySeconds: number;
	enableEstimatedEndTime: boolean;
	enablePersistCleaningState: boolean;
	enableStatusPage: boolean;
}

export interface TroubleshootingConfiguration {
	debug: boolean;
	sanitizeSensitiveLogs: boolean;
	unregisterOnShutdown: boolean;
	clearStorage?: boolean;
}

export interface AuthenticationConfiguration {
	username: string;
	region: 'AUTO' | 'US' | 'EU' | 'CN' | 'RU';
	/** @deprecated read only for migration */
	forceAuthentication?: boolean;
	authenticationMethod: 'VerificationCode' | 'Password';
	reLogin?: boolean;
	sendVerificationCode?: boolean;
	verifyCode?: boolean;
	verificationCode?: string;
	password?: string;
	passwordLogin?: boolean;
}

export interface EmailNotificationSettings {
	smtpProvider?: 'gmail' | 'icloud' | 'other';
	smtpHost?: string;
	smtpPort?: number;
	smtpSecure?: boolean;
	smtpUser?: string;
	smtpPassword?: string;
	recipient?: string;
	sendTestEmail?: boolean;
}

export interface DeviceProductNameOverride {
	serialNumber: string;
	productName: string;
}

export interface MatterOverrideSettings {
	matterVendorName: string;
	matterVendorId: number;
	matterProductName: string;
	matterProductId: number;
	deviceProductNames?: DeviceProductNameOverride[];
}

export interface CleanModeSettings {
	vacuuming: VacuumingCleanModeSetting;
	mopping: MoppingCleanModeSetting;
	vacmop: VacMopCleanModeSetting;
}

interface VacuumingCleanModeSetting {
	fanMode: string;
	mopRouteMode: string;
}

interface MoppingCleanModeSetting {
	waterFlowMode: string;
	mopRouteMode: string;
	distanceOff: number;
}

interface VacMopCleanModeSetting {
	fanMode: string;
	waterFlowMode: string;
	mopRouteMode: string;
	distanceOff: number;
}

export function createDefaultSettingsSections(): SettingsSections {
	return {
		devices: {
			whiteList: [],
			enableServerMode: false,
		},
		homeApp: {
			showRoutinesAsRoom: false,
			enableMultipleMap: false,
			useVacationModeToSendVacuumToDock: false,
			includeVacuumErrorStatus: false,
			includeDockStationStatus: false,
			enableFilterMonitoring: false,
		},
		cleanModes: {
			forceRunAtDefault: false,
			enableCleanModeMapping: false,
			...createDefaultCleanModeSettings(),
		},
		deviceNaming: {
			overrideMatterConfiguration: false,
			matterVendorName: 'Matterbridge',
			matterVendorId: 65521,
			matterProductName: 'Robotic Vacuum Cleaner',
			matterProductId: 32768,
			deviceProductNames: [],
		},
		email: {
			enableEmailNotification: false,
		},
		advanced: {
			refreshInterval: 60,
			enableLiveMapUpdates: false,
			enableReachability: false,
			reachabilityDelaySeconds: 600,
			enableEstimatedEndTime: false,
			enablePersistCleaningState: false,
			enableStatusPage: false,
		},
		troubleshooting: {
			debug: false,
			sanitizeSensitiveLogs: true,
			unregisterOnShutdown: false,
		},
	};
}

export function createDefaultCleanModeSettings(): CleanModeSettings {
	return {
		vacuuming: {
			fanMode: 'Balanced',
			mopRouteMode: 'Standard',
		},
		mopping: {
			waterFlowMode: 'Medium',
			mopRouteMode: 'Standard',
			distanceOff: 25,
		},
		vacmop: {
			fanMode: 'Balanced',
			waterFlowMode: 'Medium',
			mopRouteMode: 'Standard',
			distanceOff: 25,
		},
	};
}
