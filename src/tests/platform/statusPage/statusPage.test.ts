import { RvcOperationalState, ServiceArea } from 'matterbridge/matter/clusters';
import { describe, expect, it, vi } from 'vitest';

import {
	createDefaultSettingsSections,
	type RoborockPluginPlatformConfig,
} from '../../../model/RoborockPluginPlatformConfig.js';
import { RoborockMatterbridgePlatform } from '../../../module.js';
import { PlatformConfigManager } from '../../../platform/platformConfigManager.js';
import { readStatusPage } from '../../../platform/statusPage/statusPage.js';
import { type Device, DeviceModel, type DeviceSpecs } from '../../../roborockCommunication/models/index.js';
import type { RoborockService } from '../../../services/roborockService.js';
import {
	makeArea,
	makeConfig,
	makeDevice,
	makeRobot,
	makeService,
	makeSources,
	type SourcesOptions,
} from '../../helpers/statusSources.js';
import { asPartial, asType, createMockLogger, createMockMatterbridge } from '../../helpers/testUtils.js';

function makeRunningSources(options: SourcesOptions = {}) {
	const robot = makeRobot({ operationalState: RvcOperationalState.OperationalState.Docked });
	return makeSources({ robots: [robot], ...options });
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
			const config = asPartial<RoborockPluginPlatformConfig>({
				name: 'Test',
				authentication: { username: 'u@example.com', region: 'US', authenticationMethod: 'Password' },
				...createDefaultSettingsSections(),
			});
			const platform = new RoborockMatterbridgePlatform(createMockMatterbridge(), createMockLogger(), config);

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
		const MARK = 'SECRET-';
		const secret = (name: string): string => `${MARK}${name}`;

		function makeSecretDevice(id: string): Device {
			return asType<Device>({
				...makeDevice(secret(`duid-${id}`), { name: 'Robby' }),
				sn: secret('sn'),
				serialNumber: secret('serial'),
				localKey: secret('local-key'),
				ip: '192.168.77.88',
				specs: asPartial<DeviceSpecs>({
					model: DeviceModel.S8,
					id: secret('spec-id'),
					serialNumber: secret('spec-serial'),
				}),
				store: {
					localKey: secret('store-local-key'),
					userData: {
						username: secret('store-user'),
						token: secret('token'),
						rruid: secret('rruid'),
						rriot: { u: secret('u'), s: secret('s'), h: secret('h'), k: secret('k') },
					},
					homeData: { name: secret('home'), products: [] },
				},
			});
		}

		it('should not contain any secret or personal value', () => {
			const config = asPartial<RoborockPluginPlatformConfig>({
				name: 'Test',
				authentication: {
					username: secret('user@example.com'),
					password: secret('password'),
					verificationCode: secret('code'),
					region: 'US',
					authenticationMethod: 'Password',
				},
				...createDefaultSettingsSections(),
			});
			config.email = {
				...config.email,
				enableEmailNotification: true,
				smtpHost: secret('smtp-host'),
				smtpUser: secret('smtp-user'),
				smtpPassword: secret('smtp-password'),
				recipient: secret('recipient@example.com'),
			};
			const device = makeSecretDevice('a');
			const robot = makeRobot(
				{ operationalState: RvcOperationalState.OperationalState.Running, currentArea: 1 },
				{ device, serialNumber: secret('robot-serial'), lastVacuumErrorCode: 1 },
			);
			const sources = makeSources({
				robots: [robot],
				devices: [device, makeSecretDevice('b')],
				configManager: PlatformConfigManager.create(config, createMockLogger()),
				roborockService: makeService({
					getSupportedAreas: vi.fn().mockReturnValue([makeArea(1, 0, 'Kitchen')]),
				}),
			});

			const answer = JSON.stringify(readStatusPage(sources, 'GET', 'status'));

			expect(answer).toContain('Kitchen');
			expect(answer).toContain('Not shown 1');
			expect(answer).not.toContain(MARK);
			expect(answer).not.toContain('192.168.77.88');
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
