import { RvcCleanMode } from 'matterbridge/matter/clusters';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { CleanModeSetting } from '../../../behaviors/roborock.vacuum/core/CleanModeSetting.js';
import { CleanSequenceType } from '../../../behaviors/roborock.vacuum/enums/CleanSequenceType.js';
import { MopRoute, MopWaterFlow, VacuumSuctionPower } from '../../../behaviors/roborock.vacuum/enums/index.js';
import type { RoborockMatterbridgePlatform } from '../../../module.js';
import { Device, DeviceModel } from '../../../roborockCommunication/models/index.js';
import { handleCleanModeUpdate } from '../../../runtimes/handlers/cleanModeHandler.js';
import type { RoborockVacuumCleaner } from '../../../types/roborockVacuumCleaner.js';
import { asPartial, createMockConfigManager, createMockLogger } from '../../helpers/testUtils.js';

function createMockRobot(): RoborockVacuumCleaner {
	return asPartial<RoborockVacuumCleaner>({
		device: asPartial<Device>({
			duid: 'test-duid',
			specs: asPartial<Device['specs']>({ model: DeviceModel.S5 }),
		}),
		cleanModeSetting: undefined,
		updateAttribute: vi.fn().mockResolvedValue(true),
	});
}

function createMockPlatform(): RoborockMatterbridgePlatform {
	return asPartial<RoborockMatterbridgePlatform>({
		log: createMockLogger(),
		configManager: createMockConfigManager({ forceRunAtDefault: false }),
	});
}

describe('handleCleanModeUpdate gap coverage', () => {
	let robot: RoborockVacuumCleaner;
	let platform: RoborockMatterbridgePlatform;

	beforeEach(() => {
		vi.clearAllMocks();
		robot = createMockRobot();
		platform = createMockPlatform();
	});

	it('should store the setting with Persist sequence type when seq_type is undefined', async () => {
		await handleCleanModeUpdate(
			robot,
			{
				suctionPower: VacuumSuctionPower.Balanced,
				waterFlow: MopWaterFlow.Off,
				distance_off: 0,
				mopRoute: MopRoute.Standard,
				seq_type: undefined,
			},
			platform,
		);

		expect(robot.cleanModeSetting).toEqual(
			new CleanModeSetting(
				VacuumSuctionPower.Balanced,
				MopWaterFlow.Off,
				0,
				MopRoute.Standard,
				CleanSequenceType.Persist,
			),
		);
	});

	describe('calculated clean mode logging', () => {
		const CLEAN_MODE_MESSAGE = 'Calculated current clean mode:';

		function cleanModeLogCalls(level: 'notice' | 'debug'): unknown[] {
			return vi
				.mocked(platform.log[level])
				.mock.calls.filter(([message]) => typeof message === 'string' && message.startsWith(CLEAN_MODE_MESSAGE));
		}

		it('should log the clean mode at notice once and at debug when the same mode repeats', async () => {
			// Arrange
			const message = {
				suctionPower: VacuumSuctionPower.Balanced,
				waterFlow: MopWaterFlow.Off,
				distance_off: 0,
				mopRoute: MopRoute.Standard,
				seq_type: CleanSequenceType.OneTime,
			};

			// Act
			await handleCleanModeUpdate(robot, message, platform);
			await handleCleanModeUpdate(robot, message, platform);

			// Assert
			expect(cleanModeLogCalls('notice')).toHaveLength(1);
			expect(cleanModeLogCalls('debug')).toHaveLength(1);
		});

		it('should log the clean mode at notice again when a different mode is calculated', async () => {
			// Arrange
			const balanced = {
				suctionPower: VacuumSuctionPower.Balanced,
				waterFlow: MopWaterFlow.Off,
				distance_off: 0,
				mopRoute: MopRoute.Standard,
				seq_type: CleanSequenceType.OneTime,
			};
			const max = { ...balanced, suctionPower: VacuumSuctionPower.Max };

			// Act
			await handleCleanModeUpdate(robot, balanced, platform);
			await handleCleanModeUpdate(robot, max, platform);

			// Assert
			const modes = vi.mocked(robot.updateAttribute).mock.calls.map(([, , value]) => value);
			expect(modes).toHaveLength(2);
			expect(modes[0]).not.toBe(modes[1]);
			expect(cleanModeLogCalls('notice')).toHaveLength(2);
			expect(cleanModeLogCalls('debug')).toHaveLength(0);
		});
	});

	it('should keep the provided sequence type when seq_type is set', async () => {
		await handleCleanModeUpdate(
			robot,
			{
				suctionPower: VacuumSuctionPower.Balanced,
				waterFlow: MopWaterFlow.Off,
				distance_off: 0,
				mopRoute: MopRoute.Standard,
				seq_type: CleanSequenceType.OneTime,
			},
			platform,
		);

		expect(robot.cleanModeSetting?.sequenceType).toBe(CleanSequenceType.OneTime);
	});

	it('should skip the clean mode update when mopRoute is undefined', async () => {
		await handleCleanModeUpdate(
			robot,
			{
				suctionPower: VacuumSuctionPower.Balanced,
				waterFlow: MopWaterFlow.Off,
				distance_off: 0,
				mopRoute: undefined,
				seq_type: CleanSequenceType.Persist,
			},
			platform,
		);

		expect(robot.cleanModeSetting).toBeUndefined();
		expect(robot.updateAttribute).not.toHaveBeenCalledWith(
			RvcCleanMode.id,
			'currentMode',
			expect.anything(),
			expect.anything(),
		);
	});
});
