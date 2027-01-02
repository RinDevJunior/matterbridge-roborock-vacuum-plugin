import type { VacuumCommandContext } from '../vacuumCommands.js';

export async function cmdStop({ device, output, connect }: VacuumCommandContext): Promise<void> {
	const { dispatcher } = await connect();
	await dispatcher.stopCleaning(device.duid);
	output.log('Stop cleaning sent.');
}
