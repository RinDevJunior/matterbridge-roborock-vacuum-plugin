import type { StatusSnapshot, StatusSources } from './statusSnapshot.js';

const onOff = (enabled: boolean): string => (enabled ? 'on' : 'off');

/**
 * The text a user pastes into a public issue.
 * Leaves out vacuum, room and floor names, and `detail` because it can hold a room name.
 */
export function buildStatusReport(snapshot: StatusSnapshot, sources: StatusSources): string {
	const { configManager, matterbridge } = sources;
	const lines = [
		'Roborock plugin report',
		`Plugin: ${snapshot.version}`,
		`Matterbridge: ${matterbridge.matterbridgeVersion}, ${matterbridge.bridgeMode} mode`,
		`Node: ${process.version}`,
		`State: ${snapshot.state}`,
		'',
		'Settings',
		`  Each vacuum as its own device: ${onOff(configManager.isServerModeEnabled)}`,
		`  More than one floor: ${onOff(configManager.isMultipleMapEnabled)}`,
		`  Live map updates: ${onOff(configManager.isLiveMapUpdatesEnabled)}`,
		`  Own cleaning modes: ${onOff(configManager.isCustomCleanModeMappingEnabled)}`,
		`  Error reporting: ${onOff(configManager.includeVacuumErrorStatus)}`,
		`  Dock reporting: ${onOff(configManager.includeDockStationStatus)}`,
		`  Filter: ${onOff(configManager.isFilterMonitoringEnabled)}`,
		`  Offline detection: ${onOff(configManager.isReachabilityEnabled)}`,
		`  Update interval: ${configManager.refreshInterval} s`,
	];

	for (const [index, card] of snapshot.vacuums.entries()) {
		const floors = snapshot.rooms[index]?.floors ?? [];
		const roomCount = floors.reduce((total, floor) => total + floor.rooms.length, 0);
		lines.push(
			'',
			`Vacuum ${index + 1}: ${card.productName ?? 'unknown product'} (${card.model})`,
			`  Firmware: ${card.firmware ?? 'unknown'}`,
			`  State: ${card.state}`,
			`  Battery: ${card.battery === null ? 'unknown' : `${card.battery}%`}`,
			`  Connection: ${card.connection.label}`,
			`  Last heard: ${card.lastHeard}`,
			`  Error: ${card.error ?? 'none'}`,
			`  Dock: ${card.dock ?? 'unknown'}`,
			`  Floors: ${floors.length}`,
			`  Rooms: ${roomCount}`,
		);
	}

	for (const [index, vacuum] of snapshot.missing.entries()) {
		lines.push('', `Not shown ${index + 1}: ${vacuum.model}`, `  ${vacuum.reason}`);
	}

	return lines.join('\n');
}
