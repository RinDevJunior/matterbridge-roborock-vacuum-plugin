import type { AnsiLogger } from 'matterbridge/logger';

import type { RoborockPluginPlatformConfig } from '../model/RoborockPluginPlatformConfig.js';

export interface LegacySwitchMigrationResult {
	configChanged: boolean;
	clearLogin: boolean;
	clearStorage: boolean;
}

/** Removes the retired "Force Authentication" and "Clear Storage On Startup" keys and reports what to run once. */
export function migrateLegacySwitches(
	config: RoborockPluginPlatformConfig | undefined,
	log: AnsiLogger,
): LegacySwitchMigrationResult {
	const result: LegacySwitchMigrationResult = { configChanged: false, clearLogin: false, clearStorage: false };

	const auth = config?.authentication;
	if (auth && Object.hasOwn(auth, 'forceAuthentication')) {
		result.clearLogin = auth.forceAuthentication === true;
		delete auth.forceAuthentication;
		result.configChanged = true;
		if (result.clearLogin) {
			log.warn(
				'Legacy "Force Authentication" switch was on: clearing saved login data once. Use the RE-LOGIN button from now on.',
			);
		}
	}

	const settings = config?.advancedFeature?.settings;
	if (settings && Object.hasOwn(settings, 'clearStorageOnStartup')) {
		const wasOn = settings.clearStorageOnStartup === true;
		const advancedOn = config?.advancedFeature?.enableAdvancedFeature;
		delete settings.clearStorageOnStartup;
		result.configChanged = true;
		if (wasOn && advancedOn) {
			result.clearStorage = true;
			log.warn(
				'Legacy "Clear Storage On Startup" switch was on: clearing plugin storage once. Use the CLEAR STORAGE button from now on.',
			);
		} else if (wasOn) {
			log.info('Removed legacy "Clear Storage On Startup" setting (ignored because advanced features are off).');
		}
	}

	return result;
}
