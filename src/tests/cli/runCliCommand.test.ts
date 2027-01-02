import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { main } from '../../cli/main.js';
import { runCliCommand } from '../../cli/runCliCommand.js';
import type { CliSession } from '../../cli/types.js';
import type { VacuumCommand } from '../../cli/vacuumCommands.js';
import { makeDevice } from '../helpers/statusSources.js';
import { asPartial, createMockLogger } from '../helpers/testUtils.js';

const mockConnectDevice = vi.fn();
const mockLoadSession = vi.fn();

vi.mock('../../cli/connection.js', () => ({
	connectDevice: (...args: unknown[]) => mockConnectDevice(...args),
}));

vi.mock('../../cli/session.js', () => ({
	loadSession: () => mockLoadSession(),
	saveSession: vi.fn(),
}));

function createMockConnection() {
	return {
		clientRouter: { disconnect: vi.fn().mockResolvedValue(undefined) },
		dispatcher: { startCleaning: vi.fn().mockResolvedValue(undefined) },
	};
}

const connectingCommand: VacuumCommand = {
	help: 'test',
	run: async ({ connect }) => {
		await connect();
	},
};

describe('runCliCommand', () => {
	const device = makeDevice('duid-1');
	const session = asPartial<CliSession>({ devices: [device] });
	let logger: ReturnType<typeof createMockLogger>;
	let connection: ReturnType<typeof createMockConnection>;

	beforeEach(() => {
		vi.clearAllMocks();
		logger = createMockLogger();
		connection = createMockConnection();
		mockConnectDevice.mockResolvedValue(connection);
	});

	it('should close the connection when the command succeeds', async () => {
		await runCliCommand(connectingCommand, device, session, {}, logger);

		expect(mockConnectDevice).toHaveBeenCalledWith('duid-1', session, logger, false);
		expect(connection.clientRouter.disconnect).toHaveBeenCalledTimes(1);
	});

	it('should close the connection and reject when the command throws', async () => {
		const command: VacuumCommand = {
			help: 'test',
			run: async ({ connect }) => {
				await connect();
				throw new Error('device offline');
			},
		};

		await expect(runCliCommand(command, device, session, {}, logger)).rejects.toThrow('device offline');

		expect(connection.clientRouter.disconnect).toHaveBeenCalledTimes(1);
	});

	it('should close nothing when the command never connects', async () => {
		await runCliCommand({ help: 'test', run: async () => undefined }, device, session, {}, logger);

		expect(mockConnectDevice).not.toHaveBeenCalled();
		expect(connection.clientRouter.disconnect).not.toHaveBeenCalled();
	});

	it('should pass the local option on', async () => {
		await runCliCommand(connectingCommand, device, session, { local: 'true' }, logger);

		expect(mockConnectDevice).toHaveBeenCalledWith('duid-1', session, logger, true);
	});

	describe('main', () => {
		const argv = process.argv;
		let errorSpy: ReturnType<typeof vi.spyOn>;
		let logSpy: ReturnType<typeof vi.spyOn>;
		let exitSpy: ReturnType<typeof vi.spyOn>;

		beforeEach(() => {
			mockLoadSession.mockReturnValue(session);
			errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
			logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);
			exitSpy = vi.spyOn(process, 'exit').mockImplementation(() => {
				throw new Error('exit');
			});
		});

		afterEach(() => {
			process.argv = argv;
			errorSpy.mockRestore();
			logSpy.mockRestore();
			exitSpy.mockRestore();
		});

		const runMain = (...args: string[]): Promise<void> => {
			process.argv = ['node', 'cli.js', ...args];
			return main();
		};

		it('should run a table command on the device and close the connection', async () => {
			await runMain('--command', 'start', '--duid', 'duid-1');

			expect(connection.dispatcher.startCleaning).toHaveBeenCalledWith('duid-1');
			expect(connection.clientRouter.disconnect).toHaveBeenCalledTimes(1);
			expect(exitSpy).not.toHaveBeenCalled();
		});

		it('should fail with "Device not found" and never connect when the id is unknown', async () => {
			await expect(runMain('--command', 'start', '--duid', 'missing')).rejects.toThrow('exit');

			expect(errorSpy).toHaveBeenCalledWith('Error:', 'Device not found: missing');
			expect(mockConnectDevice).not.toHaveBeenCalled();
		});

		it('should fail when the command is unknown', async () => {
			await expect(runMain('--command', 'nope', '--duid', 'duid-1')).rejects.toThrow('exit');

			expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('Unknown command: nope'));
			expect(exitSpy).toHaveBeenCalledWith(1);
			expect(mockConnectDevice).not.toHaveBeenCalled();
		});
	});
});
