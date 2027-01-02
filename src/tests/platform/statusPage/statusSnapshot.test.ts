import { PowerSource, RvcCleanMode, RvcOperationalState, RvcRunMode, ServiceArea } from 'matterbridge/matter/clusters';
import { describe, expect, it, vi } from 'vitest';

import { WATCHDOG_THRESHOLD_MS } from '../../../constants/index.js';
import { type RoomIndexMap, RoomMap } from '../../../core/application/models/index.js';
import { HomeEntity } from '../../../core/domain/entities/Home.js';
import { getSupportedAreas } from '../../../initialData/getSupportedAreas.js';
import type { DockStationStatus } from '../../../model/DockStationStatus.js';
import { buildStatusSnapshot } from '../../../platform/statusPage/statusSnapshot.js';
import { MISSING_TEXTS, PAGE_NOTICES } from '../../../platform/statusPage/statusTexts.js';
import type { DeviceModel } from '../../../roborockCommunication/models/deviceModel.js';
import type { DeviceSpecs } from '../../../roborockCommunication/models/index.js';
import { getCleanModeName, getRunModeNameV2 } from '../../../share/matterStateNames.js';
import type { RoborockVacuumCleaner } from '../../../types/roborockVacuumCleaner.js';
import {
	makeArea,
	makeConfig,
	makeDevice,
	makeRobot,
	makeService,
	makeSources,
	NOW,
	type RobotAttributes,
	type SourcesOptions,
} from '../../helpers/statusSources.js';
import { asPartial, asType, createMockLogger } from '../../helpers/testUtils.js';

const { OperationalState, ErrorState } = RvcOperationalState;
const CLUSTERS = { runMode: RvcRunMode.id, cleanMode: RvcCleanMode.id };

/** Finds a mode id by its label, so the tests do not depend on the numbers. */
function modeId(label: string, nameOf: (mode: number) => string): number {
	return Array.from({ length: 300 }, (_, mode) => mode).find((mode) => nameOf(mode) === label) ?? -1;
}

function robotWith(attributes: RobotAttributes = {}, overrides: Partial<RoborockVacuumCleaner> = {}) {
	return makeRobot({ operationalState: OperationalState.Docked, ...attributes }, overrides, CLUSTERS);
}

function buildOneCard(robot: RoborockVacuumCleaner, options: SourcesOptions = {}) {
	return buildStatusSnapshot(makeSources({ robots: [robot], ...options }), NOW).vacuums[0];
}

describe('buildStatusSnapshot', () => {
	describe('page state', () => {
		it.each([
			['starting', { finished: false }],
			['noAccount', { completed: false, configManager: makeConfig({ validateConfig: () => false }) }],
			['loginFailed', { completed: false, problem: 'login' as const }],
			['accountFailed', { completed: false, problem: 'account' as const }],
			['noVacuum', { completed: false, problem: 'noVacuum' as const }],
			['connectionFailed', { completed: false, problem: 'connection' as const }],
			['startFailed', { completed: false }],
		] as const)('should report %s with its notice', (expected, options) => {
			const snapshot = buildStatusSnapshot(makeSources(options), NOW);

			expect(snapshot.state).toBe(expected);
			expect(snapshot.notice).toBe(PAGE_NOTICES[expected]);
			expect(snapshot.summary).toBe(PAGE_NOTICES[expected].title);
		});

		it('should have no notice when the start worked', () => {
			const snapshot = buildStatusSnapshot(makeSources(), NOW);

			expect(snapshot.state).toBe('running');
			expect(snapshot.notice).toBeUndefined();
		});

		it('should leave out vacuums, rooms and missing ones while starting', () => {
			const sources = makeSources({ finished: false, robots: [robotWith()], devices: [makeDevice('other')] });

			const snapshot = buildStatusSnapshot(sources, NOW);

			expect(snapshot.vacuums).toEqual([]);
			expect(snapshot.rooms).toEqual([]);
			expect(snapshot.missing).toEqual([]);
		});
	});

	describe('card before the first status', () => {
		it.each([
			['the endpoint is not ready', { lifecycle: asPartial<RoborockVacuumCleaner['lifecycle']>({ isReady: false }) }],
			['no status arrived yet', { lastUpdateAt: null }],
		])('should wait and read no attribute when %s', (_case, overrides) => {
			const robot = robotWith({ batPercentRemaining: 100 }, overrides);

			const card = buildOneCard(robot);

			expect(card.state).toBe('Waiting for the first status');
			expect(card.stateTone).toBe('normal');
			expect(card.battery).toBeNull();
			expect(card.detail).toBeUndefined();
			expect(card.cleaningMode).toBeUndefined();
			expect(card.dock).toBeUndefined();
			expect(robot.getAttribute).not.toHaveBeenCalled();
		});
	});

	describe('card values', () => {
		it('should read every attribute without a logger', () => {
			const robot = robotWith(
				{ operationalState: OperationalState.Running },
				{ cleanModeSetting: asPartial<NonNullable<RoborockVacuumCleaner['cleanModeSetting']>>({}) },
			);

			buildOneCard(robot);

			const calls = vi.mocked(robot.getAttribute).mock.calls;
			expect(calls.map((call) => call[0])).toEqual(
				expect.arrayContaining([
					RvcOperationalState.id,
					RvcRunMode.id,
					PowerSource.id,
					ServiceArea.id,
					RvcCleanMode.id,
				]),
			);
			expect(calls.filter((call) => call.length !== 2)).toEqual([]);
		});

		it('should copy the product name, model and firmware', () => {
			const card = buildOneCard(robotWith());

			expect(card.productName).toBe('Roborock S8');
			expect(card.model).toBe('roborock.vacuum.a51');
			expect(card.firmware).toBe('02.00.00');
		});

		it('should leave out the product name and firmware when they are empty', () => {
			const device = makeDevice('duid-1', { fv: '', store: undefined });

			const card = buildOneCard(robotWith({}, { device }));

			expect(card.productName).toBeUndefined();
			expect(card.firmware).toBeUndefined();
		});

		it.each([
			[152, 76],
			[0, 0],
			[200, 100],
			[null, null],
			[undefined, null],
		])('should turn a battery value of %s into %s', (value, expected) => {
			expect(buildOneCard(robotWith({ batPercentRemaining: value })).battery).toBe(expected);
		});

		it('should use the bad tone when the vacuum stopped with an error', () => {
			const card = buildOneCard(robotWith({ operationalState: OperationalState.Error }));

			expect(card.state).toBe('Stopped with an error');
			expect(card.stateTone).toBe('bad');
		});

		it('should say Mapping when the run mode is Mapping', () => {
			const robot = robotWith({
				operationalState: OperationalState.Running,
				runMode: modeId('Mapping', getRunModeNameV2),
			});

			expect(buildOneCard(robot).state).toBe('Mapping');
		});
	});

	describe('detail', () => {
		const rows = [
			{ areaId: 1, status: ServiceArea.OperationalStatus.Completed },
			{ areaId: 2, status: ServiceArea.OperationalStatus.Operating },
		];

		it.each([
			['a room and progress', 1, rows, 'In the Kitchen, 1 of 2 rooms done'],
			['a room only', 1, [], 'In the Kitchen'],
			['a room and a single row', 1, [rows[0]], 'In the Kitchen'],
			['progress only', null, rows, '1 of 2 rooms done'],
			['neither', null, [], undefined],
		])('should describe %s while cleaning', (_case, currentArea, progress, expected) => {
			const roborockService = makeService({
				getSupportedAreas: vi.fn().mockReturnValue([makeArea(1, 0, 'Kitchen')]),
				getProgress: vi.fn().mockReturnValue(progress),
			});
			const robot = robotWith({ operationalState: OperationalState.Running, currentArea });

			expect(buildOneCard(robot, { roborockService }).detail).toBe(expected);
		});

		it('should leave the detail out when there is no service', () => {
			const robot = robotWith({ operationalState: OperationalState.Running, currentArea: 1 });

			expect(buildOneCard(robot, { roborockService: undefined }).detail).toBeUndefined();
		});
	});

	describe('silence and connection', () => {
		it('should not be silent when the limit is exactly reached', () => {
			const card = buildOneCard(robotWith({}, { lastHeardAt: NOW - WATCHDOG_THRESHOLD_MS }));

			expect(card.connection).toEqual({ label: 'Local network', tone: 'ok' });
			expect(card.detail).toBeUndefined();
		});

		it('should be silent when the limit is passed by 1 ms', () => {
			const card = buildOneCard(robotWith({}, { lastHeardAt: NOW - WATCHDOG_THRESHOLD_MS - 1 }));

			expect(card.connection).toEqual({ label: 'No answer', tone: 'bad' });
			expect(card.detail).toBe('Last known status');
		});

		it.each([
			[30 * 60_000, 'Local network'],
			[30 * 60_000 + 1, 'No answer'],
		])('should use a 30 minute limit with a 600 s refresh interval (%i ms)', (age, label) => {
			const configManager = makeConfig({ refreshInterval: 600 });

			const card = buildOneCard(robotWith({}, { lastHeardAt: NOW - age }), { configManager });

			expect(card.connection.label).toBe(label);
		});

		it('should say there is no answer yet when the vacuum was never heard', () => {
			const card = buildOneCard(robotWith({}, { lastHeardAt: null }));

			expect(card.connection).toEqual({ label: 'No answer yet', tone: 'warn' });
			expect(card.lastHeard).toBe('Not yet');
		});

		it.each([
			['local' as const, { label: 'Local network', tone: 'ok' }],
			['cloud' as const, { label: 'Roborock cloud', tone: 'normal' }],
			['none' as const, { label: 'Not connected', tone: 'bad' }],
		])('should label the %s route', (route, expected) => {
			const roborockService = makeService({ getConnectionRoute: vi.fn().mockReturnValue(route) });

			const card = buildOneCard(robotWith({}, { lastHeardAt: NOW - 4000 }), { roborockService });

			expect(card.connection).toEqual(expected);
			expect(card.lastHeard).toBe('4 seconds ago');
		});

		it('should say not connected when there is no service', () => {
			const card = buildOneCard(robotWith(), { roborockService: undefined });

			expect(card.connection.label).toBe('Not connected');
		});
	});

	describe('cleaning mode', () => {
		const cleanModeSetting = asPartial<NonNullable<RoborockVacuumCleaner['cleanModeSetting']>>({});
		const knownMode = modeId(getCleanModeName(31), getCleanModeName);

		it('should name the current mode when the setting is known', () => {
			const modes = Array.from({ length: 300 }, (_, mode) => mode);
			const cleanMode = modes.find((mode) => getCleanModeName(mode) !== 'Not found');
			const card = buildOneCard(robotWith({ cleanMode }, { cleanModeSetting }));

			expect(card.cleaningMode).toBe(getCleanModeName(cleanMode ?? knownMode));
		});

		it('should leave the mode out without a clean mode setting', () => {
			expect(buildOneCard(robotWith({ cleanMode: 31 })).cleaningMode).toBeUndefined();
		});

		it('should leave the mode out when its name is not found', () => {
			const card = buildOneCard(robotWith({ cleanMode: -1 }, { cleanModeSetting }));

			expect(card.cleaningMode).toBeUndefined();
		});
	});

	describe('dock', () => {
		const dock = (error: RvcOperationalState.ErrorState) =>
			asPartial<DockStationStatus>({ getMatterOperationalError: () => error });

		it('should leave the dock out without data', () => {
			expect(buildOneCard(robotWith()).dock).toBeUndefined();
		});

		it('should leave the dock out while cleaning', () => {
			const robot = robotWith(
				{ operationalState: OperationalState.Running },
				{ dockStationStatus: dock(ErrorState.NoError) },
			);

			expect(buildOneCard(robot).dock).toBeUndefined();
		});

		it.each([
			[ErrorState.NoError, 'No problems'],
			[ErrorState.WaterTankEmpty, 'Water tank empty'],
		])('should describe dock error %s as "%s"', (error, expected) => {
			expect(buildOneCard(robotWith({}, { dockStationStatus: dock(error) })).dock).toBe(expected);
		});
	});

	describe('vacuum error', () => {
		it.each([
			['a V1 vacuum', '1.0', 'roborock.vacuum.a51', 'LiDAR sensor is blocked or obstructed (code 1)'],
			['a Q10 vacuum', 'B01', 'roborock.vacuum.ss07', 'Error code 1'],
			['a Q7 vacuum', 'B01', 'roborock.vacuum.sc05', 'Error code 1'],
		])('should describe the error of %s', (_case, pv, model, expected) => {
			const device = makeDevice('duid-1', { pv, specs: asPartial<DeviceSpecs>({ model: asType<DeviceModel>(model) }) });

			const card = buildOneCard(robotWith({}, { device, lastVacuumErrorCode: 1 }));

			expect(card.error).toBe(expected);
		});
	});

	describe('rooms', () => {
		const maps = [
			new ServiceArea.Map({ mapId: 1, name: 'Ground floor' }),
			new ServiceArea.Map({ mapId: 2, name: 'Upstairs' }),
		];
		const areas = [makeArea(10, 2, 'Bedroom'), makeArea(11, 1, 'Kitchen')];
		const indexMap = asPartial<RoomIndexMap>({ getRoomId: (areaId: number) => (areaId === 11 ? 16 : undefined) });

		function roomsFor(activeMapId: number, overrides: Parameters<typeof makeService>[0] = {}) {
			const roborockService = makeService({
				getSupportedMaps: vi.fn().mockReturnValue(maps),
				getSupportedAreas: vi.fn().mockReturnValue(areas),
				getSupportedAreasIndexMap: vi.fn().mockReturnValue(indexMap),
				...overrides,
			});
			const robot = robotWith(
				{},
				{ homeInFo: asPartial<RoborockVacuumCleaner['homeInFo']>({ activeMapId: activeMapId }) },
			);
			return buildStatusSnapshot(makeSources({ robots: [robot], roborockService }), NOW).rooms[0];
		}

		it('should group rooms by floor in map order and mark the current one', () => {
			expect(roomsFor(2)).toEqual({
				vacuum: 'Vacuum duid-1',
				floors: [
					{ name: 'Ground floor', current: false, rooms: [{ name: 'Kitchen', number: 16 }] },
					{ name: 'Upstairs', current: true, rooms: [{ name: 'Bedroom', number: null }] },
				],
			});
		});

		it('should mark no floor when the current floor is unknown', () => {
			expect(roomsFor(-1).floors.map((floor) => floor.current)).toEqual([false, false]);
		});

		it('should keep an area without a map under Rooms', () => {
			const rooms = roomsFor(-1, {
				getSupportedMaps: vi.fn().mockReturnValue([]),
				getSupportedAreas: vi.fn().mockReturnValue([makeArea(10, 7, undefined)]),
				getSupportedAreasIndexMap: vi.fn().mockReturnValue(undefined),
			});

			expect(rooms.floors).toEqual([
				{ name: 'Rooms', current: false, rooms: [{ name: 'Unnamed room', number: null }] },
			]);
		});

		it('should drop the placeholder area of a home without rooms', () => {
			const empty = getSupportedAreas(new HomeEntity(1, 'Home', new RoomMap([]), asPartial({}), 0), createMockLogger());

			const rooms = roomsFor(0, {
				getSupportedMaps: vi.fn().mockReturnValue(empty.supportedMaps),
				getSupportedAreas: vi.fn().mockReturnValue(empty.supportedAreas),
			});

			expect(empty.supportedAreas).toHaveLength(1);
			expect(rooms.floors).toEqual([]);
		});

		it('should have no floor when there is no service', () => {
			const snapshot = buildStatusSnapshot(makeSources({ robots: [robotWith()], roborockService: undefined }), NOW);

			expect(snapshot.rooms).toEqual([{ vacuum: 'Vacuum duid-1', floors: [] }]);
		});
	});

	describe('missing vacuums', () => {
		const device = makeDevice('gone');

		function reasonFor(options: SourcesOptions) {
			return buildStatusSnapshot(makeSources({ devices: [device], ...options }), NOW).missing[0];
		}

		it('should say the model is not supported before anything else', () => {
			const unsupported = makeDevice('gone', { specs: asPartial<DeviceSpecs>({}) });

			const missing = reasonFor({
				devices: [unsupported],
				configManager: makeConfig({ isDeviceAllowed: () => false }),
			});

			expect(missing).toEqual({ name: 'Vacuum gone', model: '', reason: MISSING_TEXTS.notSupported });
		});

		it('should say it is not selected when the vacuum list rejects it', () => {
			const isDeviceAllowed = vi.fn().mockReturnValue(false);

			const missing = reasonFor({ configManager: makeConfig({ isDeviceAllowed }) });

			expect(missing.reason).toBe(MISSING_TEXTS.notSelected);
			expect(isDeviceAllowed).toHaveBeenCalledWith({ duid: 'gone', serialNumber: 'sn-gone' });
		});

		it('should say only one vacuum is used when another one is registered without server mode', () => {
			const missing = reasonFor({ registered: [makeDevice('duid-1')] });

			expect(missing.reason).toBe(MISSING_TEXTS.onlyOneVacuum);
		});

		it('should say it was not added when the connection failed before any vacuum was registered', () => {
			const missing = reasonFor({ completed: false, problem: 'connection' });

			expect(missing.reason).toBe(MISSING_TEXTS.notAdded);
		});

		it('should say it was not added when it was registered', () => {
			expect(reasonFor({ registered: [device] }).reason).toBe(MISSING_TEXTS.notAdded);
		});

		it('should say it was not added in server mode', () => {
			const configManager = makeConfig({ isServerModeEnabled: true });

			expect(reasonFor({ configManager }).reason).toBe(MISSING_TEXTS.notAdded);
		});

		it('should not list a vacuum that has a robot', () => {
			const snapshot = buildStatusSnapshot(
				makeSources({ robots: [robotWith()], devices: [makeDevice('duid-1')] }),
				NOW,
			);

			expect(snapshot.missing).toEqual([]);
		});
	});

	describe('summary', () => {
		const healthy = (duid: string) => robotWith({}, { device: makeDevice(duid) });
		const broken = (duid: string) => robotWith({}, { device: makeDevice(duid), lastVacuumErrorCode: 1 });
		const stopped = (duid: string) =>
			robotWith({ operationalState: OperationalState.Error }, { device: makeDevice(duid) });
		const silent = (duid: string) => robotWith({}, { device: makeDevice(duid), lastHeardAt: 0 });

		it.each([
			['No vacuums', []],
			['1 vacuum', [healthy('a')]],
			['3 vacuums', [healthy('a'), healthy('b'), healthy('c')]],
			['3 vacuums, 1 needs attention', [healthy('a'), broken('b'), healthy('c')]],
			['3 vacuums, 2 need attention', [stopped('a'), silent('b'), healthy('c')]],
		])('should say "%s"', (expected, robots) => {
			expect(buildStatusSnapshot(makeSources({ robots }), NOW).summary).toBe(expected);
		});
	});
});
