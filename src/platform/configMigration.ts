import { isDeepStrictEqual } from 'node:util';

import type { AnsiLogger } from 'matterbridge/logger';

import { createDefaultSettingsSections, RoborockPluginPlatformConfig } from '../model/RoborockPluginPlatformConfig.js';
import { LegacySwitchMigrationResult, migrateLegacySwitches } from './legacySwitchMigration.js';

export type ConfigMigrationResult = LegacySwitchMigrationResult;

export type ConfigMigrationStep = (config: RoborockPluginPlatformConfig, log: AnsiLogger) => ConfigMigrationResult;

/** `[fromPath, toPath]` as dotted paths; add `'secret'` for a password or other secret. */
export type SettingMove = readonly [from: string, to: string, kind?: 'secret'];

/** The moves of one migration step, used to copy current values back to the old paths. */
export interface SettingsMirror {
	readonly moves: readonly SettingMove[];
	readonly gated?: { readonly masterPath: string; readonly moves: readonly SettingMove[] };
}

type Settings = Record<string, unknown>;

const isSettings = (value: unknown): value is Settings =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

function readSetting(root: Settings, path: string): unknown {
	return path.split('.').reduce<unknown>((node, key) => (isSettings(node) ? node[key] : undefined), root);
}

/** Creates missing parents. Returns false, writing nothing, when a parent is not an object. */
function writeSetting(root: Settings, path: string, value: unknown): boolean {
	const keys = path.split('.');
	const last = keys.pop() as string;
	let node = root;
	for (const key of keys) {
		const child = node[key] === undefined ? (node[key] = {}) : node[key];
		if (!isSettings(child)) return false;
		node = child;
	}
	node[last] = value;
	return true;
}

function deleteSetting(root: Settings, path: string): void {
	const keys = path.split('.');
	const last = keys.pop() as string;
	const parent = keys.length ? readSetting(root, keys.join('.')) : root;
	if (isSettings(parent)) Reflect.deleteProperty(parent, last);
}

const isEmptyList = (value: unknown): boolean => Array.isArray(value) && value.length === 0;

/** Copies each old value to its new path if that is absent (or an empty list). Keeps the old value unless it is a secret. */
export function moveSettings(moves: readonly SettingMove[]): ConfigMigrationStep {
	return (config) => {
		const root = config as unknown as Settings;
		let configChanged = false;
		for (const [from, to, kind] of moves) {
			const value = readSetting(root, from);
			if (value === undefined) continue;
			const current = readSetting(root, to);
			if (current === undefined || (isEmptyList(current) && !isEmptyList(value))) {
				if (!writeSetting(root, to, structuredClone(value))) continue;
				configChanged = true;
			}
			if (kind === 'secret') {
				deleteSetting(root, from);
				configChanged = true;
			}
		}
		return { configChanged, clearLogin: false, clearStorage: false };
	};
}

/** Like moveSettings for on/off switches: writes `true` only when the master switch was also on. */
export function moveGatedSwitches(masterPath: string, moves: readonly SettingMove[]): ConfigMigrationStep {
	return (config, log) => {
		const root = config as unknown as Settings;
		const masterOn = Boolean(readSetting(root, masterPath));
		const keptOff: string[] = [];
		let configChanged = false;
		for (const [from, to] of moves) {
			const value = readSetting(root, from);
			if (value === undefined || readSetting(root, to) !== undefined) continue;
			if (!writeSetting(root, to, masterOn && Boolean(value))) continue;
			configChanged = true;
			if (!masterOn && value) keptOff.push(to);
		}
		if (keptOff.length > 0) log.info(`Kept off because "Advanced features" was off: ${keptOff.join(', ')}.`);
		return { configChanged, clearLogin: false, clearStorage: false };
	};
}

const MASTER_SWITCH_PATH = 'advancedFeature.enableAdvancedFeature';

const GATED_SWITCH_MOVES: readonly SettingMove[] = [
	['advancedFeature.settings.showRoutinesAsRoom', 'homeApp.showRoutinesAsRoom'],
	['advancedFeature.settings.useVacationModeToSendVacuumToDock', 'homeApp.useVacationModeToSendVacuumToDock'],
	['advancedFeature.settings.includeVacuumErrorStatus', 'homeApp.includeVacuumErrorStatus'],
	['advancedFeature.settings.includeDockStationStatus', 'homeApp.includeDockStationStatus'],
	['advancedFeature.settings.enableFilterMonitoring', 'homeApp.enableFilterMonitoring'],
	['advancedFeature.settings.forceRunAtDefault', 'cleanModes.forceRunAtDefault'],
	['advancedFeature.settings.enableCleanModeMapping', 'cleanModes.enableCleanModeMapping'],
	['advancedFeature.settings.overrideMatterConfiguration', 'deviceNaming.overrideMatterConfiguration'],
	['advancedFeature.settings.enableEmailNotification', 'email.enableEmailNotification'],
	['advancedFeature.settings.enableLiveMapUpdates', 'advanced.enableLiveMapUpdates'],
	['advancedFeature.settings.enableReachability', 'advanced.enableReachability'],
	['advancedFeature.settings.enableEstimatedEndTime', 'advanced.enableEstimatedEndTime'],
	['advancedFeature.settings.enablePersistCleaningState', 'advanced.enablePersistCleaningState'],
];

const PLAIN_SETTING_MOVES: readonly SettingMove[] = [
	['pluginConfiguration.whiteList', 'devices.whiteList'],
	['pluginConfiguration.enableServerMode', 'devices.enableServerMode'],
	['pluginConfiguration.enableMultipleMap', 'homeApp.enableMultipleMap'],
	['pluginConfiguration.refreshInterval', 'advanced.refreshInterval'],
	['pluginConfiguration.debug', 'troubleshooting.debug'],
	['pluginConfiguration.sanitizeSensitiveLogs', 'troubleshooting.sanitizeSensitiveLogs'],
	['pluginConfiguration.unregisterOnShutdown', 'troubleshooting.unregisterOnShutdown'],
	['advancedFeature.settings.reachabilityDelaySeconds', 'advanced.reachabilityDelaySeconds'],
	['advancedFeature.settings.cleanModeSettings.vacuuming.fanMode', 'cleanModes.vacuuming.fanMode'],
	['advancedFeature.settings.cleanModeSettings.vacuuming.mopRouteMode', 'cleanModes.vacuuming.mopRouteMode'],
	['advancedFeature.settings.cleanModeSettings.mopping.waterFlowMode', 'cleanModes.mopping.waterFlowMode'],
	['advancedFeature.settings.cleanModeSettings.mopping.mopRouteMode', 'cleanModes.mopping.mopRouteMode'],
	['advancedFeature.settings.cleanModeSettings.mopping.distanceOff', 'cleanModes.mopping.distanceOff'],
	['advancedFeature.settings.cleanModeSettings.vacmop.fanMode', 'cleanModes.vacmop.fanMode'],
	['advancedFeature.settings.cleanModeSettings.vacmop.waterFlowMode', 'cleanModes.vacmop.waterFlowMode'],
	['advancedFeature.settings.cleanModeSettings.vacmop.mopRouteMode', 'cleanModes.vacmop.mopRouteMode'],
	['advancedFeature.settings.cleanModeSettings.vacmop.distanceOff', 'cleanModes.vacmop.distanceOff'],
	['advancedFeature.settings.matterOverrideSettings.matterVendorName', 'deviceNaming.matterVendorName'],
	['advancedFeature.settings.matterOverrideSettings.matterVendorId', 'deviceNaming.matterVendorId'],
	['advancedFeature.settings.matterOverrideSettings.matterProductName', 'deviceNaming.matterProductName'],
	['advancedFeature.settings.matterOverrideSettings.matterProductId', 'deviceNaming.matterProductId'],
	['advancedFeature.settings.matterOverrideSettings.deviceProductNames', 'deviceNaming.deviceProductNames'],
	['advancedFeature.settings.emailNotificationSettings.smtpHost', 'email.smtpHost'],
	['advancedFeature.settings.emailNotificationSettings.smtpPort', 'email.smtpPort'],
	['advancedFeature.settings.emailNotificationSettings.smtpSecure', 'email.smtpSecure'],
	['advancedFeature.settings.emailNotificationSettings.smtpUser', 'email.smtpUser'],
	['advancedFeature.settings.emailNotificationSettings.recipient', 'email.recipient'],
	['advancedFeature.settings.emailNotificationSettings.smtpPassword', 'email.smtpPassword'],
];

const restructureSettings: ConfigMigrationStep = (config, log) => {
	// The old sections are now a copy kept for downgrades. Copying from them again would bring back cleared values.
	if (config.oldSettingsCopied) return { configChanged: false, clearLogin: false, clearStorage: false };
	const gated = moveGatedSwitches(MASTER_SWITCH_PATH, GATED_SWITCH_MOVES)(config, log);
	const plain = moveSettings(PLAIN_SETTING_MOVES)(config, log);
	const configChanged = gated.configChanged || plain.configChanged;
	if (configChanged) log.notice('Plugin settings were moved into new sections. Your saved values were carried over.');
	return { configChanged, clearLogin: false, clearStorage: false };
};

/** One entry per step that moved settings, in step order. */
export const SETTINGS_MIRRORS: readonly SettingsMirror[] = [
	{ moves: PLAIN_SETTING_MOVES, gated: { masterPath: MASTER_SWITCH_PATH, moves: GATED_SWITCH_MOVES } },
];

/**
 * Copies current values back to the old paths (newest step first), so an older version reads them after a downgrade.
 * A value that is absent gets its built-in default, or is removed from the old path when it has none.
 * A gated switch is written as true/false, and its master switch is on only when one of them is on.
 */
export function mirrorOldSettings(
	config: RoborockPluginPlatformConfig,
	mirrors: readonly SettingsMirror[] = SETTINGS_MIRRORS,
	defaults: object = createDefaultSettingsSections(),
): boolean {
	const root = config as unknown as Settings;
	let changed = false;
	const copyBack = (path: string, value: unknown): void => {
		const old = readSetting(root, path);
		if (value === undefined) {
			if (old === undefined) return;
			deleteSetting(root, path);
			changed = true;
		} else if (!isDeepStrictEqual(old, value) && writeSetting(root, path, structuredClone(value))) {
			changed = true;
		}
	};

	for (const { moves, gated } of [...mirrors].reverse()) {
		if (gated) {
			let anyOn = false;
			for (const [from, to] of gated.moves) {
				const on = Boolean(readSetting(root, to));
				anyOn ||= on;
				copyBack(from, on);
			}
			copyBack(gated.masterPath, anyOn);
		}
		for (const [from, to] of moves) {
			copyBack(from, readSetting(root, to) ?? readSetting(defaults as Settings, to));
		}
	}

	if (config.oldSettingsCopied !== true) {
		config.oldSettingsCopied = true;
		changed = true;
	}
	return changed;
}

/**
 * Step N is entry N - 1. Append only: once a step is in any release (rc too), never reorder or remove it.
 * Steps must be safe to run again, because a stale settings page can drop `configVersion`.
 * A new property must have NO `default` in the schema, or saving the settings page before the step runs
 * would fill it and the user's value would never be copied.
 * Remove the old property from the schema to hide it; delete its value later in a new step.
 * To move properties, append e.g. `moveSettings([['sectionA.foo', 'sectionB.foo']])`.
 * A step that moves settings also needs an entry in SETTINGS_MIRRORS, and must not copy from a mirrored old path again.
 * A test locks the schema's property paths and types; when it fails, add a step here.
 */
export const CONFIG_MIGRATIONS: readonly ConfigMigrationStep[] = [migrateLegacySwitches, restructureSettings];

/**
 * Runs the steps newer than `config.configVersion` (missing means 0) and records the latest version.
 * A higher saved version is left as is. `configChanged` reports step changes only, not the version stamp.
 */
export function runConfigMigrations(
	config: RoborockPluginPlatformConfig,
	log: AnsiLogger,
	steps: readonly ConfigMigrationStep[] = CONFIG_MIGRATIONS,
): ConfigMigrationResult {
	const result: ConfigMigrationResult = { configChanged: false, clearLogin: false, clearStorage: false };
	const saved: unknown = config.configVersion;
	const version = typeof saved === 'number' && Number.isInteger(saved) && saved > 0 ? saved : 0;
	if (version >= steps.length) return result;

	for (const step of steps.slice(version)) {
		const stepResult = step(config, log);
		result.configChanged ||= stepResult.configChanged;
		result.clearLogin ||= stepResult.clearLogin;
		result.clearStorage ||= stepResult.clearStorage;
	}
	config.configVersion = steps.length;
	return result;
}
