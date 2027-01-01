import { type AnsiLogger, LogLevel } from 'matterbridge/logger';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { WATCHDOG_THRESHOLD_MS } from '../../constants/index.js';
import type { RoborockMatterbridgePlatform } from '../../module.js';
import type { DeviceRegistry } from '../../platform/deviceRegistry.js';
import type { Device, DeviceModel, DeviceSpecs, Home, Product } from '../../roborockCommunication/models/index.js';
import { updateFromHomeData } from '../../runtimes/handleHomeDataMessage.js';
import { FilterLogger } from '../../share/filterLogger.js';
import { NotifyMessageTypes } from '../../types/notifyMessageTypes.js';
import type { RoborockVacuumCleaner } from '../../types/roborockVacuumCleaner.js';
import { asPartial, asType, createMockLogger, setReadOnlyProperty } from '../helpers/testUtils.js';

const DUID = 'duid-1';

function createRobot(
	model: string,
	hasRealTimeConnection: boolean,
	lastUpdateAt: number | null,
): RoborockVacuumCleaner {
	return asPartial<RoborockVacuumCleaner>({
		lastUpdateAt,
		device: asPartial<Device>({
			duid: DUID,
			specs: asPartial<DeviceSpecs>({ model: asType<DeviceSpecs['model']>(model), hasRealTimeConnection }),
		}),
	});
}

function createDevice(productId: string, model: string, deviceStatus: Device['deviceStatus'] = {}): Device {
	return asPartial<Device>({
		duid: DUID,
		productId,
		schema: [],
		deviceStatus,
		specs: asPartial<DeviceSpecs>({ model: asType<DeviceSpecs['model']>(model) }),
	});
}

function createPlatform(robot: RoborockVacuumCleaner) {
	const updateRobotWithPayload = vi.fn().mockResolvedValue(undefined);
	const robotsMap = new Map<string, RoborockVacuumCleaner>([[DUID, robot]]);
	const registry = asPartial<DeviceRegistry>({
		get robotsMap() {
			return robotsMap;
		},
		getRobot: vi.fn().mockReturnValue(robot),
	});
	const platform = asPartial<RoborockMatterbridgePlatform>({
		log: createMockLogger() as AnsiLogger,
		registry,
		platformRunner: asPartial<RoborockMatterbridgePlatform['platformRunner']>({ updateRobotWithPayload }),
	});
	return { platform, updateRobotWithPayload };
}

describe('updateFromHomeData (gaps)', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	describe('product schema matching', () => {
		const productSchema = asType<Device['schema']>([{ marker: 'matched' }]);
		const product = asPartial<Product>({
			id: 'prod-match',
			model: asType<DeviceModel>('model-match'),
			schema: productSchema,
		});

		it.each([
			{
				label: 'productId equals product id',
				productId: 'prod-match',
				deviceModel: 'other.device',
				robotModel: 'other.robot',
				expected: productSchema,
			},
			{
				label: 'robot model equals product model',
				productId: 'prod-other',
				deviceModel: 'other.device',
				robotModel: 'model-match',
				expected: productSchema,
			},
			{
				label: 'device model equals product model',
				productId: 'prod-other',
				deviceModel: 'model-match',
				robotModel: 'other.robot',
				expected: productSchema,
			},
			{
				label: 'no product field matches',
				productId: 'prod-other',
				deviceModel: 'other.device',
				robotModel: 'other.robot',
				expected: [],
			},
		])('should assign schema when $label', async ({ productId, deviceModel, robotModel, expected }) => {
			// Arrange
			const robot = createRobot(robotModel, false, null);
			const { platform } = createPlatform(robot);
			const device = createDevice(productId, deviceModel);
			const homeData = asPartial<Home>({ products: [product], devices: [device], receivedDevices: [] });
			// Act
			await updateFromHomeData(homeData, platform);
			// Assert
			expect(device.schema).toEqual(expected);
		});
	});

	describe('debug logging', () => {
		it('should log no secret from the home data or the device when debug is on', async () => {
			// Arrange
			const { platform } = createPlatform(createRobot('roborock.vacuum.s7', false, null));
			const device = createDevice('prod-1', 'roborock.vacuum.s7', { state: 5 });
			Object.assign(device, {
				localKey: 'FAKE-LOCAL-KEY',
				store: {
					userData: { token: 'FAKE-TOKEN', rriot: { u: 'FAKE-U', s: 'FAKE-S', h: 'FAKE-H', k: 'FAKE-K' } },
				},
			});
			const secretHomeData = asPartial<Home>({ products: [], devices: [device], receivedDevices: [] });

			// Act
			await updateFromHomeData(secretHomeData, platform);

			// Assert
			const debugCalls = vi.mocked(platform.log.debug).mock.calls;
			expect(debugCalls.length).toBeGreaterThan(0);
			const debugText = debugCalls.map((call) => call.join(' ')).join('\n');
			for (const secret of ['FAKE-TOKEN', 'FAKE-U', 'FAKE-S', 'FAKE-H', 'FAKE-K', 'FAKE-LOCAL-KEY']) {
				expect(debugText).not.toContain(secret);
			}
		});

		it('should skip the home data debug lines and still update the robot state when the level is INFO', async () => {
			// Arrange
			const delegate = createMockLogger();
			delegate.logLevel = LogLevel.INFO;
			const robot = createRobot('roborock.vacuum.s7', true, null);
			const { platform, updateRobotWithPayload } = createPlatform(robot);
			setReadOnlyProperty(platform, 'log', new FilterLogger(delegate));
			const device = createDevice('prod-1', 'roborock.vacuum.s7', { state: 5 });
			const homeData = asPartial<Home>({ products: [], devices: [device], receivedDevices: [] });

			// Act
			await updateFromHomeData(homeData, platform);

			// Assert
			expect(delegate.debug).not.toHaveBeenCalled();
			const forwardedText = vi
				.mocked(delegate.log)
				.mock.calls.map((call) => call.join(' '))
				.join('\n');
			expect(forwardedText).not.toContain('updateFromHomeData-');
			expect(updateRobotWithPayload.mock.calls).toEqual([
				[{ type: NotifyMessageTypes.DeviceStatusSimple, data: { duid: DUID, status: 5 } }],
			]);
		});
	});

	describe('device status refresh gating', () => {
		const NOW = new Date('2026-10-12T00:00:00.000Z');

		beforeEach(() => {
			vi.useFakeTimers();
			vi.setSystemTime(NOW);
		});

		afterEach(() => {
			vi.clearAllTimers();
			vi.useRealTimers();
		});

		it.each([
			{
				label: 'real-time connection is up but the last update is stale',
				hasRealTimeConnection: true,
				lastUpdateAt: NOW.getTime() - WATCHDOG_THRESHOLD_MS - 1,
				shouldUpdate: true,
			},
			{
				label: 'real-time connection is up but no update was ever received',
				hasRealTimeConnection: true,
				lastUpdateAt: null,
				shouldUpdate: true,
			},
			{
				label: 'real-time connection is up and the last update is fresh',
				hasRealTimeConnection: true,
				lastUpdateAt: NOW.getTime(),
				shouldUpdate: false,
			},
			{
				label: 'real-time connection is down even though the last update is fresh',
				hasRealTimeConnection: false,
				lastUpdateAt: NOW.getTime(),
				shouldUpdate: true,
			},
		])(
			'should update status: $shouldUpdate when $label',
			async ({ hasRealTimeConnection, lastUpdateAt, shouldUpdate }) => {
				// Arrange
				const robot = createRobot('roborock.vacuum.s7', hasRealTimeConnection, lastUpdateAt);
				const { platform, updateRobotWithPayload } = createPlatform(robot);
				const device = createDevice('prod-1', 'roborock.vacuum.s7', { state: 5 });
				const homeData = asPartial<Home>({ products: [], devices: [device], receivedDevices: [] });
				const expectedCalls = shouldUpdate
					? [[{ type: NotifyMessageTypes.DeviceStatusSimple, data: { duid: DUID, status: 5 } }]]
					: [];
				// Act
				await updateFromHomeData(homeData, platform);
				// Assert
				expect(updateRobotWithPayload.mock.calls).toEqual(expectedCalls);
			},
		);
	});
});
