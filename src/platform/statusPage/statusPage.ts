import { buildStatusReport } from './statusReport.js';
import type { StatusSnapshot, StatusSources } from './statusSnapshot.js';
import { buildStatusSnapshot } from './statusSnapshot.js';

export type StatusPageData = StatusSnapshot & { report: string };

/** Answers the page's data requests. Returns undefined (Matterbridge sends 404) for anything except GET status. */
export function readStatusPage(
	sources: StatusSources,
	method: string,
	path: string | undefined,
): StatusPageData | undefined {
	if (method !== 'GET' || path !== 'status') return undefined;

	const snapshot = buildStatusSnapshot(sources, Date.now());
	return { ...snapshot, report: buildStatusReport(snapshot, sources) };
}
