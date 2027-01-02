import type { VacuumCommandContext } from '../vacuumCommands.js';

export async function cmdResume({ device, output, connect }: VacuumCommandContext): Promise<void> {
	const { dispatcher } = await connect();
	await dispatcher.resumeCleaning(device.duid);
	output.log('Resume cleaning sent.');
}
