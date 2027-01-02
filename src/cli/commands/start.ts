import type { VacuumCommandContext } from '../vacuumCommands.js';

export async function cmdStart({ device, output, connect }: VacuumCommandContext): Promise<void> {
	const { dispatcher } = await connect();
	await dispatcher.startCleaning(device.duid);
	output.log('Start cleaning sent.');
}
