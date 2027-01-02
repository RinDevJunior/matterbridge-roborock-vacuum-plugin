import { RequestMessage } from '../../roborockCommunication/models/requestMessage.js';
import type { VacuumCommandContext } from '../vacuumCommands.js';

const BAD_PARAMS = 'The parameters must be a JSON list or object, for example ["get_status"].';

function parseParams(raw: string): unknown[] | Record<string, unknown> {
	let parsed: unknown;
	try {
		parsed = JSON.parse(raw);
	} catch {
		throw new Error(BAD_PARAMS);
	}
	if (typeof parsed !== 'object' || parsed === null) throw new Error(BAD_PARAMS);
	return parsed as unknown[] | Record<string, unknown>;
}

export async function cmdCustom({ device, options, output, connect }: VacuumCommandContext): Promise<void> {
	const method = options['method'];
	if (!method) throw new Error('--method is required for command: custom');

	const rawParams = options['params'];
	const params = rawParams ? parseParams(rawParams) : undefined;

	const { dispatcher } = await connect();
	const request = new RequestMessage({ method, params });
	if (options['send'] === 'true') {
		await dispatcher.sendCustomMessage(device.duid, request);
		output.log(`Sent: ${method}`);
		return;
	}

	const result = await dispatcher.getCustomMessage(device.duid, request);
	if (result === undefined) {
		output.log('No answer. A plain "ok" from the vacuum is not always shown, so the command may have worked.');
		return;
	}
	output.log(`Response: ${JSON.stringify(result, null, 2)}`);
}
