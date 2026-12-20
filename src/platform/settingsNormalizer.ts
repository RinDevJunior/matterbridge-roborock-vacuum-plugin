import type { AnsiLogger } from 'matterbridge/logger';

import {
	DEFAULT_MATTER_PRODUCT_ID,
	DEFAULT_MATTER_VENDOR_ID,
	MATTER_ID_MAX,
	MATTER_ID_MIN,
	MIN_REFRESH_INTERVAL_SECONDS,
} from '../constants/index.js';
import type { MatterOverrideSettings, RoborockPluginPlatformConfig } from '../model/RoborockPluginPlatformConfig.js';

/**
 * Clamps out-of-range saved settings to safe values in place. Logs one warning per bad field.
 * Never throws and never logs the raw value.
 */
export function normalizeSettings(config: RoborockPluginPlatformConfig, log: AnsiLogger): void {
	normalizeRefreshInterval(config, log);

	const matterSettings = config.advancedFeature?.settings?.matterOverrideSettings;
	if (!matterSettings) {
		return;
	}
	normalizeMatterId(matterSettings, 'matterVendorId', 'Vendor Id', DEFAULT_MATTER_VENDOR_ID, log);
	normalizeMatterId(matterSettings, 'matterProductId', 'Product Id', DEFAULT_MATTER_PRODUCT_ID, log);
}

function normalizeRefreshInterval(config: RoborockPluginPlatformConfig, log: AnsiLogger): void {
	const interval: unknown = config.pluginConfiguration.refreshInterval;
	if (interval === undefined || interval === null) {
		return;
	}
	if (typeof interval === 'number' && Number.isFinite(interval) && interval >= MIN_REFRESH_INTERVAL_SECONDS) {
		return;
	}
	config.pluginConfiguration.refreshInterval = MIN_REFRESH_INTERVAL_SECONDS;
	log.warn(
		`"Refresh Interval" must be a number of at least ${MIN_REFRESH_INTERVAL_SECONDS} seconds. Using ${MIN_REFRESH_INTERVAL_SECONDS} seconds.`,
	);
}

function normalizeMatterId(
	matterSettings: MatterOverrideSettings,
	key: 'matterVendorId' | 'matterProductId',
	label: string,
	fallback: number,
	log: AnsiLogger,
): void {
	const value: unknown = matterSettings[key];
	if (value === undefined || value === null) {
		return;
	}
	if (typeof value === 'number' && Number.isInteger(value) && value >= MATTER_ID_MIN && value <= MATTER_ID_MAX) {
		return;
	}
	matterSettings[key] = fallback;
	log.warn(`"${label}" must be a whole number from ${MATTER_ID_MIN} to ${MATTER_ID_MAX}. Using ${fallback}.`);
}
