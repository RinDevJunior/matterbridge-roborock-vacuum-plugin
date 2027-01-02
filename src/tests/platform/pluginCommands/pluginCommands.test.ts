import { RvcOperationalState } from 'matterbridge/matter/clusters';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { VACUUM_COMMANDS } from '../../../cli/vacuumCommands.js';
import type { ConsumableStatus } from '../../../model/ConsumableStatus.js';
import { PluginCommands } from '../../../platform/pluginCommands/pluginCommands.js';
import { readStatusPage } from '../../../platform/statusPage/statusPage.js';
import type { StatusSources } from '../../../platform/statusPage/statusSnapshot.js';
import { Q10RequestCode } from '../../../roborockCommunication/enums/Q10RequestCode.js';
import { type Device, type DeviceModel, Protocol } from '../../../roborockCommunication/models/index.js';
import type { DeviceConnection } from '../../../roborockCommunication/routing/deviceConnection.js';
import type { RoborockService } from '../../../services/roborockService.js';
import { createFakeRouter } from '../../helpers/commandContext.js';
import { buildEncryptedV1MapPayload, buildLegacyMapBuffer } from '../../helpers/legacyMapFixture.js';
import {
	makeArea,
	makeDevice,
	makeRobot,
	makeSecretDevice,
	makeSecretSources,
	makeService,
	makeSources,
	NOW,
	secret,
	SECRET_IP,
	SECRET_MARK,
	type SourcesOptions,
} from '../../helpers/statusSources.js';
import { asType } from '../../helpers/testUtils.js';

const FULL_STATUS: ConsumableStatus = { filterWorkTimeSec: 0, mainBrushWorkTimeSec: 3600 };
const BUSY = 'Another command is still running. Wait for its answer.';

const DOCKED = { operationalState: RvcOperationalState.OperationalState.Docked };

function createMockConsumableRead() {
	return vi.fn<RoborockService['getConsumableStatus']>().mockResolvedValue(FULL_STATUS);
}

function makeVacuum(duid: string, name: string, overrides: Partial<Device> = {}) {
	return makeRobot(DOCKED, { device: makeDevice(duid, { name, ...overrides }) });
}

/** A request that stays open until the test ends it. */
function makePendingAnswer() {
	let resolve: (status: ConsumableStatus | undefined) => void = () => undefined;
	let reject: (error: Error) => void = () => undefined;
	const promise = new Promise<ConsumableStatus | undefined>((onResolve, onReject) => {
		resolve = onResolve;
		reject = onReject;
	});
	return { promise, resolve, reject };
}

describe('PluginCommands', () => {
	let getConsumableStatus: ReturnType<typeof createMockConsumableRead>;

	beforeEach(() => {
		vi.clearAllMocks();
		getConsumableStatus = createMockConsumableRead();
	});

	function makeCommandSources(options: SourcesOptions = {}): StatusSources {
		return makeSources({
			robots: [makeVacuum('duid-1', 'Upstairs'), makeVacuum('duid-2', 'Downstairs')],
			roborockService: makeService({ getSupportedAreas: vi.fn().mockReturnValue([]), getConsumableStatus }),
			...options,
		});
	}

	const makeCommands = (options: SourcesOptions = {}) => new PluginCommands(makeCommandSources(options));

	describe('help and parsing', () => {
		it('should list every command', async () => {
			const answer = await makeCommands().run('help');

			expect(answer.failed).toBeUndefined();
			const names = answer.output.split('\n').map((line) => line.split(/\s+/)[0]);
			const table = [...VACUUM_COMMANDS.keys()].filter((name) => name !== 'consumable');
			const own = ['help', 'diagnose', 'devices', 'consumable', 'consumable'];
			expect(names.slice(0, names.indexOf(''))).toEqual([...own, ...table, 'clear']);
		});

		it('should accept upper case and extra spaces', async () => {
			const commands = makeCommands();

			expect(await commands.run('  DEVICES  ')).toEqual(await commands.run('devices'));
		});

		it.each([
			['', 'Type help to see the list.'],
			['   ', 'Type help to see the list.'],
			['nope', 'Unknown command: nope. Type help to see the list.'],
			['__proto__', 'Unknown command: __proto__. Type help to see the list.'],
			['constructor', 'Unknown command: constructor. Type help to see the list.'],
			['get_status', 'Unknown command: get_status. Type help to see the list.'],
			['app_start', 'Unknown command: app_start. Type help to see the list.'],
			['clear', 'Unknown command: clear. Type help to see the list.'],
		])('should fail and call no service method when the line is "%s"', async (line, output) => {
			const roborockService = makeService({ getConsumableStatus });

			const answer = await makeCommands({ roborockService }).run(line);

			expect(answer).toEqual({ output, failed: true });
			expect(roborockService.getConnectionRoute).not.toHaveBeenCalled();
			expect(getConsumableStatus).not.toHaveBeenCalled();
		});

		it('should accept a line of 2000 characters', async () => {
			expect((await makeCommands().run('help'.padEnd(2000))).failed).toBeUndefined();
		});

		it('should fail when the line has 2001 characters', async () => {
			expect(await makeCommands().run('help'.padEnd(2001))).toEqual({
				output: 'The command is too long.',
				failed: true,
			});
		});

		it.each([
			['help x', 'help'],
			['diagnose 1', 'diagnose'],
			['devices 1', 'devices'],
			['consumable 1 2', 'consumable'],
		])('should fail when "%s" has too many words', async (line, name) => {
			const answer = await makeCommands().run(line);

			expect(answer).toEqual({
				output: `Too many words after ${name}. Type help to see how to use it.`,
				failed: true,
			});
			expect(getConsumableStatus).not.toHaveBeenCalled();
		});
	});

	describe('diagnose', () => {
		beforeEach(() => {
			vi.useFakeTimers();
			vi.setSystemTime(NOW);
		});

		afterEach(() => {
			vi.useRealTimers();
		});

		it.each([
			['running', {}],
			['starting', { finished: false }],
		])('should return the status page report while %s', async (state, options) => {
			const sources = makeCommandSources(options);

			const answer = await new PluginCommands(sources).run('diagnose');

			expect(answer).toEqual({ output: readStatusPage(sources, 'GET', 'status')?.report });
			expect(answer.output).toContain(`State: ${state}`);
		});

		it('should have no vacuum, room or floor name', async () => {
			const roborockService = makeService({
				getSupportedAreas: vi.fn().mockReturnValue([makeArea(1, 0, 'Kitchen')]),
			});

			const answer = await makeCommands({ roborockService }).run('diagnose');

			for (const name of ['Upstairs', 'Downstairs', 'Kitchen']) expect(answer.output).not.toContain(name);
		});
	});

	describe('devices', () => {
		it('should number the vacuums with model, state, battery and connection', async () => {
			const first = makeRobot(
				{ ...DOCKED, batPercentRemaining: 152 },
				{ device: makeDevice('duid-1', { name: 'Upstairs' }), lastHeardAt: Date.now() },
			);
			const second = makeVacuum('duid-2', 'Downstairs', { productId: 'other' });
			second.lastHeardAt = Date.now();

			const answer = await makeCommands({ robots: [first, second] }).run('devices');

			expect(answer.failed).toBeUndefined();
			const lines = answer.output.split('\n');
			expect(lines).toHaveLength(6);
			expect(lines[0]).toBe('1  Upstairs');
			expect(lines[1]).toMatch(/^ {3}Roborock S8, .+, 76%$/);
			expect(lines[2]).toBe('   Local network');
			expect(lines[3]).toBe('2  Downstairs');
			expect(lines[4]).toMatch(/^ {3}roborock\.vacuum\.a51, [^,%]+$/);
		});

		it('should not show the room name while cleaning', async () => {
			const robot = makeRobot(
				{ operationalState: RvcOperationalState.OperationalState.Running, currentArea: 1 },
				{ lastHeardAt: Date.now() },
			);
			const roborockService = makeService({
				getSupportedAreas: vi.fn().mockReturnValue([makeArea(1, 0, 'Kitchen')]),
			});

			const answer = await makeCommands({ robots: [robot], roborockService }).run('devices');

			expect(answer.output).not.toContain('Kitchen');
		});
	});

	describe('devices and consumable without vacuums to ask', () => {
		it.each(['devices', 'consumable'])('should say there are no vacuums for %s', async (line) => {
			expect(await makeCommands({ robots: [] }).run(line)).toEqual({ output: 'No vacuums to show.' });
		});

		it('should fail for a vacuum number when there are no vacuums', async () => {
			const answer = await makeCommands({ robots: [] }).run('consumable 1');

			expect(answer).toEqual({ output: 'There is no vacuum 1. Type devices to see the numbers.', failed: true });
		});

		it.each([
			['devices', 'starting', { finished: false }],
			['consumable', 'starting', { finished: false }],
			['devices', 'login failed', { completed: false, problem: 'login' as const }],
			['consumable', 'login failed', { completed: false, problem: 'login' as const }],
		])('should fail with the notice for %s when %s', async (line, _state, options) => {
			const sources = makeCommandSources(options);
			const notice = readStatusPage(sources, 'GET', 'status')?.notice;

			const answer = await new PluginCommands(sources).run(line);

			expect(notice).toBeDefined();
			expect(answer).toEqual({ output: `${notice?.title}. ${notice?.text}`, failed: true });
			expect(getConsumableStatus).not.toHaveBeenCalled();
		});
	});

	describe('consumable', () => {
		it('should ask each vacuum once and list both', async () => {
			const answer = await makeCommands().run('consumable');

			expect(answer).toEqual({
				output: [
					'1  Upstairs',
					'   Main brush     1.0 h used',
					'   Filter        100% left',
					'2  Downstairs',
					'   Main brush     1.0 h used',
					'   Filter        100% left',
				].join('\n'),
			});
			expect(getConsumableStatus.mock.calls).toEqual([['duid-1'], ['duid-2']]);
		});

		it('should show No answer for one vacuum and the values of the other', async () => {
			getConsumableStatus.mockResolvedValueOnce(undefined);

			const answer = await makeCommands().run('consumable');

			expect(answer.failed).toBeUndefined();
			expect(answer.output).toContain('1  Upstairs\n   No answer\n2  Downstairs\n   Main brush');
		});

		it('should show the other texts in the list', async () => {
			const q7 = makeDevice('duid-2', { name: 'Seven', pv: 'B01' });
			q7.specs.model = asType<DeviceModel>('roborock.vacuum.sc05');
			getConsumableStatus.mockRejectedValueOnce(new Error('no client'));

			const answer = await makeCommands({
				robots: [makeVacuum('duid-1', 'Upstairs'), makeRobot(DOCKED, { device: q7 })],
			}).run('consumable');

			expect(answer.output).toBe(
				'1  Upstairs\n   Not connected\n2  Seven\n   This model does not report brush and filter wear.',
			);
		});

		it('should ask only the numbered vacuum', async () => {
			const answer = await makeCommands().run('consumable 2');

			expect(answer.output).toMatch(/^2 {2}Downstairs\n {3}Main brush/);
			expect(getConsumableStatus).toHaveBeenCalledExactlyOnceWith('duid-2');
		});

		it.each(['0', '3', '1.0', '1e0', '-1', 'abc'])(
			'should fail and send nothing for vacuum number %s',
			async (word) => {
				const answer = await makeCommands().run(`consumable ${word}`);

				expect(answer).toEqual({
					output: `There is no vacuum ${word}. Type devices to see the numbers.`,
					failed: true,
				});
				expect(getConsumableStatus).not.toHaveBeenCalled();
			},
		);

		it('should fail with the waiting time when a single vacuum does not answer', async () => {
			getConsumableStatus.mockResolvedValueOnce(undefined);

			const answer = await makeCommands().run('consumable 1');

			expect(answer).toEqual({
				output: 'Upstairs did not answer within 10 seconds. Check that it is switched on and on the network.',
				failed: true,
			});
		});

		it('should fail when a single vacuum is not connected', async () => {
			getConsumableStatus.mockRejectedValueOnce(new Error('no client'));

			expect(await makeCommands().run('consumable 1')).toEqual({
				output: 'Upstairs is not connected right now.',
				failed: true,
			});
		});

		it('should fail when a single vacuum does not report wear', async () => {
			const q7 = makeDevice('duid-1', { name: 'Seven', pv: 'B01' });
			q7.specs.model = asType<DeviceModel>('roborock.vacuum.sc05');

			const answer = await makeCommands({ robots: [makeRobot(DOCKED, { device: q7 })] }).run('consumable 1');

			expect(answer).toEqual({ output: 'Seven: this model does not report brush and filter wear.', failed: true });
			expect(getConsumableStatus).not.toHaveBeenCalled();
		});

		it.each(['consumable', 'consumable 1'])('should refuse a second request while "%s" waits', async (first) => {
			const pending = makePendingAnswer();
			getConsumableStatus.mockReturnValue(pending.promise);
			const commands = makeCommands({ robots: [makeVacuum('duid-1', 'Upstairs')] });

			const waiting = commands.run(first);
			const second = await commands.run('consumable');

			expect(second).toEqual({ output: BUSY, failed: true });
			expect(getConsumableStatus).toHaveBeenCalledTimes(1);

			pending.resolve(FULL_STATUS);
			await waiting;
			getConsumableStatus.mockResolvedValue(FULL_STATUS);

			expect((await commands.run('consumable')).failed).toBeUndefined();
			expect(getConsumableStatus).toHaveBeenCalledTimes(2);
		});

		it('should accept a new request after the service call rejects', async () => {
			const pending = makePendingAnswer();
			getConsumableStatus.mockReturnValueOnce(pending.promise);
			const commands = makeCommands({ robots: [makeVacuum('duid-1', 'Upstairs')] });

			const waiting = commands.run('consumable');
			pending.reject(new Error('no client'));
			await waiting;

			expect((await commands.run('consumable 1')).failed).toBeUndefined();
		});

		it('should still answer help while a request waits', async () => {
			const pending = makePendingAnswer();
			getConsumableStatus.mockReturnValue(pending.promise);
			const commands = makeCommands();

			const waiting = commands.run('consumable');
			const help = await commands.run('help');

			expect(help.failed).toBeUndefined();
			pending.resolve(undefined);
			await waiting;
		});
	});

	describe('safety', () => {
		const LINES = ['help', 'diagnose', 'devices', 'consumable', 'consumable 1'];

		it('should only call service methods that read for its own commands', async () => {
			const allowed = [
				'getConnectionRoute',
				'getSupportedAreas',
				'getSupportedAreasIndexMap',
				'getSupportedMaps',
				'getProgress',
				'getConsumableStatus',
			];
			const used: string[] = [];
			const readers = makeService({
				getSupportedAreas: vi.fn().mockReturnValue([makeArea(1, 0, 'Kitchen')]),
				getConsumableStatus,
			});
			const roborockService = new Proxy(readers, {
				get(target, property, receiver): unknown {
					used.push(String(property));
					return Reflect.get(target, property, receiver);
				},
			});
			const robot = makeRobot({ operationalState: RvcOperationalState.OperationalState.Running, currentArea: 1 });
			const commands = makeCommands({ robots: [robot], roborockService });

			for (const line of LINES) await commands.run(line);

			expect(used).toContain('getConsumableStatus');
			expect(used.filter((name) => !allowed.includes(name))).toEqual([]);
		});

		it('should put no secret or IP address in any answer', async () => {
			const commands = new PluginCommands(makeSecretSources({ getConsumableStatus }));

			const answers: string[] = [];
			for (const line of LINES) answers.push((await commands.run(line)).output);

			expect(answers.join('\n')).toContain('Robby');
			expect(answers.join('\n')).not.toContain(SECRET_MARK);
			expect(answers.join('\n')).not.toContain(SECRET_IP);
		});

		it.each(['consumable', 'consumable 1'])(
			'should not show the device id when the request of "%s" rejects',
			async (line) => {
				getConsumableStatus.mockRejectedValue(new Error(`No client for ${secret('duid-a')}`));
				const commands = new PluginCommands(makeSecretSources({ getConsumableStatus }));

				const answer = await commands.run(line);

				expect(getConsumableStatus).toHaveBeenCalledWith(secret('duid-a'));
				expect(answer.output).not.toContain(SECRET_MARK);
			},
		);
	});

	describe('commands on a vacuum', () => {
		const NOT_LOGGED = 'The plugin logs in by itself. To change the login, open the plugin settings in Matterbridge.';
		let fake: ReturnType<typeof createFakeRouter>;
		let dispatcher: ReturnType<typeof createMockDispatcher>;

		function createMockDispatcher() {
			const send = () => vi.fn<(duid: string) => Promise<void>>().mockResolvedValue(undefined);
			return {
				getDeviceStatus: send(),
				startCleaning: send(),
				stopCleaning: send(),
				pauseCleaning: send(),
				resumeCleaning: send(),
				findMyRobot: send(),
				sendCustomMessage: vi.fn().mockResolvedValue(undefined),
				getCustomMessage: vi.fn().mockResolvedValue(['done']),
			};
		}

		beforeEach(() => {
			fake = createFakeRouter();
			dispatcher = createMockDispatcher();
		});

		afterEach(() => {
			vi.useRealTimers();
		});

		function setup(options: SourcesOptions = {}) {
			const roborockService = makeService({
				getSupportedAreas: vi.fn().mockReturnValue([]),
				getConsumableStatus,
				getDeviceConnection: vi.fn(() => asType<DeviceConnection>({ clientRouter: fake.clientRouter, dispatcher })),
			});
			const sources = makeCommandSources({ roborockService, ...options });
			return { sources, roborockService, commands: new PluginCommands(sources) };
		}

		const oneVacuum = () => ({ robots: [makeVacuum('duid-1', 'Upstairs')] });

		const expectNothingSent = () => {
			for (const method of Object.values(dispatcher)) expect(method).not.toHaveBeenCalled();
		};

		const answerStatus = (duid: string) =>
			fake.push(duid, { [Protocol.rpc_response]: { result: [{ state: 8, battery: 100 }] } });

		/** Holds `status` open until the test ends it. */
		function holdStatus() {
			const pending = makePendingAnswer();
			dispatcher.getDeviceStatus.mockReturnValueOnce(asType<Promise<void>>(pending.promise));
			const finish = () => {
				answerStatus('duid-1');
				pending.resolve(undefined);
			};
			return { finish, fail: pending.reject };
		}

		it('should ask for the number when there are two vacuums', async () => {
			const answer = await setup().commands.run('start');

			expect(answer).toEqual({ output: 'You have 2 vacuums. Add the number, for example: start 1', failed: true });
			expectNothingSent();
		});

		it('should use the only vacuum when there is no number', async () => {
			const answer = await setup(oneVacuum()).commands.run('start');

			expect(answer).toEqual({ output: 'Start cleaning sent.' });
			expect(dispatcher.startCleaning).toHaveBeenCalledExactlyOnceWith('duid-1');
		});

		it('should act only on the numbered vacuum', async () => {
			await setup().commands.run('start 2');

			expect(dispatcher.startCleaning).toHaveBeenCalledExactlyOnceWith('duid-2');
		});

		it.each(['0', '3', 'abc'])('should send nothing for start %s', async (word) => {
			const answer = await setup().commands.run(`start ${word}`);

			expect(answer).toEqual({
				output: `There is no vacuum ${word}. Type devices to see the numbers.`,
				failed: true,
			});
			expectNothingSent();
		});

		it('should say there are no vacuums', async () => {
			const answer = await setup({ robots: [] }).commands.run('start');

			expect(answer).toEqual({ output: 'No vacuums to show.', failed: true });
		});

		it('should return the parsing text and send nothing when the words make no sense', async () => {
			const answer = await setup().commands.run('start 1 2');

			expect(answer).toEqual({
				output: 'Too many words after start. Type help to see how to use it.',
				failed: true,
			});
			expectNothingSent();
		});

		it('should accept a command in upper case', async () => {
			dispatcher.getDeviceStatus.mockImplementationOnce(async (duid) => answerStatus(duid));

			const answer = await setup().commands.run('STATUS 1');

			expect(answer.failed).toBeUndefined();
			expect(answer.output).toContain('"state": 8');
		});

		it('should keep the capitals of a custom request', async () => {
			await setup().commands.run('CUSTOM 1 get_prop ["Get_Status"]');

			expect(dispatcher.getCustomMessage.mock.calls[0][1]).toMatchObject({
				method: 'get_prop',
				params: ['Get_Status'],
			});
		});

		it.each([
			['starting', { finished: false }],
			['login failed', { completed: false, problem: 'login' as const }],
		])('should return the notice and send nothing when %s', async (_state, options) => {
			const { sources, commands } = setup(options);
			const notice = readStatusPage(sources, 'GET', 'status')?.notice;

			const answer = await commands.run('start 1');

			expect(answer).toEqual({ output: `${notice?.title}. ${notice?.text}`, failed: true });
			expectNothingSent();
		});

		it.each(['consumable', 'status 1', 'start 1'])('should refuse %s while status waits', async (line) => {
			const held = holdStatus();
			const { commands } = setup();

			const waiting = commands.run('status 1');
			const answer = await commands.run(line);
			held.finish();

			expect(answer).toEqual({ output: BUSY, failed: true });
			expect(dispatcher.startCleaning).not.toHaveBeenCalled();
			expect(getConsumableStatus).not.toHaveBeenCalled();
			expect((await waiting).failed).toBeUndefined();
			expect((await commands.run('start 1')).failed).toBeUndefined();
		});

		it.each([
			['stop 1', 'stopCleaning' as const],
			['pause 1', 'pauseCleaning' as const],
		])('should send %s while status waits and stay busy', async (line, method) => {
			const held = holdStatus();
			const { commands } = setup();

			const waiting = commands.run('status 1');
			const urgent = await commands.run(line);
			const help = await commands.run('help');
			const other = await commands.run('start 1');
			held.finish();
			await waiting;

			expect(urgent.failed).toBeUndefined();
			expect(help.failed).toBeUndefined();
			expect(other).toEqual({ output: BUSY, failed: true });
			expect(dispatcher[method]).toHaveBeenCalledExactlyOnceWith('duid-1');
		});

		it('should accept a new command after one throws', async () => {
			vi.useFakeTimers();
			dispatcher.getDeviceStatus.mockRejectedValueOnce(new Error('send failed'));
			const { commands } = setup();

			const failed = await commands.run('status 1');
			await vi.runAllTimersAsync();

			expect(failed).toEqual({ output: 'send failed', failed: true });
			expect((await commands.run('start 1')).failed).toBeUndefined();
			expect(fake.listeners.size).toBe(0);
		});

		it('should say the plugin logs in by itself', async () => {
			expect(await setup().commands.run('login')).toEqual({ output: NOT_LOGGED, failed: true });
		});

		it.each([
			['start 2', 'Terminal: start requested for Downstairs'],
			['stop 1', 'Terminal: stop requested for Upstairs'],
			['pause 1', 'Terminal: pause requested for Upstairs'],
			['resume 1', 'Terminal: resume requested for Upstairs'],
			['ping 1', 'Terminal: ping requested for Upstairs'],
		])('should write one notice for %s', async (line, notice) => {
			const { sources, commands } = setup();

			await commands.run(line);

			expect(sources.log.notice).toHaveBeenCalledExactlyOnceWith(notice);
		});

		it.each(['', ' --send'])('should never log the parameters of custom%s', async (flag) => {
			const { sources, commands } = setup();

			await commands.run(`custom 1 set_wifi {"psk":"hunter2-secret"}${flag}`);

			expect(sources.log.notice).toHaveBeenCalledExactlyOnceWith('Terminal: custom set_wifi requested for Upstairs');
			for (const log of Object.values(sources.log)) {
				expect(JSON.stringify(vi.isMockFunction(log) ? log.mock.calls : [])).not.toContain('hunter2');
			}
		});

		it('should write a second notice when the vacuum is not connected', async () => {
			const { sources, roborockService, commands } = setup(oneVacuum());
			vi.mocked(roborockService.getDeviceConnection).mockReturnValue(asType<DeviceConnection>(undefined));

			const answer = await commands.run('start');

			expect(answer.failed).toBe(true);
			expect(vi.mocked(sources.log.notice).mock.calls).toEqual([
				['Terminal: start requested for Upstairs'],
				['Terminal: start failed for Upstairs'],
			]);
		});

		it.each([
			['start', 'startCleaning' as const, 'start'],
			['custom 1 get_prop ["hunter2-secret"]', 'getCustomMessage' as const, 'custom get_prop'],
		])('should log the failure of "%s" without error text or parameters', async (line, method, action) => {
			dispatcher[method].mockRejectedValueOnce(new Error('broken-pipe-detail'));
			const { sources, commands } = setup(oneVacuum());

			const answer = await commands.run(line);

			expect(answer.failed).toBe(true);
			expect(vi.mocked(sources.log.notice).mock.calls).toEqual([
				[`Terminal: ${action} requested for Upstairs`],
				[`Terminal: ${action} failed for Upstairs`],
			]);
			for (const log of Object.values(sources.log)) {
				const calls = JSON.stringify(vi.isMockFunction(log) ? log.mock.calls : []);
				expect(calls).not.toMatch(/broken-pipe-detail|hunter2/);
			}
		});

		it('should write no notice when status fails', async () => {
			vi.useFakeTimers();
			dispatcher.getDeviceStatus.mockRejectedValueOnce(new Error('send failed'));
			const { sources, commands } = setup();

			const answer = await commands.run('status 1');
			await vi.runAllTimersAsync();

			expect(answer.failed).toBe(true);
			expect(sources.log.notice).not.toHaveBeenCalled();
		});

		it('should write no notice for status', async () => {
			dispatcher.getDeviceStatus.mockImplementationOnce(async (duid) => answerStatus(duid));
			const { sources, commands } = setup();

			await commands.run('status 1');

			expect(sources.log.notice).not.toHaveBeenCalled();
		});

		it('should replace the device id in the answer with the vacuum name', async () => {
			dispatcher.getCustomMessage.mockResolvedValueOnce({ id: 'duid-1' });

			const answer = await setup().commands.run('custom 1 get_prop');

			expect(answer.output).toContain('"id": "Upstairs"');
			expect(answer.output).not.toContain('duid-1');
		});
	});

	describe('privacy of commands on a vacuum', () => {
		const KNOWN_SECRETS = [
			'duid-a',
			'sn',
			'serial',
			'spec-serial',
			'local-key',
			'token',
			'store-user',
			'rruid',
			'u',
			's',
			'h',
			'k',
		].map(secret);
		const ALL = KNOWN_SECRETS.join(' ');
		const DUID = secret('duid-a');
		const NONCE = Buffer.alloc(16, 5);
		const NAMES = [...VACUUM_COMMANDS.keys()].map((name) => (name === 'custom' ? 'custom 1 get_prop' : `${name} 1`));
		let fake: ReturnType<typeof createFakeRouter>;

		beforeEach(() => {
			vi.useFakeTimers();
			fake = createFakeRouter(NONCE);
		});

		afterEach(() => {
			vi.useRealTimers();
		});

		function pushAll(): void {
			const rooms = [{ id: 16, iot_name: ALL }];
			fake.push(DUID, {
				[Protocol.map_response]: buildEncryptedV1MapPayload(
					buildLegacyMapBuffer({
						robotPosition: { x: 1, y: 1 },
						imageSize: { width: 4, height: 4, left: 0, top: 0 },
						imagePixels: { floor: [{ x: 1, y: 1, segId: 16 }] },
					}),
					NONCE,
				),
			});
			fake.push(DUID, { [Protocol.rpc_response]: { result: [{ state: 8, map_status: 3, note: ALL }] } });
			fake.push(DUID, {
				[Protocol.rpc_response]: { result: [{ map_info: [{ mapFlag: 0, name: ALL, rooms }] }] },
			});
			fake.push(DUID, { [Protocol.rpc_response]: { result: [[16, ALL, 1]] } });
		}

		function makeLeakyDispatcher(supportsMapQueryResponse: boolean) {
			const request = () => vi.fn(async () => pushAll());
			const act = () => vi.fn(async () => undefined);
			return {
				supportsMapQueryResponse,
				getDeviceStatus: request(),
				getMapInfoV2: request(),
				getRoomMapV2: request(),
				requestHomeMapPush: request(),
				startCleaning: act(),
				stopCleaning: act(),
				pauseCleaning: act(),
				resumeCleaning: act(),
				findMyRobot: act(),
				getCleanModeData: vi.fn().mockResolvedValue({
					suctionPower: ALL,
					waterFlow: ALL,
					distance_off: ALL,
					mopRoute: ALL,
					sequenceType: ALL,
				}),
				getConsumableStatus: vi.fn(),
				getCustomMessage: vi.fn().mockResolvedValue({ main_brush_work_time: 1, all: KNOWN_SECRETS }),
				getNetworkInfo: vi.fn().mockResolvedValue({ ssid: ALL, ip: ALL, mac: ALL, bssid: ALL, rssi: -50 }),
			};
		}

		async function runAll(leaky: object): Promise<string> {
			const scene = { id: 1, name: ALL, type: ALL, enabled: true, extra: ALL, param: JSON.stringify({ a: ALL }) };
			const commands = new PluginCommands(
				makeSecretSources({
					getConsumableStatus,
					getScenes: vi.fn().mockResolvedValue([scene]),
					getDeviceConnection: vi.fn(() =>
						asType<DeviceConnection>({ clientRouter: fake.clientRouter, dispatcher: leaky }),
					),
				}),
			);
			const answers: string[] = [];
			for (const line of [...NAMES, 'scenes 1 --detail']) {
				const waiting = commands.run(line);
				await vi.runAllTimersAsync();
				answers.push(`${line}\n${(await waiting).output}`);
			}
			return answers.join('\n');
		}

		it.each([true, false])('should put no secret in any answer (supportsMapQueryResponse %s)', async (supports) => {
			const answers = await runAll(makeLeakyDispatcher(supports));

			expect(answers).toContain('[HIDDEN]');
			expect(answers).not.toContain(SECRET_MARK);
		});

		it('should put no secret or network value in any answer of a Q10 vacuum', async () => {
			const device = makeSecretDevice('a');
			device.pv = 'B01';
			device.specs.model = asType<DeviceModel>('roborock.vacuum.ss07');
			const leaky = makeLeakyDispatcher(false);
			const push = async () => {
				fake.push(DUID, {
					[Q10RequestCode.state]: ALL,
					[Q10RequestCode.battery]: 50,
					[Q10RequestCode.fan_power]: 2,
					[Q10RequestCode.water_box_mode]: 1,
					[Q10RequestCode.cleaning_reference]: 1,
					[Q10RequestCode.networkinfo]: { ssid: 'HomeNet', ip: SECRET_IP },
				});
				fake.push(DUID, { [Q10RequestCode.multimap]: { data: [{ id: 1, name: ALL }] } });
			};
			leaky.getDeviceStatus.mockImplementation(push);
			leaky.getMapInfoV2.mockImplementation(push);
			const commands = new PluginCommands(
				makeSources({
					robots: [makeRobot(DOCKED, { device })],
					roborockService: makeService({
						getSupportedAreas: vi.fn().mockReturnValue([]),
						getDeviceConnection: vi.fn(() =>
							asType<DeviceConnection>({ clientRouter: fake.clientRouter, dispatcher: leaky }),
						),
					}),
				}),
			);

			const answers: string[] = [];
			for (const line of ['status', 'clean-mode', 'map-info', 'room-info']) {
				const waiting = commands.run(line);
				await vi.runAllTimersAsync();
				answers.push((await waiting).output);
			}

			const all = answers.join('\n');
			expect(all).toContain('"battery": 50');
			expect(all).toContain('[HIDDEN]');
			for (const value of [SECRET_MARK, SECRET_IP, 'HomeNet']) expect(all).not.toContain(value);
		});

		it('should put no device id in the answer when the vacuum requests fail', async () => {
			const leaky = makeLeakyDispatcher(false);
			const failing = vi.fn().mockRejectedValue(new Error(`No client for ${DUID}`));
			const broken = Object.fromEntries(
				Object.entries(leaky).map(([name, value]) => [name, typeof value === 'function' ? failing : value]),
			);

			const answers = await runAll(broken);

			expect(answers).toContain('No client for Robby');
			expect(answers).not.toContain(SECRET_MARK);
		});
	});
});
