import { parseDeviceStatusPush, parseMapInfoPush, resolveActiveMapId } from '../mapListHelpers.js';
import type { VacuumCommandContext } from '../vacuumCommands.js';
import { waitForPush } from '../waitForPush.js';

export async function cmdMapInfo({ device, output, connect }: VacuumCommandContext): Promise<void> {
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
