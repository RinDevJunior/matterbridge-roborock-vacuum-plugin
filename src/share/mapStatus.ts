/** map_status >> 2; returns undefined when missing or sentinel 63 (unknown). */
export function resolveActiveMapId(status: unknown): number | undefined {
	if (!status || typeof status !== 'object' || !('map_status' in status)) return undefined;
	const mapStatus = status.map_status;
	if (typeof mapStatus !== 'number') return undefined;
	const mapFlag = mapStatus >> 2;
	return mapFlag !== 63 ? mapFlag : undefined;
}
