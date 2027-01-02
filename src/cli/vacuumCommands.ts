import type { Device, Scene } from '../roborockCommunication/models/index.js';
import type { DeviceConnection } from '../roborockCommunication/routing/deviceConnection.js';
import { cmdB01MapInfo } from './commands/b01MapInfo.js';
import { cmdB01PoseInfo } from './commands/b01PoseInfo.js';
import { cmdCleanMode } from './commands/cleanMode.js';
import { cmdConsumable } from './commands/consumable.js';
import { cmdCustom } from './commands/custom.js';
import { cmdLegacyMapInfo } from './commands/legacyMapInfo.js';
import { cmdLegacyMapInfoV2 } from './commands/legacyMapInfoV2.js';
import { cmdMapInfo } from './commands/mapInfo.js';
import { cmdNetworkInfo } from './commands/networkInfo.js';
import { cmdPause } from './commands/pause.js';
import { cmdPing } from './commands/ping.js';
import { cmdResume } from './commands/resume.js';
import { cmdRooms } from './commands/rooms.js';
import { cmdScenes } from './commands/scenes.js';
import { cmdStart } from './commands/start.js';
import { cmdStatus } from './commands/status.js';
import { cmdStop } from './commands/stop.js';

export type CommandOutput = Pick<Console, 'log' | 'error'>;

export interface VacuumCommandContext {
	device: Device;
	options: Readonly<Record<string, string>>;
	output: CommandOutput;
	connect: () => Promise<DeviceConnection>;
	readScenes: () => Promise<Scene[] | undefined>;
	/** Missing where a command must not write files. */
	saveFile?: (name: string, content: string | Buffer) => void;
}

export interface VacuumCommand {
	help: string;
	run: (context: VacuumCommandContext) => Promise<void>;
	/** Moves the vacuum, makes a sound or can change a setting. */
	actsOnVacuum?: true;
	/** Runs even while another command waits for its answer. */
	isUrgent?: true;
}

/** Every command that needs a vacuum, used by the command-line tool and by the plugin page. */
export const VACUUM_COMMANDS: ReadonlyMap<string, VacuumCommand> = new Map<string, VacuumCommand>([
	['status', { help: 'Raw status', run: cmdStatus }],
	['start', { help: 'Start cleaning the whole floor', run: cmdStart, actsOnVacuum: true }],
	['stop', { help: 'Stop cleaning', run: cmdStop, actsOnVacuum: true, isUrgent: true }],
	['pause', { help: 'Pause cleaning', run: cmdPause, actsOnVacuum: true, isUrgent: true }],
	['resume', { help: 'Resume cleaning', run: cmdResume, actsOnVacuum: true }],
	['ping', { help: 'Play a sound to find the vacuum', run: cmdPing, actsOnVacuum: true }],
	['clean-mode', { help: 'Suction, water and mop route', run: cmdCleanMode }],
	['consumable', { help: 'Brush and filter wear', run: cmdConsumable }],
	['room-info', { help: 'Rooms of the current floor', run: cmdRooms }],
	['map-info', { help: 'All floors (V1: with their rooms)', run: cmdMapInfo }],
	['legacy-map-info', { help: 'V1: position and current room', run: cmdLegacyMapInfo }],
	['legacy-map-info-v2', { help: 'V1: map details', run: cmdLegacyMapInfoV2 }],
	['b01-pose-info', { help: 'Q7, Q10: position (experimental)', run: cmdB01PoseInfo }],
	['b01-map-info', { help: 'Q7, Q10: map test, up to 90 seconds', run: cmdB01MapInfo }],
	['scenes', { help: 'Routines; add --detail for all data', run: cmdScenes }],
	['network-info', { help: 'Wi-Fi details', run: cmdNetworkInfo }],
	['custom', { help: 'Send any Roborock request', run: cmdCustom, actsOnVacuum: true }],
]);
