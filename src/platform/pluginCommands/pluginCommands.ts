import { MESSAGE_TIMEOUT_MS } from '../../constants/index.js';
import type { Device } from '../../roborockCommunication/models/index.js';
import { buildStatusReport } from '../statusPage/statusReport.js';
import type { StatusSnapshot, StatusSources, VacuumCard } from '../statusPage/statusSnapshot.js';
import { buildStatusSnapshot } from '../statusPage/statusSnapshot.js';
import type { ConsumableReading } from './consumableCommand.js';
import { formatConsumables, readConsumables } from './consumableCommand.js';

export interface CommandAnswer {
	output: string;
	failed?: true;
}

interface Command {
	maxWords: number;
	answer: (word: string | undefined) => CommandAnswer | Promise<CommandAnswer>;
}

const MAX_COMMAND_LENGTH = 200;

const HELP = [
	'help          Show this list',
	'diagnose      Report for GitHub',
	'devices       Your vacuums, numbered',
	'consumable    Brush and filter wear',
	'consumable 1  Only vacuum 1',
	'clear         Empty this screen',
].join('\n');

const NO_VACUUMS = 'No vacuums to show.';

const fail = (output: string): CommandAnswer => ({ output, failed: true });

const failNotice = ({ notice }: StatusSnapshot): CommandAnswer | undefined =>
	notice ? fail(`${notice.title}. ${notice.text}`) : undefined;

/** The fixed list of read-only commands a user can type. */
export class PluginCommands {
	private isReadingConsumables = false;

	private readonly commands: ReadonlyMap<string, Command> = new Map<string, Command>([
		['help', { maxWords: 0, answer: () => ({ output: HELP }) }],
		['diagnose', { maxWords: 0, answer: () => this.diagnose() }],
		['devices', { maxWords: 0, answer: () => this.listDevices() }],
		['consumable', { maxWords: 1, answer: (word) => this.consumable(word) }],
	]);

	constructor(private readonly sources: StatusSources) {}

	public async run(line: string): Promise<CommandAnswer> {
		if (line.length > MAX_COMMAND_LENGTH) return fail('The command is too long.');

		const [name, ...words] = line.trim().toLowerCase().split(/\s+/);
		if (!name) return fail('Type help to see the list.');

		const command = this.commands.get(name);
		if (!command) return fail(`Unknown command: ${name}. Type help to see the list.`);
		if (words.length > command.maxWords) {
			return fail(`Too many words after ${name}. Type help to see how to use it.`);
		}

		return command.answer(words[0]);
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

		// Same order as `devices`
		const devices = [...this.sources.registry.robotsMap.values()].map((robot) => robot.device);
		let chosen: Device | undefined;
		if (word !== undefined) {
			chosen = /^\d+$/.test(word) ? devices[Number(word) - 1] : undefined;
			if (!chosen) return fail(`There is no vacuum ${word}. Type devices to see the numbers.`);
		} else if (devices.length === 0) {
			return { output: NO_VACUUMS };
		}

		if (this.isReadingConsumables) {
			return fail('Another consumable command is still running. Wait for its answer.');
		}
		this.isReadingConsumables = true;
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
			this.isReadingConsumables = false;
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
