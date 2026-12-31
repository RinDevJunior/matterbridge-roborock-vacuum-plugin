import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { RoborockPluginPlatformConfig } from '../../model/RoborockPluginPlatformConfig.js';
import { mirrorOldSettings, runConfigMigrations } from '../../platform/configMigration.js';
import {
	buildV1Config,
	deleteValueAt,
	MIRROR_V2,
	MIRROR_V3,
	noopStep,
	SCHEMA_V1,
	SCHEMA_V2,
	SCHEMA_V3,
	setValueAt,
	toV2,
	toV3,
	toV3Unchanged,
	validateAgainstSchema,
	valueAt,
} from '../helpers/testSchemas.js';
import { asType, createMockLogger } from '../helpers/testUtils.js';

const NO_CHANGE = { configChanged: false, clearLogin: false, clearStorage: false };

/** Changes every value of the v2 layout to a new value. */
function changeEveryV2Value(config: RoborockPluginPlatformConfig): void {
	setValueAt(config, 'ui.title', 'Changed');
	setValueAt(config, 'devices.list', ['x']);
	setValueAt(config, 'timing.interval', 45);
	setValueAt(config, 'mail.secret', 'new-pw');
	setValueAt(config, 'mail.note', 'new note');
	setValueAt(config, 'toggles.alerts', false);
	setValueAt(config, 'toggles.maps', true);
}

/** Changes every value of the v3 layout to a new value. */
function changeEveryV3Value(config: RoborockPluginPlatformConfig): void {
	setValueAt(config, 'devices.title', 'V3 title');
	setValueAt(config, 'devices.list', ['x', 'y']);
	setValueAt(config, 'timing.intervalSeconds', 90);
	setValueAt(config, 'mail.secret', 'new-pw');
	setValueAt(config, 'mail.note', 'v3 note');
	setValueAt(config, 'toggles.alerts', false);
	setValueAt(config, 'toggles.maps', true);
}

describe('config schema versions (hand-written test schemas)', () => {
	let mockLogger: ReturnType<typeof createMockLogger>;

	beforeEach(() => {
		vi.clearAllMocks();
		mockLogger = createMockLogger();
	});

	afterEach(() => {
		vi.clearAllMocks();
	});

	describe('sanity of the test validator', () => {
		it('should pass a fresh v1 config against v1 and fail it against v2 and v3', () => {
			// Arrange
			const config = buildV1Config();
			// Act
			const v1Errors = validateAgainstSchema(config, SCHEMA_V1);
			const v2Errors = validateAgainstSchema(config, SCHEMA_V2);
			const v3Errors = validateAgainstSchema(config, SCHEMA_V3);
			// Assert
			expect(v1Errors).toEqual([]);
			expect(v2Errors.length).toBeGreaterThan(0);
			expect(v3Errors.length).toBeGreaterThan(0);
		});
	});

	describe('1 to 2 upgrade', () => {
		it('should set configVersion 2 and pass the v2 schema when upgrading from version 1', () => {
			// Arrange
			const config = buildV1Config();
			// Act
			const result = runConfigMigrations(config, mockLogger, [noopStep, toV2]);
			// Assert
			expect(result).toEqual({ configChanged: true, clearLogin: false, clearStorage: false });
			expect(config.configVersion).toBe(2);
			expect(validateAgainstSchema(config, SCHEMA_V2)).toEqual([]);
		});

		it('should copy every v1 value to its v2 path when upgrading from version 1', () => {
			// Arrange
			const config = buildV1Config();
			// Act
			runConfigMigrations(config, mockLogger, [noopStep, toV2]);
			// Assert
			expect(valueAt(config, 'devices')).toEqual({ list: ['a', 'b'] });
			expect(valueAt(config, 'ui')).toEqual({ title: 'Home' });
			expect(valueAt(config, 'timing')).toEqual({ interval: 30 });
			expect(valueAt(config, 'toggles')).toEqual({ alerts: true, maps: false });
			expect(valueAt(config, 'mail')).toEqual({ secret: 'pw', note: 'hello' });
		});

		it('should keep the old v1 values in place after the upgrade', () => {
			// Arrange
			const config = buildV1Config();
			// Act
			runConfigMigrations(config, mockLogger, [noopStep, toV2]);
			// Assert
			expect(valueAt(config, 'general')).toEqual({ title: 'Home', list: ['a', 'b'], interval: 30 });
			expect(valueAt(config, 'features')).toEqual({
				enabled: true,
				settings: { alerts: true, maps: false, secret: 'pw', note: 'hello' },
			});
		});
	});

	describe('1 to 3 upgrade', () => {
		it('should set configVersion 3 and pass the v3 schema when upgrading from version 1', () => {
			// Arrange
			const config = buildV1Config();
			// Act
			runConfigMigrations(config, mockLogger, [noopStep, toV2, toV3]);
			// Assert
			expect(config.configVersion).toBe(3);
			expect(validateAgainstSchema(config, SCHEMA_V3)).toEqual([]);
		});

		it('should apply the v3 renames and keep every v2 change when upgrading from version 1', () => {
			// Arrange
			const config = buildV1Config();
			// Act
			runConfigMigrations(config, mockLogger, [noopStep, toV2, toV3]);
			// Assert
			expect(valueAt(config, 'timing.intervalSeconds')).toBe(30);
			expect(valueAt(config, 'devices.title')).toBe('Home');
			expect(valueAt(config, 'devices.list')).toEqual(['a', 'b']);
			expect(valueAt(config, 'toggles')).toEqual({ alerts: true, maps: false });
			expect(valueAt(config, 'mail')).toEqual({ secret: 'pw', note: 'hello' });
		});
	});

	describe('2 to 1 downgrade', () => {
		it('should restore every v1 value when every v2 value was changed', () => {
			// Arrange
			const config = buildV1Config();
			runConfigMigrations(config, mockLogger, [noopStep, toV2]);
			changeEveryV2Value(config);
			// Act
			mirrorOldSettings(config, [MIRROR_V2], {});
			// Assert
			expect(validateAgainstSchema(config, SCHEMA_V1)).toEqual([]);
			expect(valueAt(config, 'general')).toEqual({ title: 'Changed', list: ['x'], interval: 45 });
			expect(valueAt(config, 'features')).toEqual({
				enabled: true,
				settings: { alerts: false, maps: true, secret: 'new-pw', note: 'new note' },
			});
		});

		it('should set the master switch on when either toggle is on after the downgrade', () => {
			// Arrange
			const config = buildV1Config();
			runConfigMigrations(config, mockLogger, [noopStep, toV2]);
			changeEveryV2Value(config);
			// Act
			mirrorOldSettings(config, [MIRROR_V2], {});
			// Assert
			expect(valueAt(config, 'features.enabled')).toBe(true);
		});

		it('should keep emptied lists empty when the v2 list is emptied', () => {
			// Arrange
			const config = buildV1Config();
			runConfigMigrations(config, mockLogger, [noopStep, toV2]);
			setValueAt(config, 'devices.list', []);
			// Act
			mirrorOldSettings(config, [MIRROR_V2], {});
			// Assert
			expect(valueAt(config, 'general.list')).toEqual([]);
		});

		it('should remove the old note when the v2 note was cleared', () => {
			// Arrange
			const config = buildV1Config();
			runConfigMigrations(config, mockLogger, [noopStep, toV2]);
			deleteValueAt(config, 'mail.note');
			// Act
			mirrorOldSettings(config, [MIRROR_V2], {});
			// Assert
			expect(Object.hasOwn(asType<object>(valueAt(config, 'features.settings')), 'note')).toBe(false);
		});

		it.each<[string, boolean, boolean, boolean]>([
			['both toggles are off', false, false, false],
			['only alerts is on', true, false, true],
			['only maps is on', false, true, true],
		])('should set the master switch from the toggles when %s', (_label, alerts, maps, enabled) => {
			// Arrange
			const config = buildV1Config();
			runConfigMigrations(config, mockLogger, [noopStep, toV2]);
			setValueAt(config, 'toggles.alerts', alerts);
			setValueAt(config, 'toggles.maps', maps);
			// Act
			mirrorOldSettings(config, [MIRROR_V2], {});
			// Assert
			expect(valueAt(config, 'features')).toMatchObject({ enabled, settings: { alerts, maps } });
		});

		it('should change nothing when an older engine with one step runs on the downgraded config', () => {
			// Arrange
			const config = buildV1Config();
			runConfigMigrations(config, mockLogger, [noopStep, toV2]);
			changeEveryV2Value(config);
			mirrorOldSettings(config, [MIRROR_V2], {});
			const before = structuredClone(config);
			// Act
			const result = runConfigMigrations(config, mockLogger, [noopStep]);
			// Assert
			expect(result).toEqual(NO_CHANGE);
			expect(config).toEqual(before);
			expect(config.configVersion).toBe(2);
		});
	});

	describe('3 to 1 downgrade', () => {
		it('should restore every v1 value from the v3 values when every v3 value was changed', () => {
			// Arrange
			const config = buildV1Config();
			runConfigMigrations(config, mockLogger, [noopStep, toV2, toV3]);
			changeEveryV3Value(config);
			// Act
			mirrorOldSettings(config, [MIRROR_V2, MIRROR_V3], {});
			// Assert
			expect(validateAgainstSchema(config, SCHEMA_V1)).toEqual([]);
			expect(valueAt(config, 'general')).toEqual({ title: 'V3 title', list: ['x', 'y'], interval: 90 });
			expect(valueAt(config, 'features')).toEqual({
				enabled: true,
				settings: { alerts: false, maps: true, secret: 'new-pw', note: 'v3 note' },
			});
		});

		it('should overwrite the stale v2 copies of the interval and title with the v3 values', () => {
			// Arrange
			const config = buildV1Config();
			runConfigMigrations(config, mockLogger, [noopStep, toV2, toV3]);
			changeEveryV3Value(config);
			// Act
			mirrorOldSettings(config, [MIRROR_V2, MIRROR_V3], {});
			// Assert
			expect(valueAt(config, 'ui.title')).toBe('V3 title');
			expect(valueAt(config, 'timing.interval')).toBe(90);
		});

		it('should still pass the v2 schema after a 3 to 1 downgrade', () => {
			// Arrange
			const config = buildV1Config();
			runConfigMigrations(config, mockLogger, [noopStep, toV2, toV3]);
			changeEveryV3Value(config);
			// Act
			mirrorOldSettings(config, [MIRROR_V2, MIRROR_V3], {});
			// Assert
			expect(validateAgainstSchema(config, SCHEMA_V2)).toEqual([]);
		});

		it('should change nothing when older engines with one or two steps run on the downgraded config', () => {
			// Arrange
			const config = buildV1Config();
			runConfigMigrations(config, mockLogger, [noopStep, toV2, toV3]);
			changeEveryV3Value(config);
			mirrorOldSettings(config, [MIRROR_V2, MIRROR_V3], {});
			const before = structuredClone(config);
			// Act
			const oneStep = runConfigMigrations(config, mockLogger, [noopStep]);
			const twoSteps = runConfigMigrations(config, mockLogger, [noopStep, toV2]);
			// Assert
			expect(oneStep).toEqual(NO_CHANGE);
			expect(twoSteps).toEqual(NO_CHANGE);
			expect(config).toEqual(before);
		});
	});

	describe('1 to 3 upgrade when version 3 has no change from version 2', () => {
		it('should reach configVersion 3 with the same sections as the version 2 upgrade', () => {
			// Arrange
			const expected = buildV1Config();
			runConfigMigrations(expected, mockLogger, [noopStep, toV2]);
			const config = buildV1Config();
			// Act
			const result = runConfigMigrations(config, mockLogger, [noopStep, toV2, toV3Unchanged]);
			// Assert
			expect(result).toEqual({ configChanged: true, clearLogin: false, clearStorage: false });
			expect(config.configVersion).toBe(3);
			expect({ ...config, configVersion: 2 }).toEqual(expected);
			expect(validateAgainstSchema(config, SCHEMA_V2)).toEqual([]);
		});

		it('should change only the version when a v2 config is run through the unchanged v3 step', () => {
			// Arrange
			const config = buildV1Config();
			runConfigMigrations(config, mockLogger, [noopStep, toV2]);
			const v2Snapshot = structuredClone(config);
			// Act
			const result = runConfigMigrations(config, mockLogger, [noopStep, toV2, toV3Unchanged]);
			// Assert
			expect(result).toEqual(NO_CHANGE);
			expect(config).toEqual({ ...v2Snapshot, configVersion: 3 });
		});

		it('should restore the v1 layout when the unchanged v3 config is downgraded to version 1', () => {
			// Arrange
			const config = buildV1Config();
			runConfigMigrations(config, mockLogger, [noopStep, toV2, toV3Unchanged]);
			// Act
			mirrorOldSettings(config, [MIRROR_V2, { moves: [] }], {});
			// Assert
			expect(validateAgainstSchema(config, SCHEMA_V1)).toEqual([]);
			expect(valueAt(config, 'general')).toEqual({ title: 'Home', list: ['a', 'b'], interval: 30 });
		});
	});
});
