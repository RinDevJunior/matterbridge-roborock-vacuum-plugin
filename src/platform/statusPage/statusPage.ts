import type { CommandAnswer, PluginCommands } from '../pluginCommands/pluginCommands.js';
import { buildStatusReport } from './statusReport.js';
import type { StatusSnapshot, StatusSources } from './statusSnapshot.js';
import { buildStatusSnapshot } from './statusSnapshot.js';
import type { PageNotice } from './statusTexts.js';
import { PAGE_OFF_NOTICE } from './statusTexts.js';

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

export interface TurnedOffAnswer {
	disabled: true;
	notice: PageNotice;
}

/** The only answers while the page is turned off in the settings: no data is read and no command runs. */
export function answerTurnedOff(method: string, path: string | undefined): TurnedOffAnswer | CommandAnswer | undefined {
	if (method === 'GET' && path === 'status') return { disabled: true, notice: PAGE_OFF_NOTICE };
	if (method === 'POST' && path === 'command') {
		return { output: `${PAGE_OFF_NOTICE.title}. Turn it on in the plugin settings.`, failed: true };
	}
	return undefined;
}

/**
 * Runs a command typed on the page. Returns undefined (Matterbridge sends 404) for anything except a POST with a JSON
 * command. Requiring JSON stops a plain form or request from another website. It does not stop a website that points
 * its own name at this computer (DNS rebinding): Matterbridge checks only the IP address and gives a plugin no request
 * headers, so that cannot be detected here. This is one reason why the page is off by default.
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
