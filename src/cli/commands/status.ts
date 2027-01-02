import { Protocol } from '../../roborockCommunication/models/index.js';
import { isV1Device } from '../../roborockCommunication/protocol/dispatcher/dispatcherFactory.js';
import { askB01Fields } from '../b01Answers.js';
import type { VacuumCommandContext } from '../vacuumCommands.js';
import { waitForPush } from '../waitForPush.js';

async function showB01Status({ device, output, connect }: VacuumCommandContext): Promise<void> {
	const connection = await connect();
	output.log('Waiting for device status response...');
	const fields = await askB01Fields(
		connection,
		device.duid,
		(found) => ('state' in found && 'battery' in found) || ('status' in found && 'quantity' in found),
	);
	output.log(fields ? JSON.stringify(fields, null, 2) : 'No response received within timeout.');
}

export async function cmdStatus(context: VacuumCommandContext): Promise<void> {
	const { device, output, connect } = context;
	if (!isV1Device(device.pv, device.specs.model)) {
		await showB01Status(context);
		return;
	}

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
