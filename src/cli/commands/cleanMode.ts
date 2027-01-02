import type { VacuumCommandContext } from '../vacuumCommands.js';

export async function cmdCleanMode({ device, output, connect }: VacuumCommandContext): Promise<void> {
	const { dispatcher } = await connect();
	const mode = await dispatcher.getCleanModeData(device.duid);
	output.log(`Clean mode for device ${device.duid}:\n`);
	output.log(`  suction_power: ${mode.suctionPower}`);
	output.log(`  water_flow:    ${mode.waterFlow}`);
	output.log(`  distance_off:  ${mode.distance_off}`);
	output.log(`  mop_route:     ${mode.mopRoute ?? '(not supported)'}`);
	output.log(`  sequence_type: ${mode.sequenceType ?? '(not supported)'}`);
}
