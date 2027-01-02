import { AUTO_REGION } from '../../initialData/regionChoice.js';
import type { UserData } from '../../roborockCommunication/models/index.js';

/** The config region values that keep this saved login. */
export function savedLoginRegions(userData: Pick<UserData, 'region' | 'selectedRegion'>): string[] {
	const regions = [AUTO_REGION, userData.region.toUpperCase()];
	if (userData.selectedRegion) regions.push(userData.selectedRegion.toUpperCase());
	return [...new Set(regions)];
}
