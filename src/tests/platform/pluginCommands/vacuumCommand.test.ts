import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { VACUUM_COMMANDS, type VacuumCommand } from '../../../cli/vacuumCommands.js';
import { parseVacuumRequest, runVacuumCommand } from '../../../platform/pluginCommands/vacuumCommand.js';
import type { DeviceConnection } from '../../../roborockCommunication/routing/deviceConnection.js';
import type { RoborockService } from '../../../services/roborockService.js';
import { makeDevice, makeService } from '../../helpers/statusSources.js';
import { asType } from '../../helpers/testUtils.js';

const NO_METHOD = 'Type a request after custom, for example: custom 1 get_prop ["get_status"]';
const NOT_A_NAME = 'That is not a request name. Example: custom 1 get_prop ["get_status"]';

describe('parseVacuumRequest', () => {
	it.each([
		['', undefined],
		['1', '1'],
	])('should read "%s" after status', (rest, word) => {
		expect(parseVacuumRequest('status', rest)).toEqual({ word, options: {} });
	});

	it('should return a text when status has two words', () => {
		expect(parseVacuumRequest('status', '1 2')).toBe('Too many words after status. Type help to see how to use it.');
	});

	it.each([
		['1 --detail', '1'],
		['--detail', undefined],
		['--detail 1', '1'],
		['—detail 1', '1'],
	])('should read "%s" after scenes', (rest, word) => {
		expect(parseVacuumRequest('scenes', rest)).toEqual({ word, options: { detail: 'true' } });
	});

	it.each([
		['1 get_prop ["get_status"]', '1', { method: 'get_prop', params: '["get_status"]' }],
		['get_prop ["get_status"]', undefined, { method: 'get_prop', params: '["get_status"]' }],
		['1 set_custom_mode [102] --send', '1', { method: 'set_custom_mode', params: '[102]', send: 'true' }],
		['1 app_start --send', '1', { method: 'app_start', send: 'true' }],
		['1 Set_Name {"Name": "My Home"}', '1', { method: 'Set_Name', params: '{"Name": "My Home"}' }],
		['1 set_prop ["--send"]', '1', { method: 'set_prop', params: '["--send"]' }],
		['1 get_prop [“get_status”]', '1', { method: 'get_prop', params: '["get_status"]' }],
		['1 app_start —send', '1', { method: 'app_start', send: 'true' }],
	])('should read "%s" after custom', (rest, word, options) => {
		expect(parseVacuumRequest('custom', rest)).toEqual({ word, options });
	});

	it.each([
		['', NO_METHOD],
		['1', NO_METHOD],
		['1 --send', NO_METHOD],
		['1 {}', NOT_A_NAME],
		['1 a;b', NOT_A_NAME],
		[`1 ${'a'.repeat(65)}`, NOT_A_NAME],
	])('should return a text for custom "%s"', (rest, text) => {
		expect(parseVacuumRequest('custom', rest)).toBe(text);
	});

	it.each(['get_homesec_connect_password', 'get_turn_server', 'get_serial_number', 'GET_TOKEN'])(
		'should refuse %s unless it is only sent',
		(method) => {
			expect(parseVacuumRequest('custom', `1 ${method}`)).toBe(
				`The answer of ${method} can hold a password or a serial number, so it is not shown here. Add --send to send it without an answer.`,
			);
			expect(parseVacuumRequest('custom', `1 ${method} --send`)).toEqual({
				word: '1',
				options: { method, send: 'true' },
			});
		},
	);
});

describe('runVacuumCommand', () => {
	const device = makeDevice('duid-1', { name: 'Upstairs' });
	const clientRouter = { disconnect: vi.fn() };
	const dispatcher = {
		startCleaning: vi.fn(),
		stopCleaning: vi.fn(),
		pauseCleaning: vi.fn(),
		resumeCleaning: vi.fn(),
		findMyRobot: vi.fn(),
		sendCustomMessage: vi.fn(),
		getCustomMessage: vi.fn(),
	};
	let service: RoborockService;

	beforeEach(() => {
		vi.clearAllMocks();
		service = makeService({
			getDeviceConnection: vi.fn(() => asType<DeviceConnection>({ clientRouter, dispatcher })),
			getScenes: vi.fn().mockResolvedValue([]),
		});
	});

	afterEach(() => {
		vi.clearAllMocks();
	});

	const custom = (run: VacuumCommand['run']): VacuumCommand => ({ help: 'test', run });
	const command = (name: string): VacuumCommand => asType<VacuumCommand>(VACUUM_COMMANDS.get(name));

	it('should collect log and error lines in order and mark the answer as failed', async () => {
		const answer = await runVacuumCommand(
			custom(async ({ output }) => {
				output.log('first');
				output.error('second:', 'why');
				output.log('third');
			}),
			device,
			{},
			service,
		);

		expect(answer).toEqual({ output: 'first\nsecond: why\nthird', failed: true });
	});

	it('should format objects as the console does', async () => {
		const answer = await runVacuumCommand(
			custom(async ({ output }) => output.log('\nRobot position:', { x: 1, y: 2 })),
			device,
			{},
			service,
		);

		expect(answer).toEqual({ output: 'Robot position: { x: 1, y: 2 }' });
	});

	it('should read the scenes of the home of the vacuum', async () => {
		const answer = await runVacuumCommand(command('scenes'), { ...device, rrHomeId: 42 }, {}, service);

		expect(service.getScenes).toHaveBeenCalledWith(42);
		expect(answer).toEqual({ output: 'No scenes found.' });
	});

	it('should say there are no scenes when there is no service', async () => {
		await expect(runVacuumCommand(command('scenes'), device, {}, undefined)).resolves.toEqual({
			output: 'No scenes found.',
		});
	});

	it.each(['start', 'stop', 'pause', 'resume', 'ping', 'custom'])(
		'should send nothing for %s when the vacuum is not connected',
		async (name) => {
			service.getConnectionRoute = vi.fn().mockReturnValue('none');

			for (const current of [service, undefined]) {
				const answer = await runVacuumCommand(command(name), device, { method: 'app_start' }, current);

				expect(answer).toEqual({ output: 'Upstairs is not connected right now.', failed: true });
			}
			for (const method of Object.values(dispatcher)) expect(method).not.toHaveBeenCalled();
			expect(service.getDeviceConnection).not.toHaveBeenCalled();
		},
	);

	it('should give a failed answer when getDeviceConnection throws', async () => {
		service.getDeviceConnection = vi.fn(() => {
			throw new Error('No message client');
		});

		await expect(runVacuumCommand(command('start'), device, {}, service)).resolves.toEqual({
			output: 'No message client',
			failed: true,
		});
	});

	it('should give a failed answer and keep the connection when a command throws', async () => {
		dispatcher.startCleaning.mockRejectedValueOnce(new Error('send failed'));

		await expect(runVacuumCommand(command('start'), device, {}, service)).resolves.toEqual({
			output: 'send failed',
			failed: true,
		});
		expect(clientRouter.disconnect).not.toHaveBeenCalled();
	});

	it('should say Unknown error when something else than an error is thrown', async () => {
		const answer = await runVacuumCommand(
			custom(() => Promise.reject(asType<Error>('text'))),
			device,
			{},
			service,
		);

		expect(answer).toEqual({ output: 'Unknown error', failed: true });
	});
});
