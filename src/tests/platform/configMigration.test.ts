import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { RoborockPluginPlatformConfig } from '../../model/RoborockPluginPlatformConfig.js';
import {
	type ConfigMigrationResult,
	type ConfigMigrationStep,
	moveSettings,
	runConfigMigrations,
} from '../../platform/configMigration.js';
import { asType, createMockLogger } from '../helpers/testUtils.js';

const NO_CHANGE: ConfigMigrationResult = { configChanged: false, clearLogin: false, clearStorage: false };

function buildOldConfig(): RoborockPluginPlatformConfig {
	return asType<RoborockPluginPlatformConfig>({
		name: 'matterbridge-roborock-vacuum-plugin',
		authentication: {
			username: 'user@example.com',
			region: 'EU',
			authenticationMethod: 'Password',
			password: 'secret',
			forceAuthentication: true,
		},
		pluginConfiguration: {
			whiteList: [],
			enableMultipleMap: true,
			refreshInterval: 60,
		},
		advancedFeature: {
			enableAdvancedFeature: true,
			settings: {
				clearStorageOnStartup: true,
				enableLiveMapUpdates: true,
				showRoutinesAsRoom: false,
			},
		},
	});
}

function buildConfig(configVersion?: unknown): RoborockPluginPlatformConfig {
	return asType<RoborockPluginPlatformConfig>({ name: 'matterbridge-roborock-vacuum-plugin', configVersion });
}

describe('runConfigMigrations', () => {
	let mockLogger: ReturnType<typeof createMockLogger>;

	beforeEach(() => {
		vi.clearAllMocks();
		mockLogger = createMockLogger();
	});

	describe('step 1 with a sample old config', () => {
		it('should migrate legacy switches, remove both keys, keep other values, and stamp configVersion 2', () => {
			// Arrange
			const config = buildOldConfig();
			// Act
			const result = runConfigMigrations(config, mockLogger);
			// Assert
			expect(result).toEqual({ configChanged: true, clearLogin: true, clearStorage: true });
			expect(Object.hasOwn(config.authentication, 'forceAuthentication')).toBe(false);
			expect(Object.hasOwn(config.advancedFeature?.settings ?? {}, 'clearStorageOnStartup')).toBe(false);
			expect(config.authentication.username).toBe('user@example.com');
			expect(config.authentication.region).toBe('EU');
			expect(config.pluginConfiguration?.enableMultipleMap).toBe(true);
			expect(config.advancedFeature?.settings?.enableLiveMapUpdates).toBe(true);
			expect(config.advancedFeature?.settings?.showRoutinesAsRoom).toBe(false);
			expect(config.configVersion).toBe(2);
		});

		it('should report no changes and leave the config untouched when run a second time', () => {
			// Arrange
			const config = buildOldConfig();
			runConfigMigrations(config, mockLogger);
			const afterFirstRun = structuredClone(config);
			// Act
			const result = runConfigMigrations(config, mockLogger);
			// Assert
			expect(result).toEqual({ configChanged: false, clearLogin: false, clearStorage: false });
			expect(config).toEqual(afterFirstRun);
		});
	});

	describe('runner with injected steps', () => {
		it('should run both steps in order and stamp configVersion 2 when configVersion is missing', () => {
			// Arrange
			const order: string[] = [];
			const first = vi.fn<ConfigMigrationStep>(() => {
				order.push('first');
				return NO_CHANGE;
			});
			const second = vi.fn<ConfigMigrationStep>(() => {
				order.push('second');
				return NO_CHANGE;
			});
			const config = buildConfig();
			// Act
			runConfigMigrations(config, mockLogger, [first, second]);
			// Assert
			expect(order).toEqual(['first', 'second']);
			expect(config.configVersion).toBe(2);
		});

		it('should run only the second step and stamp configVersion 2 when configVersion is 1', () => {
			// Arrange
			const first = vi.fn<ConfigMigrationStep>(() => NO_CHANGE);
			const second = vi.fn<ConfigMigrationStep>(() => NO_CHANGE);
			const config = buildConfig(1);
			// Act
			runConfigMigrations(config, mockLogger, [first, second]);
			// Assert
			expect(first).not.toHaveBeenCalled();
			expect(second).toHaveBeenCalledTimes(1);
			expect(config.configVersion).toBe(2);
		});

		it('should run no step and report no change when configVersion equals the latest', () => {
			// Arrange
			const first = vi.fn<ConfigMigrationStep>(() => NO_CHANGE);
			const second = vi.fn<ConfigMigrationStep>(() => NO_CHANGE);
			const config = buildConfig(2);
			// Act
			const result = runConfigMigrations(config, mockLogger, [first, second]);
			// Assert
			expect(result).toEqual(NO_CHANGE);
			expect(first).not.toHaveBeenCalled();
			expect(second).not.toHaveBeenCalled();
			expect(config.configVersion).toBe(2);
		});

		it('should run no step and keep configVersion 9 when the saved version is newer', () => {
			// Arrange
			const first = vi.fn<ConfigMigrationStep>(() => NO_CHANGE);
			const second = vi.fn<ConfigMigrationStep>(() => NO_CHANGE);
			const config = buildConfig(9);
			// Act
			const result = runConfigMigrations(config, mockLogger, [first, second]);
			// Assert
			expect(result).toEqual(NO_CHANGE);
			expect(first).not.toHaveBeenCalled();
			expect(second).not.toHaveBeenCalled();
			expect(config.configVersion).toBe(9);
		});

		it.each<[string, unknown]>([
			['a string', '1'],
			['a negative number', -1],
			['a fraction', 1.5],
			['null', null],
		])('should treat configVersion as 0 and run every step when it is %s', (_label, value) => {
			// Arrange
			const first = vi.fn<ConfigMigrationStep>(() => NO_CHANGE);
			const second = vi.fn<ConfigMigrationStep>(() => NO_CHANGE);
			const config = buildConfig(value);
			// Act
			runConfigMigrations(config, mockLogger, [first, second]);
			// Assert
			expect(first).toHaveBeenCalledTimes(1);
			expect(second).toHaveBeenCalledTimes(1);
			expect(config.configVersion).toBe(2);
		});

		it('should combine the flags of all steps with OR', () => {
			// Arrange
			const first = vi.fn<ConfigMigrationStep>(() => ({ configChanged: false, clearLogin: true, clearStorage: false }));
			const second = vi.fn<ConfigMigrationStep>(() => ({ configChanged: true, clearLogin: false, clearStorage: true }));
			const config = buildConfig();
			// Act
			const result = runConfigMigrations(config, mockLogger, [first, second]);
			// Assert
			expect(result).toEqual({ configChanged: true, clearLogin: true, clearStorage: true });
		});

		it('should report configChanged false when a step only changes the version', () => {
			// Arrange
			const step = vi.fn<ConfigMigrationStep>(() => NO_CHANGE);
			const config = buildConfig();
			// Act
			const result = runConfigMigrations(config, mockLogger, [step]);
			// Assert
			expect(result.configChanged).toBe(false);
			expect(config.configVersion).toBe(1);
		});

		it('should throw the step error and leave configVersion unset when a step throws', () => {
			// Arrange
			const failing = vi.fn<ConfigMigrationStep>(() => {
				throw new Error('step failed');
			});
			const config = buildConfig();
			// Act
			const act = () => runConfigMigrations(config, mockLogger, [failing]);
			// Assert
			expect(act).toThrow('step failed');
			expect(config.configVersion).toBeUndefined();
		});
	});
});

describe('moveSettings', () => {
	let mockLogger: ReturnType<typeof createMockLogger>;

	function buildMoveConfig(plain: Record<string, unknown>): RoborockPluginPlatformConfig {
		return asType<RoborockPluginPlatformConfig>(plain);
	}

	function viewOf(config: RoborockPluginPlatformConfig): Record<string, unknown> {
		return asType<Record<string, unknown>>(config);
	}

	beforeEach(() => {
		vi.clearAllMocks();
		mockLogger = createMockLogger();
	});

	describe('copy', () => {
		it('should copy the value to the new path and keep the old value when the new path is absent', () => {
			// Arrange
			const config = buildMoveConfig({ oldSection: { token: 'abc' } });
			const step = moveSettings([['oldSection.token', 'newSection.token']]);
			// Act
			const result = step(config, mockLogger);
			// Assert
			expect(result).toEqual({ configChanged: true, clearLogin: false, clearStorage: false });
			expect(viewOf(config)).toEqual({ oldSection: { token: 'abc' }, newSection: { token: 'abc' } });
		});

		it('should create missing parent objects for the new path', () => {
			// Arrange
			const config = buildMoveConfig({ legacy: 7 });
			const step = moveSettings([['legacy', 'deep.nested.parent.value']]);
			// Act
			step(config, mockLogger);
			// Assert
			expect(viewOf(config)['deep']).toEqual({ nested: { parent: { value: 7 } } });
		});

		it('should copy an object value so that mutating the new copy does not change the old value', () => {
			// Arrange
			const config = buildMoveConfig({ oldObj: { count: 1 } });
			const step = moveSettings([['oldObj', 'newObj']]);
			// Act
			step(config, mockLogger);
			const root = viewOf(config);
			asType<{ count: number }>(root['newObj']).count = 99;
			// Assert
			expect(asType<{ count: number }>(root['oldObj']).count).toBe(1);
		});
	});

	describe('no overwrite', () => {
		it.each<[string, unknown]>([
			['a string', 'existing'],
			['null', null],
			['false', false],
			['zero', 0],
		])('should not overwrite the new value when it is %s', (_label, existing) => {
			// Arrange
			const config = buildMoveConfig({ oldKey: 'moved', newKey: existing });
			const step = moveSettings([['oldKey', 'newKey']]);
			// Act
			const result = step(config, mockLogger);
			// Assert
			expect(result.configChanged).toBe(false);
			expect(viewOf(config)['newKey']).toBe(existing);
			expect(viewOf(config)['oldKey']).toBe('moved');
		});
	});

	describe('no-op', () => {
		it('should report configChanged false and leave the config untouched when the old path is missing', () => {
			// Arrange
			const config = buildMoveConfig({ other: 1 });
			const before = structuredClone(viewOf(config));
			const step = moveSettings([['missing.key', 'newKey']]);
			// Act
			const result = step(config, mockLogger);
			// Assert
			expect(result).toEqual({ configChanged: false, clearLogin: false, clearStorage: false });
			expect(viewOf(config)).toEqual(before);
		});
	});

	describe('idempotency', () => {
		it('should report no change and keep the same state when run a second time', () => {
			// Arrange
			const config = buildMoveConfig({ oldSection: { token: 'abc' } });
			const step = moveSettings([['oldSection.token', 'newSection.token']]);
			step(config, mockLogger);
			const afterFirst = structuredClone(viewOf(config));
			// Act
			const result = step(config, mockLogger);
			// Assert
			expect(result.configChanged).toBe(false);
			expect(viewOf(config)).toEqual(afterFirst);
		});

		it('should report no change on the second run of a secret move', () => {
			// Arrange
			const config = buildMoveConfig({ oldPassword: 'pw' });
			const step = moveSettings([['oldPassword', 'newPassword', 'secret']]);
			step(config, mockLogger);
			const afterFirst = structuredClone(viewOf(config));
			// Act
			const result = step(config, mockLogger);
			// Assert
			expect(result.configChanged).toBe(false);
			expect(viewOf(config)).toEqual(afterFirst);
		});
	});

	describe('secret', () => {
		it('should copy the value and delete the old value when the move is a secret', () => {
			// Arrange
			const config = buildMoveConfig({ oldPassword: 'pw', section: { keep: true } });
			const step = moveSettings([['oldPassword', 'section.password', 'secret']]);
			// Act
			const result = step(config, mockLogger);
			// Assert
			expect(result.configChanged).toBe(true);
			expect(Object.hasOwn(viewOf(config), 'oldPassword')).toBe(false);
			expect(viewOf(config)).toEqual({ section: { keep: true, password: 'pw' } });
		});

		it('should delete the old value but keep the existing new value when the new path already exists', () => {
			// Arrange
			const config = buildMoveConfig({ oldPassword: 'old', newPassword: 'current' });
			const step = moveSettings([['oldPassword', 'newPassword', 'secret']]);
			// Act
			const result = step(config, mockLogger);
			// Assert
			expect(result.configChanged).toBe(true);
			expect(Object.hasOwn(viewOf(config), 'oldPassword')).toBe(false);
			expect(viewOf(config)['newPassword']).toBe('current');
		});
	});

	describe('invalid parents', () => {
		it.each<[string, unknown]>([
			['a string', 'text'],
			['an array', [1, 2]],
			['a number', 3],
		])('should leave the config untouched and not throw when the new parent is %s', (_label, parent) => {
			// Arrange
			const config = buildMoveConfig({ source: 5, parent });
			const step = moveSettings([['source', 'parent.child', 'secret']]);
			// Act
			const act = () => step(config, mockLogger);
			// Assert
			expect(act).not.toThrow();
			expect(act().configChanged).toBe(false);
			expect(viewOf(config)['parent']).toEqual(parent);
			expect(viewOf(config)['source']).toBe(5);
		});
	});

	describe('multiple moves', () => {
		it('should apply every move in a single step', () => {
			// Arrange
			const config = buildMoveConfig({ a: 1, b: { c: 'two' }, d: 'secret-value' });
			const step = moveSettings([
				['a', 'x.a'],
				['b.c', 'y.c'],
				['d', 'z.d', 'secret'],
			]);
			// Act
			const result = step(config, mockLogger);
			// Assert
			expect(result.configChanged).toBe(true);
			expect(viewOf(config)).toEqual({
				a: 1,
				b: { c: 'two' },
				x: { a: 1 },
				y: { c: 'two' },
				z: { d: 'secret-value' },
			});
		});
	});

	describe('empty lists', () => {
		it('should replace an empty new list with a non-empty old list', () => {
			// Arrange
			const config = buildMoveConfig({ old: { list: ['a', 'b'] }, fresh: { list: [] } });
			const step = moveSettings([['old.list', 'fresh.list']]);
			// Act
			const result = step(config, mockLogger);
			// Assert
			expect(result.configChanged).toBe(true);
			expect(viewOf(config)['fresh']).toEqual({ list: ['a', 'b'] });
		});

		it('should not replace a non-empty new list when the old list is empty', () => {
			// Arrange
			const config = buildMoveConfig({ old: { list: [] }, fresh: { list: ['x'] } });
			const step = moveSettings([['old.list', 'fresh.list']]);
			// Act
			const result = step(config, mockLogger);
			// Assert
			expect(result.configChanged).toBe(false);
			expect(viewOf(config)['fresh']).toEqual({ list: ['x'] });
		});

		it('should keep a non-empty new list when the old list is non-empty', () => {
			// Arrange
			const config = buildMoveConfig({ old: { list: ['a'] }, fresh: { list: ['x'] } });
			const step = moveSettings([['old.list', 'fresh.list']]);
			// Act
			const result = step(config, mockLogger);
			// Assert
			expect(result.configChanged).toBe(false);
			expect(viewOf(config)['fresh']).toEqual({ list: ['x'] });
		});
	});

	describe('list', () => {
		const step = moveSettings([['old.list', 'fresh.list', 'list']]);

		it.each<[string, Record<string, unknown>, string[]]>([
			['the new path is absent', {}, ['a']],
			['the new list is empty', { list: [] }, ['a']],
			['the new list has its own values', { list: ['x'] }, ['x']],
		])('should delete the old list when %s', (_label, fresh, expected) => {
			// Arrange
			const config = buildMoveConfig({ old: { list: ['a'] }, fresh });
			// Act
			const result = step(config, mockLogger);
			// Assert
			expect(result.configChanged).toBe(true);
			expect(viewOf(config)).toEqual({ old: {}, fresh: { list: expected } });
		});

		it('should delete an empty old list when the new list is empty', () => {
			// Arrange
			const config = buildMoveConfig({ old: { list: [] }, fresh: { list: [] } });
			// Act
			const result = step(config, mockLogger);
			// Assert
			expect(result.configChanged).toBe(true);
			expect(viewOf(config)).toEqual({ old: {}, fresh: { list: [] } });
		});

		it('should keep the old list when the new value is not a list', () => {
			// Arrange
			const config = buildMoveConfig({ old: { list: ['a'] }, fresh: { list: null } });
			// Act
			const result = step(config, mockLogger);
			// Assert
			expect(result.configChanged).toBe(false);
			expect(viewOf(config)).toEqual({ old: { list: ['a'] }, fresh: { list: null } });
		});

		it('should keep the old list when the new parent is not an object', () => {
			// Arrange
			const config = buildMoveConfig({ old: { list: ['a'] }, fresh: 'text' });
			// Act
			const result = step(config, mockLogger);
			// Assert
			expect(result.configChanged).toBe(false);
			expect(viewOf(config)).toEqual({ old: { list: ['a'] }, fresh: 'text' });
		});
	});

	describe('as step 2 in runConfigMigrations', () => {
		it('should run only the move step when configVersion is 1 and stamp configVersion 2', () => {
			// Arrange
			const noop = vi.fn<ConfigMigrationStep>(() => ({ configChanged: false, clearLogin: false, clearStorage: false }));
			const moveStep = moveSettings([['oldSection.token', 'newSection.token', 'secret']]);
			const config = buildMoveConfig({ configVersion: 1, oldSection: { token: 'abc' } });
			// Act
			const result = runConfigMigrations(config, mockLogger, [noop, moveStep]);
			// Assert
			expect(noop).not.toHaveBeenCalled();
			expect(result).toEqual({ configChanged: true, clearLogin: false, clearStorage: false });
			expect(viewOf(config)).toEqual({ configVersion: 2, oldSection: {}, newSection: { token: 'abc' } });
		});
	});
});
