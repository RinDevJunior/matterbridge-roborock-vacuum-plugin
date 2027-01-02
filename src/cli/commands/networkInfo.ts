import type { VacuumCommandContext } from '../vacuumCommands.js';

export async function cmdNetworkInfo({ device, output, connect }: VacuumCommandContext): Promise<void> {
	const { dispatcher } = await connect();
	const info = await dispatcher.getNetworkInfo(device.duid);
	if (!info) {
		output.log('Network info not supported for this device.');
		return;
	}
	output.log(`Network info for device ${device.duid}:\n`);
	output.log(`  ssid:  ${info.ssid}`);
	output.log(`  ip:    ${info.ip}`);
	output.log(`  mac:   ${info.mac}`);
	output.log(`  bssid: ${info.bssid}`);
	output.log(`  rssi:  ${info.rssi} dBm`);
}
