import { format } from 'node:util';

import type { VacuumCommand } from '../../cli/vacuumCommands.js';
import type { Device } from '../../roborockCommunication/models/index.js';
import type { RoborockService } from '../../services/roborockService.js';
import type { CommandAnswer } from './pluginCommands.js';

export interface VacuumRequest {
	word?: string;
	options: Record<string, string>;
}

const METHOD_NAME = /^[a-z][a-z0-9_.]{0,63}$/i;
const PRIVATE_METHOD = /pass|pwd|pkey|token|secret|turn_server|serial/i;

function parseCustomRequest(text: string): VacuumRequest | string {
	const word = /^\d+(?=\s|$)/.exec(text)?.[0];
	let request = text.slice(word?.length ?? 0).trim();

	const options: Record<string, string> = {};
	const sendFlag = /(?:^|\s)--send$/;
	if (sendFlag.test(request)) {
		options['send'] = 'true';
		request = request.replace(sendFlag, '').trim();
	}

	const method = request.split(/\s+/, 1)[0];
	if (!method) return 'Type a request after custom, for example: custom 1 get_prop ["get_status"]';
	if (!METHOD_NAME.test(method)) return 'That is not a request name. Example: custom 1 get_prop ["get_status"]';
	if (options['send'] !== 'true' && PRIVATE_METHOD.test(method)) {
		return `The answer of ${method} can hold a password or a serial number, so it is not shown here. Add --send to send it without an answer.`;
	}

	options['method'] = method;
	const params = request.slice(method.length).trim();
	if (params) options['params'] = params;
	return { word, options };
}

/** Returns a text when the words make no sense. */
export function parseVacuumRequest(name: string, rest: string): VacuumRequest | string {
	// iPhone keyboards type curly quotes and a long dash
	const text = rest.replace(/[“”]/g, '"').replaceAll('—', '--').trim();
	if (name === 'custom') return parseCustomRequest(text);

	let words = text.split(/\s+/).filter(Boolean);
	const options: Record<string, string> = {};
	if (name === 'scenes' && words.includes('--detail')) {
		options['detail'] = 'true';
		words = words.filter((word) => word !== '--detail');
	}
	if (words.length > 1) return `Too many words after ${name}. Type help to see how to use it.`;

	return { word: words[0], options };
}

/** Runs a command on the plugin's own connection. Never rejects. */
export async function runVacuumCommand(
	command: VacuumCommand,
	device: Device,
	options: Record<string, string>,
	roborockService: RoborockService | undefined,
): Promise<CommandAnswer> {
	const lines: string[] = [];
	let failed = false;
	const log = (...parts: unknown[]): void => {
		lines.push(format(...parts));
	};
	const error = (...parts: unknown[]): void => {
		failed = true;
		log(...parts);
	};

	try {
		await command.run({
			device,
			options,
			output: { log, error },
			connect: async () => {
				if (!roborockService || roborockService.getConnectionRoute(device.duid) === 'none') {
					throw new Error(`${device.name} is not connected right now.`);
				}
				return roborockService.getDeviceConnection(device.duid);
			},
			readScenes: async () => roborockService?.getScenes(device.rrHomeId),
		});
	} catch (caught) {
		error(caught instanceof Error ? caught.message : 'Unknown error');
	}

	const output = lines.join('\n').trim();
	return failed ? { output, failed: true } : { output };
}
