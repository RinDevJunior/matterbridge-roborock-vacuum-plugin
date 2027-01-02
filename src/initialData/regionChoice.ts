import type { AuthenticationConfiguration } from '../model/RoborockPluginPlatformConfig.js';
import { REGION_URLS } from './regionUrls.js';

export const AUTO_REGION = 'AUTO';
export type RegionCode = Exclude<AuthenticationConfiguration['region'], 'AUTO'>;

export function toRegionCode(value: string | undefined): RegionCode | undefined {
	const code = value?.toUpperCase();
	return code === 'US' || code === 'EU' || code === 'CN' || code === 'RU' ? code : undefined;
}

/** The servers to ask for the account's region, or undefined when the user picked a region. */
export function getLookupUrls(region: string): string[] | undefined {
	if (region.toUpperCase() !== AUTO_REGION) return undefined;
	return [REGION_URLS.US, REGION_URLS.EU, REGION_URLS.CN, REGION_URLS.RU];
}
