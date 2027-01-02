import { LogLevel } from 'matterbridge/logger';
import { AnsiLogger } from 'matterbridge/logger';

import { cmdDevices } from './commands/devices.js';
import { cmdLogin } from './commands/login.js';
import { HELP_TEXT } from './help.js';
import { runCliCommand } from './runCliCommand.js';
import { loadSession } from './session.js';
import { parseArgs } from './utils.js';
import { VACUUM_COMMANDS } from './vacuumCommands.js';

export async function main(): Promise<void> {
	const args = parseArgs(process.argv.slice(2));
	const command = args['command'];

	const help = args['help'] === 'true';
	if (!command || command === 'help' || help) {
		console.log(HELP_TEXT);
		process.exit(command || help ? 0 : 1);
	}

	const debug = args['debug'] === 'true';
	const logger = AnsiLogger.create({ logName: 'CLI', logLevel: debug ? LogLevel.DEBUG : LogLevel.WARN });

	try {
		if (command === 'login') {
			await cmdLogin(logger);
			return;
		}

		const session = loadSession();
		if (!session) {
			console.error('No session found. Run: npm run cli -- --command login');
			process.exit(1);
		}

		if (command === 'devices') {
			await cmdDevices(session, logger);
			return;
		}

		const duid = args['duid'];
		if (!duid) {
			console.error(`--duid is required for command: ${command}`);
			process.exit(1);
		}

		const vacuumCommand = VACUUM_COMMANDS.get(command);
		if (!vacuumCommand) {
			console.error(`Unknown command: ${command}\n\n${HELP_TEXT}`);
			process.exit(1);
		}

		const device = session.devices.find((d) => d.duid === duid);
		if (!device) throw new Error(`Device not found: ${duid}`);

		await runCliCommand(vacuumCommand, device, session, args, logger);
	} catch (err) {
		console.error('Error:', err instanceof Error ? err.message : String(err));
		process.exit(1);
	}
}
