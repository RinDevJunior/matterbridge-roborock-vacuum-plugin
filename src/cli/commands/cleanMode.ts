import { isV1Device } from '../../roborockCommunication/protocol/dispatcher/dispatcherFactory.js';
import { askB01Fields } from '../b01Answers.js';
import type { VacuumCommandContext } from '../vacuumCommands.js';

async function showB01CleanMode({ device, output, connect }: VacuumCommandContext): Promise<void> {
	const fields = await askB01Fields(
		await connect(),
		device.duid,
		(found) =>
			('fan_power' in found && 'water_box_mode' in found && 'cleaning_reference' in found) ||
			('wind' in found && 'water' in found),
	);
	if (!fields) {
		output.log('No response received within timeout.');
		return;
	}

	const missing = '(not reported)';
	output.log(`Clean mode for device ${device.duid} (the numbers of this model):\n`);
	output.log('  suction_power:', fields['fan_power'] ?? fields['wind'] ?? missing);
	output.log('  water_flow:   ', fields['water_box_mode'] ?? fields['water'] ?? missing);
	output.log('  clean_mode:   ', fields['cleaning_reference'] ?? fields['mode'] ?? missing);
	output.log('  mop_route:    ', fields['clean_path_preference'] ?? missing);
}

export async function cmdCleanMode(context: VacuumCommandContext): Promise<void> {
	const { device, output, connect } = context;
	if (!isV1Device(device.pv, device.specs.model)) {
		await showB01CleanMode(context);
		return;
	}

	const { dispatcher } = await connect();
	const mode = await dispatcher.getCleanModeData(device.duid);
	output.log(`Clean mode for device ${device.duid}:\n`);
	output.log(`  suction_power: ${mode.suctionPower}`);
	output.log(`  water_flow:    ${mode.waterFlow}`);
	output.log(`  distance_off:  ${mode.distance_off}`);
	output.log(`  mop_route:     ${mode.mopRoute ?? '(not supported)'}`);
	output.log(`  sequence_type: ${mode.sequenceType ?? '(not supported)'}`);
}
