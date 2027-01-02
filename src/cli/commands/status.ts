import { Protocol } from '../../roborockCommunication/models/index.js';
import type { VacuumCommandContext } from '../vacuumCommands.js';
import { waitForPush } from '../waitForPush.js';

export async function cmdStatus({ device, output, connect }: VacuumCommandContext): Promise<void> {
	const { clientRouter, dispatcher } = await connect();
	const resultPromise = waitForPush(clientRouter, device.duid, (msg) => {
		const dps = (msg.get(Protocol.rpc_response) ?? msg.get(Protocol.general_response)) as
			{ result?: unknown } | undefined;
		if (!dps?.result) return undefined;
		const raw = Array.isArray(dps.result) ? dps.result[0] : dps.result;
		if (raw && typeof raw === 'object' && 'state' in raw) return raw;
		return undefined;
	});

	await dispatcher.getDeviceStatus(device.duid);
	output.log('Waiting for device status response...');

	const result = await resultPromise;
	if (result) {
		output.log(JSON.stringify(result, null, 2));
	} else {
		output.log('No response received within timeout.');
	}
}
