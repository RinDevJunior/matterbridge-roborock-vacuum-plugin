import { RvcOperationalState, ServiceArea } from 'matterbridge/matter/clusters';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
	createDefaultSettingsSections,
	type RoborockPluginPlatformConfig,
} from '../../../model/RoborockPluginPlatformConfig.js';
import { RoborockMatterbridgePlatform } from '../../../module.js';
import { PlatformConfigManager } from '../../../platform/platformConfigManager.js';
import { PluginCommands } from '../../../platform/pluginCommands/pluginCommands.js';
import { answerCommandRequest, readStatusPage } from '../../../platform/statusPage/statusPage.js';
import type { RoborockService } from '../../../services/roborockService.js';
import {
	makeArea,
	makeConfig,
	makeDevice,
	makeRobot,
	makeSecretSources,
	makeService,
	makeSources,
	SECRET_IP,
	SECRET_MARK,
	type SourcesOptions,
} from '../../helpers/statusSources.js';
import { asPartial, createMockLogger, createMockMatterbridge } from '../../helpers/testUtils.js';

function makeRunningSources(options: SourcesOptions = {}) {
	const robot = makeRobot({ operationalState: RvcOperationalState.OperationalState.Docked });
	return makeSources({ robots: [robot], ...options });
}

function makePlatformConfig(): RoborockPluginPlatformConfig {
	return asPartial<RoborockPluginPlatformConfig>({
		name: 'Test',
		authentication: { username: 'u@example.com', region: 'US', authenticationMethod: 'Password' },
		...createDefaultSettingsSections(),
	});
}

describe('readStatusPage', () => {
	describe('requests', () => {
		it('should return the data with a report for GET status', () => {
			const data = readStatusPage(makeRunningSources(), 'GET', 'status');

			expect(data?.state).toBe('running');
			expect(data?.vacuums).toHaveLength(1);
			expect(data?.report).toContain('Roborock plugin report');
		});

		it.each([
			['POST', 'status'],
			['GET', 'report'],
			['GET', 'nope'],
			['GET', undefined],
		])('should return undefined for %s %s', (method, path) => {
			expect(readStatusPage(makeRunningSources(), method, path)).toBeUndefined();
		});

		it('should answer with starting from the platform before the start', async () => {
			const platform = new RoborockMatterbridgePlatform(
				createMockMatterbridge(),
				createMockLogger(),
				makePlatformConfig(),
			);

			const data = await platform.onFetch('GET', 'status');

			expect(data).toEqual(expect.objectContaining({ state: 'starting', vacuums: [] }));
		});

		it('should only call service methods that read from memory', () => {
			const readers = makeService({
				getSupportedAreas: vi.fn().mockReturnValue([makeArea(1, 0, 'Kitchen')]),
			});
			const allowed = [
				'getConnectionRoute',
				'getSupportedAreas',
				'getSupportedAreasIndexMap',
				'getSupportedMaps',
				'getProgress',
			];
			const used: string[] = [];
			const roborockService = new Proxy(readers, {
				get(target, property, receiver): unknown {
					used.push(String(property));
					return Reflect.get(target, property, receiver);
				},
			});
			const robot = makeRobot({ operationalState: RvcOperationalState.OperationalState.Running, currentArea: 1 });

			readStatusPage(makeSources({ robots: [robot], roborockService }), 'GET', 'status');

			expect(used.length).toBeGreaterThan(0);
			expect(used.filter((name) => !allowed.includes(name))).toEqual([]);
		});
	});

	describe('privacy', () => {
		it('should not contain any secret or personal value', () => {
			const answer = JSON.stringify(readStatusPage(makeSecretSources(), 'GET', 'status'));

			expect(answer).toContain('Kitchen');
			expect(answer).toContain('Not shown 1');
			expect(answer).not.toContain(SECRET_MARK);
			expect(answer).not.toContain(SECRET_IP);
		});
	});

	describe('report', () => {
		it('should have no vacuum, room or floor name but keep the facts', () => {
			const device = makeDevice('duid-1', { name: 'Robby' });
			const robot = makeRobot(
				{ operationalState: RvcOperationalState.OperationalState.Running, currentArea: 1, batPercentRemaining: 152 },
				{ device, lastHeardAt: Date.now() },
			);
			const roborockService = makeService({
				getSupportedMaps: vi.fn().mockReturnValue([new ServiceArea.Map({ mapId: 0, name: 'Cellar' })]),
				getSupportedAreas: vi.fn().mockReturnValue([makeArea(1, 0, 'Kitchen'), makeArea(2, 0, 'Study')]),
			});
			const sources = makeSources({
				robots: [robot],
				devices: [makeDevice('gone', { name: 'Ghost' })],
				roborockService,
			});

			const data = readStatusPage(sources, 'GET', 'status');
			const report = data?.report ?? '';

			expect(data?.vacuums[0].detail).toBe('In the Kitchen');
			for (const name of ['Robby', 'Kitchen', 'Study', 'Cellar', 'Ghost']) expect(report).not.toContain(name);
			expect(report).toContain('Matterbridge: 3.11.9, childbridge mode');
			expect(report).toContain(`Node: ${process.version}`);
			expect(report).toContain('State: running');
			expect(report).toContain('Vacuum 1: Roborock S8 (roborock.vacuum.a51)');
			expect(report).toContain('Firmware: 02.00.00');
			expect(report).toContain('State: Cleaning');
			expect(report).toContain('Battery: 76%');
			expect(report).toContain('Floors: 1');
			expect(report).toContain('Rooms: 2');
			expect(report).toContain('Not shown 1: roborock.vacuum.a51');
		});

		it('should say unknown for values that are not there', () => {
			const device = makeDevice('duid-1', { fv: '', store: undefined });
			const robot = makeRobot({}, { device, lastUpdateAt: null });

			const report = readStatusPage(makeSources({ robots: [robot] }), 'GET', 'status')?.report;

			expect(report).toContain('Vacuum 1: unknown product (roborock.vacuum.a51)');
			expect(report).toContain('Firmware: unknown');
			expect(report).toContain('Battery: unknown');
			expect(report).toContain('Dock: unknown');
			expect(report).toContain('Error: none');
		});

		it.each([
			[true, 'on'],
			[false, 'off'],
		])('should show every setting as %s -> %s', (enabled, word) => {
			const configManager = makeConfig({
				isServerModeEnabled: enabled,
				isMultipleMapEnabled: enabled,
				isLiveMapUpdatesEnabled: enabled,
				isCustomCleanModeMappingEnabled: enabled,
				includeVacuumErrorStatus: enabled,
				includeDockStationStatus: enabled,
				isFilterMonitoringEnabled: enabled,
				isReachabilityEnabled: enabled,
				refreshInterval: 45,
			});
			const roborockService = asPartial<RoborockService>({});

			const report = readStatusPage(makeSources({ configManager, roborockService }), 'GET', 'status')?.report;

			for (const label of [
				'Each vacuum as its own device',
				'More than one floor',
				'Live map updates',
				'Own cleaning modes',
				'Error reporting',
				'Dock reporting',
				'Filter',
				'Offline detection',
			]) {
				expect(report).toContain(`  ${label}: ${word}\n`);
			}
			expect(report).toContain('Update interval: 45 s');
		});
	});
});

describe('answerCommandRequest', () => {
	let commands: PluginCommands;

	beforeEach(() => {
		commands = new PluginCommands(makeRunningSources());
		vi.spyOn(commands, 'run');
	});

	it('should answer the help text when a command is posted', async () => {
		const answer = await answerCommandRequest(commands, 'POST', { command: 'help' });

		expect(answer?.output).toContain('Show this list');
		expect(answer?.failed).toBeUndefined();
		expect(commands.run).toHaveBeenCalledWith('help');
	});

	it.each(['GET', 'PUT', 'DELETE'])('should return undefined and run nothing when the method is %s', async (method) => {
		const answer = await answerCommandRequest(commands, method, { command: 'help' });

		expect(answer).toBeUndefined();
		expect(commands.run).not.toHaveBeenCalled();
	});

	it.each([
		['undefined', undefined],
		['null', null],
		['a string', 'help'],
		['an array', []],
		['an empty object', {}],
		['a number as command', { command: 5 }],
	])('should return undefined and run nothing when the body is %s', async (_name, body) => {
		const answer = await answerCommandRequest(commands, 'POST', body);

		expect(answer).toBeUndefined();
		expect(commands.run).not.toHaveBeenCalled();
	});
});

describe('platform onFetch', () => {
	let platform: RoborockMatterbridgePlatform;

	beforeEach(() => {
		platform = new RoborockMatterbridgePlatform(createMockMatterbridge(), createMockLogger(), makePlatformConfig());
	});

	it('should answer a posted command', async () => {
		const answer = await platform.onFetch('POST', 'command', {}, { command: 'help' });

		expect(answer).toEqual({ output: expect.stringContaining('Show this list') });
	});

	it('should return undefined for GET command', async () => {
		expect(await platform.onFetch('GET', 'command')).toBeUndefined();
	});

	it('should still answer GET status', async () => {
		expect(await platform.onFetch('GET', 'status')).toEqual(expect.objectContaining({ state: 'starting' }));
	});
});
