import type { VacuumCommandContext } from '../vacuumCommands.js';

export async function cmdPause({ device, output, connect }: VacuumCommandContext): Promise<void> {
	const { dispatcher } = await connect();
	await dispatcher.pauseCleaning(device.duid);
	output.log('Pause cleaning sent.');
}
