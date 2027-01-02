import type { VacuumCommandContext } from '../vacuumCommands.js';

export async function cmdPing({ device, output, connect }: VacuumCommandContext): Promise<void> {
	const { dispatcher } = await connect();
	await dispatcher.findMyRobot(device.duid);
	output.log('Ping sent (find_me).');
}
