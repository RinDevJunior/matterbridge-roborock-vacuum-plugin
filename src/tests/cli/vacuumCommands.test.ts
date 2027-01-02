import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HELP_TEXT } from '../../cli/help.js';
import { VACUUM_COMMANDS, type VacuumCommandContext } from '../../cli/vacuumCommands.js';
import { Q7RequestCode } from '../../roborockCommunication/enums/Q7RequestCode.js';
import { Q10RequestCode } from '../../roborockCommunication/enums/Q10RequestCode.js';
import { type DeviceModel, type DeviceSpecs, Protocol, type Scene } from '../../roborockCommunication/models/index.js';
import { RequestMessage } from '../../roborockCommunication/models/requestMessage.js';
import type { AbstractMessageDispatcher } from '../../roborockCommunication/protocol/dispatcher/abstractMessageDispatcher.js';
import { createFakeRouter, makeCommandContext } from '../helpers/commandContext.js';
import {
	buildEncryptedV1MapPayload,
	buildLegacyMapBuffer,
	type LegacyMapFixtureOptions,
} from '../helpers/legacyMapFixture.js';
import { makeDevice } from '../helpers/statusSources.js';
import { asPartial, asType } from '../helpers/testUtils.js';

const BAD_PARAMS = 'The parameters must be a JSON list or object, for example ["get_status"].';
const V1_ONLY = 'This command works only with V1 vacuums.';
const NOT_V1 = 'This command works only with Q7 and Q10 vacuums.';

function run(name: string, context: VacuumCommandContext): Promise<void> {
	const command = VACUUM_COMMANDS.get(name);
	if (!command) throw new Error(`No command ${name}`);
	return command.run(context);
}

function createMockSender() {
	return {
		sendCustomMessage: vi.fn().mockResolvedValue(undefined),
		getCustomMessage: vi.fn().mockResolvedValue(['ok-value']),
	};
}

function createMockMapRequests() {
	return {
		requestHomeMapPush: vi.fn().mockResolvedValue(undefined),
		getMapInfoV2: vi.fn().mockResolvedValue(undefined),
		getDeviceStatus: vi.fn().mockResolvedValue(undefined),
	};
}

const dispatcherOf = (methods: object): Partial<AbstractMessageDispatcher> =>
	asType<Partial<AbstractMessageDispatcher>>(methods);

describe('VACUUM_COMMANDS', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	afterEach(() => {
		vi.clearAllTimers();
		vi.useRealTimers();
	});

	describe('table', () => {
		it('should list every name in the help text of the command-line tool', () => {
			expect([...VACUUM_COMMANDS.keys()].filter((name) => !HELP_TEXT.includes(name))).toEqual([]);
			expect(VACUUM_COMMANDS.size).toBe(17);
		});

		it.each(['login', 'devices', '__proto__', 'constructor'])('should not find %s', (name) => {
			expect(VACUUM_COMMANDS.get(name)).toBeUndefined();
		});

		it('should mark exactly the commands that act on a vacuum and the urgent ones', () => {
			const namesWith = (flag: 'actsOnVacuum' | 'isUrgent') =>
				[...VACUUM_COMMANDS].filter(([, command]) => command[flag]).map(([name]) => name);

			expect(namesWith('actsOnVacuum')).toEqual(['start', 'stop', 'pause', 'resume', 'ping', 'custom']);
			expect(namesWith('isUrgent')).toEqual(['stop', 'pause']);
		});
	});

	describe('actions', () => {
		it.each([
			['start', 'startCleaning', 'Start cleaning sent.'],
			['stop', 'stopCleaning', 'Stop cleaning sent.'],
			['pause', 'pauseCleaning', 'Pause cleaning sent.'],
			['resume', 'resumeCleaning', 'Resume cleaning sent.'],
			['ping', 'findMyRobot', 'Ping sent (find_me).'],
		])('should call one dispatcher method once for %s', async (name, method, text) => {
			const methods = Object.fromEntries(
				['startCleaning', 'stopCleaning', 'pauseCleaning', 'resumeCleaning', 'findMyRobot'].map((key) => [
					key,
					vi.fn().mockResolvedValue(undefined),
				]),
			);
			const { context, output } = makeCommandContext({ dispatcher: dispatcherOf(methods) });

			await run(name, context);

			expect(methods[method]).toHaveBeenCalledExactlyOnceWith('duid-1');
			const others = Object.entries(methods).filter(([key]) => key !== method);
			for (const [, other] of others) expect(other).not.toHaveBeenCalled();
			expect(output.log).toHaveBeenCalledExactlyOnceWith(text);
		});
	});

	describe('custom', () => {
		it.each([
			['a list', '["get_status"]', ['get_status']],
			['an object', '{"volume":50}', { volume: 50 }],
			['nothing', undefined, undefined],
		])('should ask and print the answer when the parameters are %s', async (_case, params, expected) => {
			const sender = createMockSender();
			const options: Record<string, string> = { method: 'get_prop' };
			if (params) options['params'] = params;
			const { context, output } = makeCommandContext({ options, dispatcher: dispatcherOf(sender) });

			await run('custom', context);

			const [duid, request] = sender.getCustomMessage.mock.calls[0];
			expect(duid).toBe('duid-1');
			expect(request).toBeInstanceOf(RequestMessage);
			expect(request).toMatchObject({ method: 'get_prop' });
			expect(asType<RequestMessage>(request).params).toEqual(expected);
			expect(sender.sendCustomMessage).not.toHaveBeenCalled();
			expect(output.log).toHaveBeenCalledWith('Response: [\n  "ok-value"\n]');
		});

		it('should only send when send is true', async () => {
			const sender = createMockSender();
			const { context, output } = makeCommandContext({
				options: { method: 'app_start', send: 'true' },
				dispatcher: dispatcherOf(sender),
			});

			await run('custom', context);

			expect(sender.sendCustomMessage).toHaveBeenCalledTimes(1);
			expect(sender.getCustomMessage).not.toHaveBeenCalled();
			expect(output.log).toHaveBeenCalledExactlyOnceWith('Sent: app_start');
		});

		it('should say the command may have worked when there is no answer', async () => {
			const sender = createMockSender();
			sender.getCustomMessage.mockResolvedValue(undefined);
			const { context, output } = makeCommandContext({
				options: { method: 'set_custom_mode' },
				dispatcher: dispatcherOf(sender),
			});

			await run('custom', context);

			expect(output.log).toHaveBeenCalledExactlyOnceWith(
				'No answer. A plain "ok" from the vacuum is not always shown, so the command may have worked.',
			);
		});

		it.each([
			['there is no method', {}, '--method is required for command: custom'],
			['the JSON is broken', { method: 'get_prop', params: '[1,' }, BAD_PARAMS],
			['the JSON is a number', { method: 'get_prop', params: '5' }, BAD_PARAMS],
			['the JSON is a string', { method: 'get_prop', params: '"x"' }, BAD_PARAMS],
			['the JSON is null', { method: 'get_prop', params: 'null' }, BAD_PARAMS],
		])('should reject and send nothing when %s', async (_case, options: Record<string, string>, text) => {
			const sender = createMockSender();
			const { context, connect } = makeCommandContext({ options, dispatcher: dispatcherOf(sender) });

			await expect(run('custom', context)).rejects.toThrow(text);

			expect(connect).not.toHaveBeenCalled();
			expect(sender.getCustomMessage).not.toHaveBeenCalled();
			expect(sender.sendCustomMessage).not.toHaveBeenCalled();
		});
	});

	describe('scenes', () => {
		const scene = asPartial<Scene>({
			id: 7,
			name: 'Morning',
			type: 'WORKFLOW',
			enabled: true,
			param: '{"action":{"items":[{"param":"{\\"method\\":\\"do_scenes_segments\\"}"}]}}',
		});

		it.each([
			['no list', undefined],
			['an empty list', []],
		])('should say there are no scenes for %s without connecting', async (_case, scenes) => {
			const { context, connect, output } = makeCommandContext({ readScenes: vi.fn().mockResolvedValue(scenes) });

			await run('scenes', context);

			expect(output.log).toHaveBeenCalledExactlyOnceWith('No scenes found.');
			expect(connect).not.toHaveBeenCalled();
		});

		it('should leave out param without detail', async () => {
			const { context, printed, connect } = makeCommandContext({ readScenes: vi.fn().mockResolvedValue([scene]) });

			await run('scenes', context);

			expect(printed()).toContain('name:    Morning');
			expect(printed()).not.toContain('param:');
			expect(connect).not.toHaveBeenCalled();
		});

		it('should print param with nested JSON opened when detail is true', async () => {
			const { context, printed } = makeCommandContext({
				options: { detail: 'true' },
				readScenes: vi.fn().mockResolvedValue([scene]),
			});

			await run('scenes', context);

			expect(printed()).toContain('param:   {"action":{"items":[{"param":{"method":"do_scenes_segments"}}]}}');
		});
	});

	describe('network-info', () => {
		it('should say it is not supported when there is no info', async () => {
			const { context, output } = makeCommandContext({
				dispatcher: dispatcherOf({ getNetworkInfo: vi.fn().mockResolvedValue(undefined) }),
			});

			await run('network-info', context);

			expect(output.log).toHaveBeenCalledExactlyOnceWith('Network info not supported for this device.');
		});
	});

	describe('map commands', () => {
		it.each(['legacy-map-info', 'legacy-map-info-v2'])(
			'should send nothing when %s runs on a vacuum without a home map push',
			async (name) => {
				const { requestHomeMapPush: _unused, ...requests } = createMockMapRequests();
				const fake = createFakeRouter();
				const { context, output } = makeCommandContext({
					dispatcher: dispatcherOf(requests),
					clientRouter: fake.clientRouter,
				});

				await run(name, context);

				expect(output.log).toHaveBeenCalledExactlyOnceWith(V1_ONLY);
				expect(requests.getMapInfoV2).not.toHaveBeenCalled();
				expect(requests.getDeviceStatus).not.toHaveBeenCalled();
				expect(fake.router.registerMessageListener).not.toHaveBeenCalled();
			},
		);

		it.each(['b01-map-info', 'b01-pose-info'])('should send nothing when %s runs on a V1 vacuum', async (name) => {
			const getMapInfoV2 = vi.fn();
			const { context, output } = makeCommandContext({
				dispatcher: dispatcherOf({ supportsMapQueryResponse: true, getMapInfoV2 }),
			});

			await run(name, context);

			expect(output.log).toHaveBeenCalledExactlyOnceWith(NOT_V1);
			expect(getMapInfoV2).not.toHaveBeenCalled();
		});

		it('should reject and remove its listeners when a send of legacy-map-info rejects', async () => {
			vi.useFakeTimers();
			const requests = createMockMapRequests();
			requests.getDeviceStatus.mockRejectedValue(new Error('send failed'));
			const fake = createFakeRouter();
			const { context } = makeCommandContext({
				dispatcher: dispatcherOf(requests),
				clientRouter: fake.clientRouter,
			});

			await expect(run('legacy-map-info', context)).rejects.toThrow('send failed');
			await vi.runAllTimersAsync();

			expect(fake.listeners.size).toBe(0);
		});

		describe('legacy-map-info-v2 with a map', () => {
			const MAP: LegacyMapFixtureOptions = {
				robotPosition: { x: 100, y: 100 },
				chargerPosition: { x: 50, y: 50 },
				imageSize: { width: 4, height: 4, left: 0, top: 0 },
				imagePixels: {
					floor: [
						{ x: 1, y: 1, segId: 16 },
						{ x: 2, y: 1, segId: 16 },
					],
					obstacle: [{ x: 0, y: 0 }],
				},
			};

			async function runWithMap(saveFile?: VacuumCommandContext['saveFile']) {
				const nonce = Buffer.alloc(16, 3);
				const fake = createFakeRouter(nonce);
				const requests = createMockMapRequests();
				requests.requestHomeMapPush.mockImplementation(async () => {
					fake.push('duid-1', {
						[Protocol.map_response]: buildEncryptedV1MapPayload(buildLegacyMapBuffer(MAP), nonce),
					});
					fake.push('duid-1', { [Protocol.rpc_response]: { result: [{ map_status: 3 }] } });
					fake.push('duid-1', { [Protocol.rpc_response]: { result: [{ map_info: [] }] } });
				});
				const made = makeCommandContext({
					dispatcher: dispatcherOf(requests),
					clientRouter: fake.clientRouter,
					saveFile,
				});

				await run('legacy-map-info-v2', made.context);

				return { ...made, fake };
			}

			it('should say pictures are saved only by the command-line tool when files cannot be saved', async () => {
				const { output, printed, fake } = await runWithMap();

				expect(printed()).toContain('Auto-exclusion summary:');
				expect(output.log).toHaveBeenLastCalledWith('The map pictures are saved only by the command-line tool.');
				expect(printed()).not.toMatch(/\.grid\.txt|\.ppm|gridChar/);
				expect(printed()).not.toContain('Wrote');
				expect(fake.listeners.size).toBe(0);
			});

			it('should save five files when files can be saved', async () => {
				const saveFile = vi.fn();

				const { printed } = await runWithMap(saveFile);

				for (const text of ['.grid.txt/.ppm files below', "gridChar='g'", 'sanity-check against the .ppm']) {
					expect(printed()).toContain(text);
				}

				const names = saveFile.mock.calls.map(([name]) => String(name).replace(/-\d+\./, '.'));
				expect(names).toEqual(
					['grid.txt', 'ppm', 'cleaned.grid.txt', 'cleaned.ppm', 'indexed.ppm'].map(
						(suffix) => `legacy-map-v2-duid-1.${suffix}`,
					),
				);
			});
		});
	});

	describe.each([
		['Q7', 'roborock.vacuum.sc05'],
		['Q10', 'roborock.vacuum.ss07'],
	])('%s vacuum', (kind, model) => {
		const isQ7 = kind === 'Q7';
		const STATUS = isQ7
			? { [Q7RequestCode.query_response]: { method: 'prop.get', data: { status: 5, quantity: 80 } } }
			: { [Q10RequestCode.state]: 5, [Q10RequestCode.battery]: 80 };
		const STATUS_FIELDS = isQ7 ? { status: 5, quantity: 80 } : { state: 5, battery: 80 };

		function setup(answers: Record<number, unknown>[] = []) {
			vi.useFakeTimers();
			const fake = createFakeRouter();
			const send = vi.fn(async () => {
				for (const answer of answers) fake.push('duid-1', answer);
			});
			const requests = { getDeviceStatus: send, getMapInfoV2: send, getCleanModeData: vi.fn() };
			const device = makeDevice('duid-1', {
				pv: 'B01',
				specs: asPartial<DeviceSpecs>({ model: asType<DeviceModel>(model) }),
			});
			const made = makeCommandContext({
				device,
				dispatcher: dispatcherOf(requests),
				clientRouter: fake.clientRouter,
			});
			const start = async (name: string) => {
				const running = run(name, made.context);
				await vi.advanceTimersByTimeAsync(6_000);
				await running;
			};
			return { ...made, fake, requests, start };
		}

		it('should print the status fields', async () => {
			const { start, output, fake, requests } = setup([STATUS]);

			await start('status');

			expect(output.log).toHaveBeenLastCalledWith(JSON.stringify(STATUS_FIELDS, null, 2));
			expect(requests.getDeviceStatus).toHaveBeenCalledExactlyOnceWith('duid-1');
			expect(fake.listeners.size).toBe(0);
		});

		it.each(['status', 'clean-mode', 'map-info'])('should say %s got no answer in time', async (name) => {
			const { start, output, fake } = setup();

			await start(name);

			expect(output.log).toHaveBeenLastCalledWith('No response received within timeout.');
			expect(fake.listeners.size).toBe(0);
		});

		it('should print the real clean mode numbers', async () => {
			const answer = isQ7
				? {
						[Q7RequestCode.query_response]: {
							method: 'prop.get',
							data: { wind: 3, water: 2, mode: 1, clean_path_preference: 4 },
						},
					}
				: {
						[Q10RequestCode.fan_power]: 3,
						[Q10RequestCode.water_box_mode]: 2,
						[Q10RequestCode.cleaning_reference]: 1,
					};
			const { start, output, requests } = setup([answer]);

			await start('clean-mode');

			expect(output.log.mock.calls.slice(1)).toEqual([
				['  suction_power:', 3],
				['  water_flow:   ', 2],
				['  clean_mode:   ', 1],
				['  mop_route:    ', isQ7 ? 4 : '(not reported)'],
			]);
			expect(requests.getCleanModeData).not.toHaveBeenCalled();
		});

		it('should say which clean mode values are not reported', async () => {
			const { start, output } = setup([STATUS]);

			await start('clean-mode');

			expect(output.log.mock.calls.slice(1).map(([, value]) => value)).toEqual(Array(4).fill('(not reported)'));
		});

		it('should list the floors', async () => {
			const answer = isQ7
				? {
						[Q7RequestCode.query_response]: {
							method: 'service.get_map_list',
							data: {
								map_list: [
									{ id: 11, name: 'Ground', cur: true },
									{ id: 12, cur: false },
								],
							},
						},
					}
				: { [Q10RequestCode.multimap]: { data: [{ mapFlag: 11, name: 'Ground' }, { id: 12 }] } };
			const { start, output, printed } = setup([answer]);

			await start('map-info');

			expect(output.log).toHaveBeenCalledWith(`  11  Ground${isQ7 ? ' [ACTIVE]' : ''}`);
			expect(output.log).toHaveBeenCalledWith('  12  (unnamed)');
			expect(printed()).toContain('Type room-info');
			expect(printed()).not.toContain('Raw response');
		});

		it('should say there are no floors when the list is empty', async () => {
			const answer = isQ7
				? { [Q7RequestCode.query_response]: { method: 'service.get_map_list', data: { map_list: [] } } }
				: { [Q10RequestCode.multimap]: { data: [] } };
			const { start, output } = setup([answer]);

			await start('map-info');

			expect(output.log).toHaveBeenCalledWith('  (none)');
		});
	});

	describe('V1 vacuum, unchanged commands', () => {
		function setup(answers: unknown[]) {
			const fake = createFakeRouter();
			const push = async () => {
				for (const result of answers) fake.push('duid-1', { [Protocol.rpc_response]: { result } });
			};
			const requests = {
				getDeviceStatus: vi.fn(push),
				getMapInfoV2: vi.fn().mockResolvedValue(undefined),
				getRoomMapV2: vi.fn(push),
				getCleanModeData: vi.fn().mockResolvedValue({ suctionPower: 102, waterFlow: 201, distance_off: 0 }),
			};
			const made = makeCommandContext({ dispatcher: dispatcherOf(requests), clientRouter: fake.clientRouter });
			return { ...made, requests };
		}

		it('should print the raw status object', async () => {
			const { context, output, requests } = setup([[{ state: 8, battery: 100, msg_seq: 1 }]]);

			await run('status', context);

			expect(requests.getDeviceStatus).toHaveBeenCalledExactlyOnceWith('duid-1');
			expect(output.log).toHaveBeenLastCalledWith(JSON.stringify({ state: 8, battery: 100, msg_seq: 1 }, null, 2));
		});

		it('should print the clean mode from the dispatcher', async () => {
			const { context, output, requests } = setup([]);

			await run('clean-mode', context);

			expect(requests.getCleanModeData).toHaveBeenCalledExactlyOnceWith('duid-1');
			expect(output.log.mock.calls).toEqual([
				['Clean mode for device duid-1:\n'],
				['  suction_power: 102'],
				['  water_flow:    201'],
				['  distance_off:  0'],
				['  mop_route:     (not supported)'],
				['  sequence_type: (not supported)'],
			]);
		});

		it('should print the room mapping', async () => {
			const { context, output, requests } = setup([[[16, '123', 1]]]);

			await run('room-info', context);

			expect(requests.getRoomMapV2).toHaveBeenCalledExactlyOnceWith('duid-1', -1);
			expect(requests.getMapInfoV2).not.toHaveBeenCalled();
			expect(output.log).toHaveBeenLastCalledWith(JSON.stringify([[16, '123', 1]], null, 2));
		});

		it('should print the maps with the active one and the raw response', async () => {
			const info = { map_info: [{ mapFlag: 0, name: 'Ground' }] };
			const { context, output, requests } = setup([]);
			const fake = createFakeRouter();
			requests.getDeviceStatus.mockImplementation(async () => {
				fake.push('duid-1', { [Protocol.rpc_response]: { result: [info] } });
				fake.push('duid-1', { [Protocol.rpc_response]: { result: [{ map_status: 3 }] } });
			});
			context.connect = vi
				.fn()
				.mockResolvedValue({ clientRouter: fake.clientRouter, dispatcher: dispatcherOf(requests) });

			await run('map-info', context);

			expect(requests.getMapInfoV2).toHaveBeenCalledExactlyOnceWith('duid-1');
			expect(output.log).toHaveBeenCalledWith('  0  Ground [ACTIVE]');
			expect(output.log).toHaveBeenLastCalledWith(JSON.stringify(info, null, 2));
		});
	});
});
