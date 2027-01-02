import { RvcOperationalState } from 'matterbridge/matter/clusters';
import { describe, expect, it } from 'vitest';

import {
	describeState,
	describeVacuumError,
	formatAge,
	toWords,
	VACUUM_ERROR_TEXTS,
} from '../../../platform/statusPage/statusTexts.js';
import { VacuumErrorCode } from '../../../roborockCommunication/enums/index.js';

const errorCodes = Object.values(VacuumErrorCode).filter(
	(value): value is VacuumErrorCode => typeof value === 'number' && value !== VacuumErrorCode.None,
);
const operationalStates = Object.values(RvcOperationalState.OperationalState).filter(
	(value): value is RvcOperationalState.OperationalState => typeof value === 'number',
);

describe('statusTexts', () => {
	describe('VACUUM_ERROR_TEXTS', () => {
		it.each(errorCodes)('should have a text when the error code is %s', (code) => {
			expect(VACUUM_ERROR_TEXTS.get(code)).toBeTruthy();
		});
	});

	describe('describeVacuumError', () => {
		it.each([undefined, 0])('should return undefined when the code is %s', (code) => {
			expect(describeVacuumError(code, true)).toBeUndefined();
		});

		it('should return the text with the code when the code is known', () => {
			expect(describeVacuumError(VacuumErrorCode.LidarBlocked, true)).toBe(
				`LiDAR sensor is blocked or obstructed (code ${VacuumErrorCode.LidarBlocked})`,
			);
		});

		it('should return only the number when the code is unknown', () => {
			expect(describeVacuumError(9999, true)).toBe('Error code 9999');
		});

		it('should return only the number when the names are not known for the model', () => {
			expect(describeVacuumError(VacuumErrorCode.LidarBlocked, false)).toBe(
				`Error code ${VacuumErrorCode.LidarBlocked}`,
			);
		});
	});

	describe('describeState', () => {
		it.each(operationalStates)('should give a text when the operational state is %s', (operationalState) => {
			expect(describeState(operationalState, 'Cleaning')).not.toBe('');
		});

		it.each([
			[RvcOperationalState.OperationalState.Running, 'Mapping', 'Mapping'],
			[RvcOperationalState.OperationalState.Running, 'Cleaning', 'Cleaning'],
			[RvcOperationalState.OperationalState.Error, 'Idle', 'Stopped with an error'],
			[RvcOperationalState.OperationalState.SeekingCharger, 'Idle', 'Going to the dock'],
			[RvcOperationalState.OperationalState.Docked, 'Idle', 'Docked'],
			[RvcOperationalState.OperationalState.Paused, 'Idle', 'Paused'],
		])('should describe state %s in run mode %s as %s', (operationalState, runMode, expected) => {
			expect(describeState(operationalState, runMode)).toBe(expected);
		});
	});

	describe('toWords', () => {
		it('should split and lower-case when the name is in PascalCase', () => {
			expect(toWords('WaterTankEmpty')).toBe('Water tank empty');
		});

		it('should return an empty text when the name is empty', () => {
			expect(toWords('')).toBe('');
		});
	});

	describe('formatAge', () => {
		const second = 1000;
		const minute = 60 * second;
		const hour = 60 * minute;

		it.each([
			[-5 * second, '0 seconds ago'],
			[0, '0 seconds ago'],
			[second, '1 second ago'],
			[59 * second, '59 seconds ago'],
			[60 * second, '1 minute ago'],
			[2 * minute, '2 minutes ago'],
			[59 * minute, '59 minutes ago'],
			[119 * minute, '1 hour ago'],
			[47 * hour, '47 hours ago'],
			[48 * hour, '2 days ago'],
		])('should format %i ms as "%s"', (ms, expected) => {
			expect(formatAge(ms)).toBe(expected);
		});
	});
});
