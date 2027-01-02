import { isV1Device } from '../../roborockCommunication/protocol/dispatcher/dispatcherFactory.js';
import { parseB01MapList } from '../b01Answers.js';
import { parseDeviceStatusPush, parseMapInfoPush, resolveActiveMapId } from '../mapListHelpers.js';
import type { VacuumCommandContext } from '../vacuumCommands.js';
import { waitForPush } from '../waitForPush.js';

async function showB01Floors({ device, output, connect }: VacuumCommandContext): Promise<void> {
	const { clientRouter, dispatcher } = await connect();
	const floorsPromise = waitForPush(clientRouter, device.duid, parseB01MapList);
	await dispatcher.getMapInfoV2(device.duid);
	output.log('Waiting for map info response...');

	const floors = await floorsPromise;
	if (!floors) {
		output.log('No response received within timeout.');
		return;
	}

	output.log('\nMaps:');
	for (const { id, name, isActive } of floors) {
		output.log(`  ${id}  ${name || '(unnamed)'}${isActive ? ' [ACTIVE]' : ''}`);
	}
	if (floors.length === 0) output.log('  (none)');
	output.log('\nType room-info to see the rooms of the current floor.');
}

export async function cmdMapInfo(context: VacuumCommandContext): Promise<void> {
	const { device, output, connect } = context;
	if (!isV1Device(device.pv, device.specs.model)) {
		await showB01Floors(context);
		return;
	}

	const { clientRouter, dispatcher } = await connect();
	const mapInfoPromise = waitForPush(clientRouter, device.duid, parseMapInfoPush);
	const statusPromise = waitForPush(clientRouter, device.duid, parseDeviceStatusPush);

	await dispatcher.getMapInfoV2(device.duid);
	await dispatcher.getDeviceStatus(device.duid);
	output.log('Waiting for map info response...');

	const [mapResult, statusResult] = await Promise.all([mapInfoPromise, statusPromise]);

	if (!mapResult) {
		output.log('No response received within timeout.');
		return;
	}

	const activeMapId = resolveActiveMapId(statusResult);

	const maps = (mapResult as { map_info?: { mapFlag?: number; name?: string }[] }).map_info ?? [];
	output.log('\nMaps:');
	for (const map of maps) {
		const id = map.mapFlag ?? '?';
		const name = map.name ?? '(unnamed)';
		const active = activeMapId !== undefined && map.mapFlag === activeMapId ? ' [ACTIVE]' : '';
		output.log(`  ${id}  ${name}${active}`);
	}

	output.log('\nRaw response:');
	output.log(JSON.stringify(mapResult, null, 2));
}
