import { RvcOperationalState } from 'matterbridge/matter/clusters';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ConsumableStatus } from '../../../model/ConsumableStatus.js';
import { PluginCommands } from '../../../platform/pluginCommands/pluginCommands.js';
import { readStatusPage } from '../../../platform/statusPage/statusPage.js';
import type { StatusSources } from '../../../platform/statusPage/statusSnapshot.js';
import type { Device, DeviceModel } from '../../../roborockCommunication/models/index.js';
import type { RoborockService } from '../../../services/roborockService.js';
import {
	makeArea,
	makeDevice,
	makeRobot,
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
const BUSY = 'Another consumable command is still running. Wait for its answer.';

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
			expect(names).toEqual(['help', 'diagnose', 'devices', 'consumable', 'consumable', 'clear']);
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

		it('should accept a line of 200 characters', async () => {
			expect((await makeCommands().run('help'.padEnd(200))).failed).toBeUndefined();
		});

		it('should fail when the line has 201 characters', async () => {
			expect(await makeCommands().run('help'.padEnd(201))).toEqual({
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

		it('should only call service methods that read', async () => {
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
});
