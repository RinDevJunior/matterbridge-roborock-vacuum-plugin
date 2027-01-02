import { VACUUM_COMMANDS, type VacuumCommand } from '../../cli/vacuumCommands.js';
import { MESSAGE_TIMEOUT_MS } from '../../constants/index.js';
import type { Device } from '../../roborockCommunication/models/index.js';
import { buildStatusReport } from '../statusPage/statusReport.js';
import type { StatusSnapshot, StatusSources, VacuumCard } from '../statusPage/statusSnapshot.js';
import { buildStatusSnapshot } from '../statusPage/statusSnapshot.js';
import { hidePrivateValues } from './answerPrivacy.js';
import type { ConsumableReading } from './consumableCommand.js';
import { formatConsumables, readConsumables } from './consumableCommand.js';
import { parseVacuumRequest, runVacuumCommand } from './vacuumCommand.js';

export interface CommandAnswer {
	output: string;
	failed?: true;
}

interface Command {
	maxWords: number;
	answer: (word: string | undefined) => CommandAnswer | Promise<CommandAnswer>;
}

const MAX_COMMAND_LENGTH = 2000;

const helpRow = (name: string, text: string): string => `${name.padEnd(20)}${text}`;

const HELP = [
	helpRow('help', 'Show this list'),
	helpRow('diagnose', 'Report for GitHub'),
	helpRow('devices', 'Your vacuums, numbered'),
	helpRow('consumable', 'Brush and filter wear'),
	helpRow('consumable 1', 'Only vacuum 1'),
	...[...VACUUM_COMMANDS].filter(([name]) => name !== 'consumable').map(([name, { help }]) => helpRow(name, help)),
	helpRow('clear', 'Empty this screen'),
	'',
	'Add the vacuum number, for example: status 1. With one vacuum you can leave it out.',
	'custom 1 get_prop ["get_status"]  waits for the answer. Add --send at the end to only send.',
].join('\n');

const NO_VACUUMS = 'No vacuums to show.';
const BUSY = 'Another command is still running. Wait for its answer.';

const fail = (output: string): CommandAnswer => ({ output, failed: true });

const failNotice = ({ notice }: StatusSnapshot): CommandAnswer | undefined =>
	notice ? fail(`${notice.title}. ${notice.text}`) : undefined;

/** The commands a user can type in the terminal of the plugin page. */
export class PluginCommands {
	private isAsking = false;

	private readonly commands: ReadonlyMap<string, Command> = new Map<string, Command>([
		['help', { maxWords: 0, answer: () => ({ output: HELP }) }],
		['diagnose', { maxWords: 0, answer: () => this.diagnose() }],
		['devices', { maxWords: 0, answer: () => this.listDevices() }],
		['consumable', { maxWords: 1, answer: (word) => this.consumable(word) }],
	]);

	constructor(private readonly sources: StatusSources) {}

	public async run(line: string): Promise<CommandAnswer> {
		if (line.length > MAX_COMMAND_LENGTH) return fail('The command is too long.');

		const text = line.trim();
		const typed = text.split(/\s+/, 1)[0];
		const name = typed.toLowerCase();
		const rest = text.slice(typed.length).trim();
		if (!name) return fail('Type help to see the list.');

		const command = this.commands.get(name);
		if (command) {
			const words = rest ? rest.toLowerCase().split(/\s+/) : [];
			if (words.length > command.maxWords) {
				return fail(`Too many words after ${name}. Type help to see how to use it.`);
			}
			return command.answer(words[0]);
		}

		if (name === 'login') {
			return fail('The plugin logs in by itself. To change the login, open the plugin settings in Matterbridge.');
		}

		const vacuumCommand = VACUUM_COMMANDS.get(name);
		if (!vacuumCommand) return fail(`Unknown command: ${name}. Type help to see the list.`);

		return this.runOnVacuum(name, vacuumCommand, rest);
	}

	private async runOnVacuum(name: string, command: VacuumCommand, rest: string): Promise<CommandAnswer> {
		const problem = failNotice(buildStatusSnapshot(this.sources, Date.now()));
		if (problem) return problem;

		const request = parseVacuumRequest(name, rest);
		if (typeof request === 'string') return fail(request);

		const devices = this.numberedDevices();
		let chosen: Device;
		if (request.word !== undefined) {
			const found = this.findByNumber(devices, request.word);
			if (typeof found === 'string') return fail(found);
			chosen = found;
		} else {
			if (devices.length === 0) return fail(NO_VACUUMS);
			if (devices.length > 1) {
				return fail(`You have ${devices.length} vacuums. Add the number, for example: ${name} 1`);
			}
			chosen = devices[0];
		}

		if (!command.isUrgent) {
			if (this.isAsking) return fail(BUSY);
			this.isAsking = true;
		}
		try {
			// Never the parameters: they can hold private values
			const action = name === 'custom' ? `custom ${request.options['method']}` : name;
			if (command.actsOnVacuum) {
				this.sources.log.notice(`Terminal: ${action} requested for ${chosen.name}`);
			}
			const answer = await runVacuumCommand(command, chosen, request.options, this.sources.roborockService);
			if (command.actsOnVacuum && answer.failed) {
				this.sources.log.notice(`Terminal: ${action} failed for ${chosen.name}`);
			}
			const known = [...devices, ...this.sources.discovery.devices];
			return { ...answer, output: hidePrivateValues(answer.output, known) };
		} finally {
			if (!command.isUrgent) this.isAsking = false;
		}
	}

	/** Same order as `devices` */
	private numberedDevices(): Device[] {
		return [...this.sources.registry.robotsMap.values()].map((robot) => robot.device);
	}

	/** Returns a text when there is no vacuum with this number. */
	private findByNumber(devices: Device[], word: string): Device | string {
		const device = /^\d+$/.test(word) ? devices[Number(word) - 1] : undefined;
		return device ?? `There is no vacuum ${word}. Type devices to see the numbers.`;
	}

	private diagnose(): CommandAnswer {
		const snapshot = buildStatusSnapshot(this.sources, Date.now());
		return { output: buildStatusReport(snapshot, this.sources) };
	}

	private listDevices(): CommandAnswer {
		const snapshot = buildStatusSnapshot(this.sources, Date.now());
		const problem = failNotice(snapshot);
		if (problem) return problem;
		if (snapshot.vacuums.length === 0) return { output: NO_VACUUMS };

		return { output: snapshot.vacuums.map((card, index) => describeCard(card, index + 1)).join('\n') };
	}

	private async consumable(word: string | undefined): Promise<CommandAnswer> {
		const problem = failNotice(buildStatusSnapshot(this.sources, Date.now()));
		if (problem) return problem;

		const devices = this.numberedDevices();
		let chosen: Device | undefined;
		if (word !== undefined) {
			const found = this.findByNumber(devices, word);
			if (typeof found === 'string') return fail(found);
			chosen = found;
		} else if (devices.length === 0) {
			return { output: NO_VACUUMS };
		}

		if (this.isAsking) return fail(BUSY);
		this.isAsking = true;
		try {
			if (chosen) return await this.readOne(chosen, Number(word));

			const blocks = await Promise.all(
				devices.map(async (device, index) => {
					const reading = await readConsumables(this.sources.roborockService, device);
					return describeReading(device, index + 1, reading);
				}),
			);
			return { output: blocks.join('\n') };
		} finally {
			this.isAsking = false;
		}
	}

	private async readOne(device: Device, number: number): Promise<CommandAnswer> {
		const reading = await readConsumables(this.sources.roborockService, device);

		switch (reading.kind) {
			case 'status':
				return { output: describeReading(device, number, reading) };
			case 'noAnswer':
				return fail(
					`${device.name} did not answer within ${MESSAGE_TIMEOUT_MS / 1000} seconds. Check that it is switched on and on the network.`,
				);
			case 'notConnected':
				return fail(`${device.name} is not connected right now.`);
			case 'notSupported':
				return fail(`${device.name}: this model does not report brush and filter wear.`);
		}
	}
}

const LIST_TEXTS = {
	noAnswer: 'No answer',
	notConnected: 'Not connected',
	notSupported: 'This model does not report brush and filter wear.',
} as const;

function describeReading(device: Device, number: number, reading: ConsumableReading): string {
	const lines = reading.kind === 'status' ? formatConsumables(reading.status) : [LIST_TEXTS[reading.kind]];
	return [`${number}  ${device.name}`, ...lines.map((line) => `   ${line}`)].join('\n');
}

/** Leaves out `detail`, which can hold a room name. */
function describeCard(card: VacuumCard, number: number): string {
	const battery = card.battery === null ? '' : `, ${card.battery}%`;
	return [
		`${number}  ${card.name}`,
		`   ${card.productName ?? card.model}, ${card.state}${battery}`,
		`   ${card.connection.label}`,
	].join('\n');
}
