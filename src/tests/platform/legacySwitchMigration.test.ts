import type { AnsiLogger } from 'matterbridge/logger';
import { beforeEach, describe, expect, it } from 'vitest';

import type { RoborockPluginPlatformConfig } from '../../model/RoborockPluginPlatformConfig.js';
import { migrateLegacySwitches } from '../../platform/legacySwitchMigration.js';
import { asType, createMockLogger } from '../helpers/testUtils.js';

interface MigrationCase {
	label: string;
	auth?: Record<string, unknown>;
	advanced?: Record<string, unknown>;
	settings?: Record<string, unknown>;
	expected: { clearLogin: boolean; clearStorage: boolean; configChanged: boolean };
}

function buildConfig(
	auth?: Record<string, unknown>,
	advanced?: Record<string, unknown>,
	settings?: Record<string, unknown>,
): RoborockPluginPlatformConfig {
	return asType<RoborockPluginPlatformConfig>({
		name: 'matterbridge-roborock-vacuum-plugin',
		authentication: auth,
		advancedFeature: advanced === undefined && settings === undefined ? undefined : { ...advanced, settings },
	});
}

describe('migrateLegacySwitches', () => {
	let mockLogger: ReturnType<typeof createMockLogger>;

	beforeEach(() => {
		mockLogger = createMockLogger();
	});

	describe('flag mapping', () => {
		it.each<MigrationCase>([
			{
				label: 'forceAuthentication true',
				auth: { forceAuthentication: true },
				expected: { clearLogin: true, clearStorage: false, configChanged: true },
			},
			{
				label: 'forceAuthentication false',
				auth: { forceAuthentication: false },
				expected: { clearLogin: false, clearStorage: false, configChanged: true },
			},
			{
				label: 'clearStorageOnStartup true with advanced features on',
				advanced: { enableAdvancedFeature: true },
				settings: { clearStorageOnStartup: true },
				expected: { clearLogin: false, clearStorage: true, configChanged: true },
			},
			{
				label: 'clearStorageOnStartup true with advanced features off',
				advanced: { enableAdvancedFeature: false },
				settings: { clearStorageOnStartup: true },
				expected: { clearLogin: false, clearStorage: false, configChanged: true },
			},
			{
				label: 'clearStorageOnStartup false',
				advanced: { enableAdvancedFeature: true },
				settings: { clearStorageOnStartup: false },
				expected: { clearLogin: false, clearStorage: false, configChanged: true },
			},
			{
				label: 'both keys true with advanced features on',
				auth: { forceAuthentication: true },
				advanced: { enableAdvancedFeature: true },
				settings: { clearStorageOnStartup: true },
				expected: { clearLogin: true, clearStorage: true, configChanged: true },
			},
		])('should map $label to clearLogin/clearStorage flags', ({ auth, advanced, settings, expected }) => {
			// Arrange
			const config = buildConfig(auth, advanced, settings);
			// Act
			const result = migrateLegacySwitches(config, asType<AnsiLogger>(mockLogger));
			// Assert
			expect(result).toEqual(expected);
			expect(Object.hasOwn(config.authentication ?? {}, 'forceAuthentication')).toBe(false);
			expect(Object.hasOwn(config.advancedFeature?.settings ?? {}, 'clearStorageOnStartup')).toBe(false);
		});
	});

	describe('warnings and info logs', () => {
		it('should log warn when forceAuthentication is true', () => {
			// Arrange
			const config = buildConfig({ forceAuthentication: true });
			// Act
			migrateLegacySwitches(config, asType<AnsiLogger>(mockLogger));
			// Assert
			expect(mockLogger.warn).toHaveBeenCalledWith(expect.stringContaining('Force Authentication'));
		});

		it('should not log warn when forceAuthentication is false', () => {
			// Arrange
			const config = buildConfig({ forceAuthentication: false });
			// Act
			migrateLegacySwitches(config, asType<AnsiLogger>(mockLogger));
			// Assert
			expect(mockLogger.warn).not.toHaveBeenCalled();
		});

		it('should log warn when clearStorageOnStartup is true with advanced features on', () => {
			// Arrange
			const config = buildConfig(undefined, { enableAdvancedFeature: true }, { clearStorageOnStartup: true });
			// Act
			migrateLegacySwitches(config, asType<AnsiLogger>(mockLogger));
			// Assert
			expect(mockLogger.warn).toHaveBeenCalledWith(expect.stringContaining('Clear Storage On Startup'));
			expect(mockLogger.info).not.toHaveBeenCalled();
		});

		it('should log info and not warn when clearStorageOnStartup is true with advanced features off', () => {
			// Arrange
			const config = buildConfig(undefined, { enableAdvancedFeature: false }, { clearStorageOnStartup: true });
			// Act
			migrateLegacySwitches(config, asType<AnsiLogger>(mockLogger));
			// Assert
			expect(mockLogger.info).toHaveBeenCalledWith(expect.stringContaining('advanced features are off'));
			expect(mockLogger.warn).not.toHaveBeenCalled();
		});
	});

	describe('edge cases', () => {
		it('should return all false and not throw when config is undefined', () => {
			// Arrange
			// Act
			const result = migrateLegacySwitches(undefined, asType<AnsiLogger>(mockLogger));
			// Assert
			expect(result).toEqual({ configChanged: false, clearLogin: false, clearStorage: false });
		});

		it('should return all false and leave config unchanged when neither legacy key is present', () => {
			// Arrange
			const config = buildConfig({ username: 'a@b.c', region: 'US' }, { enableAdvancedFeature: true }, { debug: true });
			const snapshot = structuredClone(config);
			// Act
			const result = migrateLegacySwitches(config, asType<AnsiLogger>(mockLogger));
			// Assert
			expect(result).toEqual({ configChanged: false, clearLogin: false, clearStorage: false });
			expect(config).toEqual(snapshot);
		});

		it('should not throw when authentication, advancedFeature and settings objects are missing', () => {
			// Arrange
			const config = asType<RoborockPluginPlatformConfig>({ name: 'matterbridge-roborock-vacuum-plugin' });
			// Act
			const result = migrateLegacySwitches(config, asType<AnsiLogger>(mockLogger));
			// Assert
			expect(result).toEqual({ configChanged: false, clearLogin: false, clearStorage: false });
		});

		it('should not throw when advancedFeature exists but settings is missing', () => {
			// Arrange
			const config = asType<RoborockPluginPlatformConfig>({
				name: 'matterbridge-roborock-vacuum-plugin',
				advancedFeature: { enableAdvancedFeature: true },
			});
			// Act
			const result = migrateLegacySwitches(config, asType<AnsiLogger>(mockLogger));
			// Assert
			expect(result).toEqual({ configChanged: false, clearLogin: false, clearStorage: false });
		});

		it('should keep other config values untouched when migrating legacy keys', () => {
			// Arrange
			const config = buildConfig(
				{ username: 'a@b.c', region: 'US', forceAuthentication: true },
				{ enableAdvancedFeature: true },
				{ clearStorageOnStartup: false, debug: true, showRoutinesAsRoom: true },
			);
			// Act
			migrateLegacySwitches(config, asType<AnsiLogger>(mockLogger));
			// Assert
			expect(config.authentication).toEqual({ username: 'a@b.c', region: 'US' });
			expect(config.advancedFeature?.enableAdvancedFeature).toBe(true);
			expect(config.advancedFeature?.settings).toEqual({ debug: true, showRoutinesAsRoom: true });
		});
	});
});
