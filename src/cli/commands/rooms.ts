import { Protocol } from '../../roborockCommunication/models/index.js';
import type { VacuumCommandContext } from '../vacuumCommands.js';
import { waitForPush } from '../waitForPush.js';

export async function cmdRooms({ device, output, connect }: VacuumCommandContext): Promise<void> {
	const { clientRouter, dispatcher } = await connect();
	const resultPromise = waitForPush(clientRouter, device.duid, (msg) => {
		const dps = (msg.get(Protocol.rpc_response) ?? msg.get(Protocol.general_response)) as
			{ result?: unknown } | undefined;
		if (!dps?.result) return undefined;
		const raw = dps.result;
		if (
			Array.isArray(raw) &&
			raw.length > 0 &&
			Array.isArray(raw[0]) &&
			typeof raw[0][0] === 'number' &&
			typeof raw[0][1] === 'string'
		) {
			return raw as [number, string, number?][];
		}
		return undefined;
	});

	await dispatcher.getRoomMapV2(device.duid, -1);
	output.log('Waiting for room map response...');

	const result = await resultPromise;
	if (result) {
		output.log(JSON.stringify(result, null, 2));
	} else {
		output.log('No response received within timeout.');
	}
}
