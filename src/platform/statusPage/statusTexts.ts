import { RvcOperationalState } from 'matterbridge/matter/clusters';

import { VacuumErrorCode } from '../../roborockCommunication/enums/index.js';
import { getOperationalStateName } from '../../share/matterStateNames.js';

export type PageState =
	| 'starting'
	| 'noAccount'
	| 'loginFailed'
	| 'accountFailed'
	| 'noVacuum'
	| 'connectionFailed'
	| 'startFailed'
	| 'running';

export type MissingReason = 'notSupported' | 'notSelected' | 'onlyOneVacuum' | 'notAdded';

export interface PageNotice {
	title: string;
	text: string;
	steps: string[];
}

export const PAGE_NOTICES: Readonly<Record<Exclude<PageState, 'running'>, PageNotice>> = {
	starting: {
		title: 'The plugin is starting',
		text: 'Your vacuums appear here when they are connected. You do not need to reload the page.',
		steps: [],
	},
	noAccount: {
		title: 'No Roborock account yet',
		text: 'The plugin has no email address to log in with.',
		steps: ['Open the plugin settings.', 'Enter your email and log in.', 'Restart Matterbridge.'],
	},
	loginFailed: {
		title: 'The plugin could not log in',
		text: 'No saved login worked at the last start. The login may be missing or too old, or Roborock could not be reached.',
		steps: [
			'Open the plugin settings and log in again.',
			'Restart Matterbridge.',
			'If it still fails, look in the Matterbridge log.',
		],
	},
	accountFailed: {
		title: 'The plugin could not read your vacuums',
		text: 'Your saved login may no longer work, or Roborock could not be reached.',
		steps: [
			'Check the internet connection and restart Matterbridge.',
			'If it still fails, log in again in the plugin settings, then restart.',
		],
	},
	noVacuum: {
		title: 'No vacuum to show',
		text: 'Roborock answered, but there is no vacuum the plugin can use.',
		steps: [],
	},
	connectionFailed: {
		title: 'Could not connect to Roborock',
		text: 'The login worked, but the connection for your vacuums did not.',
		steps: ['Check the internet connection.', 'Restart Matterbridge.'],
	},
	startFailed: {
		title: 'The plugin did not finish starting',
		text: 'The Matterbridge log shows the reason.',
		steps: ['Restart Matterbridge.', 'If it happens again, send us the report and the log.'],
	},
};

export const PAGE_OFF_NOTICE: PageNotice = {
	title: 'The plugin web page is turned off',
	text: 'It shows no data and runs no commands.',
	steps: [
		'In Matterbridge, open the settings of this plugin.',
		'Under "Advanced and experimental", turn on "Enable the plugin web page".',
		'Click Confirm, then open this page again.',
	],
};

export const MISSING_TEXTS: Readonly<Record<MissingReason, string>> = {
	notSupported: 'This model is not supported.',
	notSelected: 'It is not ticked in the vacuum list in the plugin settings.',
	onlyOneVacuum:
		'The plugin uses only one vacuum. To use more, turn on "Add each vacuum as its own Matter device" in the plugin settings.',
	notAdded: 'The plugin could not add it at the last start. The Matterbridge log shows the reason.',
};

export const VACUUM_ERROR_TEXTS: ReadonlyMap<number, string> = new Map([
	[VacuumErrorCode.LidarBlocked, 'LiDAR sensor is blocked or obstructed'],
	[VacuumErrorCode.BumperStuck, 'Front bumper is stuck or pressed in'],
	[VacuumErrorCode.WheelsSuspended, 'Wheels are lifted off the ground'],
	[VacuumErrorCode.CliffSensorError, 'Cliff/drop-off sensor malfunction'],
	[VacuumErrorCode.MainBrushJammed, 'Main brush is tangled or jammed'],
	[VacuumErrorCode.SideBrushJammed, 'Side brush is tangled or jammed'],
	[VacuumErrorCode.WheelsJammed, 'Drive wheels are stuck or blocked'],
	[VacuumErrorCode.RobotTrapped, 'Robot is stuck and cannot move'],
	[VacuumErrorCode.NoDustbin, 'Dust bin is not installed'],
	[VacuumErrorCode.StrainerError, 'Strainer/filter issue detected'],
	[VacuumErrorCode.CompassError, 'Internal compass sensor error'],
	[VacuumErrorCode.LowBattery, 'Battery level too low to continue'],
	[VacuumErrorCode.ChargingError, 'Unable to charge at dock'],
	[VacuumErrorCode.BatteryError, 'Battery malfunction detected'],
	[VacuumErrorCode.WallSensorDirty, 'Wall-following sensor needs cleaning'],
	[VacuumErrorCode.RobotTilted, 'Robot is tilted on uneven surface'],
	[VacuumErrorCode.SideBrushError, 'Side brush motor or mechanism error'],
	[VacuumErrorCode.FanError, 'Suction fan malfunction'],
	[VacuumErrorCode.DockNotConnectedToPower, 'Charging dock has no power'],
	[VacuumErrorCode.OpticalFlowSensorDirt, 'Optical flow sensor needs cleaning'],
	[VacuumErrorCode.VerticalBumperPressed, 'Vertical bumper is pressed in'],
	[VacuumErrorCode.DockLocatorError, 'Cannot locate charging dock signal'],
	[VacuumErrorCode.ReturnToDockFail, 'Failed to navigate back to dock'],
	[VacuumErrorCode.NogoZoneDetected, 'Path blocked by a no-go zone'],
	[VacuumErrorCode.CameraError, 'Navigation camera malfunction'],
	[VacuumErrorCode.WallSensorError, 'Wall sensor malfunction'],
	[VacuumErrorCode.VibrariseJammed, 'Vibrarise mop mechanism jammed'],
	[VacuumErrorCode.RobotOnCarpet, 'Robot stuck on carpet with mop attached'],
	[VacuumErrorCode.FilterBlocked, 'Air filter is clogged'],
	[VacuumErrorCode.InvisibleWallDetected, 'Path blocked by virtual wall'],
	[VacuumErrorCode.CannotCrossCarpet, 'Cannot cross carpet in current mode'],
	[VacuumErrorCode.InternalError, 'Internal system error'],
	[VacuumErrorCode.AutoEmptyDockFanError, 'Auto-empty dock fan problem'],
	[VacuumErrorCode.CleanAutoEmptyDock, 'Auto-empty dock needs cleaning'],
	[VacuumErrorCode.AutoEmptyDockVoltage, 'Auto-empty dock voltage issue'],
	[VacuumErrorCode.MoppingRollerJammed, 'Wash roller may be jammed'],
	[VacuumErrorCode.MoppingRollerNotLowered, 'Wash roller not lowered properly'],
	[VacuumErrorCode.ClearWaterBoxHoare, 'Clean water tank issue detected'],
	[VacuumErrorCode.DirtyWaterBoxHoare, 'Dirty water tank issue detected'],
	[VacuumErrorCode.SinkStrainerHoare, 'Dock sink strainer issue'],
	[VacuumErrorCode.ClearWaterTankEmpty, 'Clean water tank is empty'],
	[VacuumErrorCode.ClearBrushInstalledProperly, 'Check water filter is correctly installed'],
	[VacuumErrorCode.ClearBrushPositioningError, 'Cleaning brush positioning error'],
	[VacuumErrorCode.FilterScreenException, 'Dock water filter needs cleaning'],
	[VacuumErrorCode.MoppingRollerJammed2, 'Wash roller may be jammed'],
	[VacuumErrorCode.UpWaterException, 'Water supply exception'],
	[VacuumErrorCode.DrainWaterException, 'Water drain exception'],
	[VacuumErrorCode.TemperatureProtection, 'Temperature too high, protection active'],
	[VacuumErrorCode.CleanCarouselException, 'Cleaning carousel malfunction'],
	[VacuumErrorCode.CleanCarouselWaterFull, 'Cleaning carousel water tank full'],
	[VacuumErrorCode.WaterCarriageDrop, 'Water carriage detached or dropped'],
	[VacuumErrorCode.CheckCleanCarouse, 'Check cleaning carousel'],
	[VacuumErrorCode.AudioError, 'Audio/speaker module error'],
]);

export function describeState(operationalState: number, runModeLabel: string): string {
	switch (operationalState) {
		case RvcOperationalState.OperationalState.Running:
			return runModeLabel === 'Mapping' ? 'Mapping' : 'Cleaning';
		case RvcOperationalState.OperationalState.Error:
			return 'Stopped with an error';
		case RvcOperationalState.OperationalState.SeekingCharger:
			return 'Going to the dock';
		case RvcOperationalState.OperationalState.Docked:
			return 'Docked';
		default:
			return toWords(getOperationalStateName(operationalState));
	}
}

export function describeVacuumError(code: number | undefined, namesKnown: boolean): string | undefined {
	if (!code) return undefined;
	const text = namesKnown ? VACUUM_ERROR_TEXTS.get(code) : undefined;
	return text ? `${text} (code ${code})` : `Error code ${code}`;
}

/** 'WaterTankEmpty' -> 'Water tank empty' */
export function toWords(name: string): string {
	const words = name.replace(/([a-z0-9])([A-Z])/g, '$1 $2');
	return `${words.charAt(0)}${words.slice(1).toLowerCase()}`;
}

/** 4000 -> '4 seconds ago' */
export function formatAge(ms: number): string {
	const seconds = Math.floor(Math.max(0, ms) / 1000);
	const minutes = Math.floor(seconds / 60);
	const hours = Math.floor(minutes / 60);

	if (seconds < 60) return ago(seconds, 'second');
	if (minutes < 60) return ago(minutes, 'minute');
	if (hours < 48) return ago(hours, 'hour');
	return ago(Math.floor(hours / 24), 'day');
}

function ago(count: number, unit: string): string {
	return `${count} ${unit}${count === 1 ? '' : 's'} ago`;
}
