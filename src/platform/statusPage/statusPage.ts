import type { CommandAnswer, PluginCommands } from '../pluginCommands/pluginCommands.js';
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

/**
 * Runs a command typed on the page. Returns undefined (Matterbridge sends 404) for anything except a POST with a JSON
 * command: requiring a JSON body is what stops other websites from sending one through the user's browser.
 */
export async function answerCommandRequest(
	commands: PluginCommands,
	method: string,
	body: unknown,
): Promise<CommandAnswer | undefined> {
	if (method !== 'POST' || typeof body !== 'object' || body === null) return undefined;
	if (!('command' in body) || typeof body.command !== 'string') return undefined;

	return commands.run(body.command);
}
