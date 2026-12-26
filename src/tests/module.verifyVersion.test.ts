import { LogLevel } from 'matterbridge/logger';
import { describe, expect, it, vi } from 'vitest';

import { createDefaultSettingsSections, RoborockPluginPlatformConfig } from '../model/RoborockPluginPlatformConfig.js';
import { RoborockMatterbridgePlatform } from '../module.js';
import { asType, createMockLogger, createMockMatterbridge } from './helpers/testUtils.js';

function createConfig(): RoborockPluginPlatformConfig {
	return asType<RoborockPluginPlatformConfig>({
		name: 'Test Platform',
		authentication: { username: 'test@example.com', region: 'US', authenticationMethod: 'Password', password: 'pw' },
		...createDefaultSettingsSections(),
	});
}

describe('RoborockMatterbridgePlatform - version checks', () => {
	it('should log an incompatible-version error and keep constructing when Matterbridge is older than the engine range', () => {
		// Arrange
		const logger = createMockLogger();
		const matterbridge = createMockMatterbridge({
			matterbridgeVersion: '3.4.0',
			matterbridgePluginDirectory: '/tmp',
			matterbridgeDirectory: '/tmp',
		});
		// Act
		const act = (): RoborockMatterbridgePlatform =>
			new RoborockMatterbridgePlatform(matterbridge, logger, createConfig());
		// Assert
		expect(act).not.toThrow();
		const errors = vi
			.mocked(logger.log)
			.mock.calls.filter((call) => call[0] === LogLevel.ERROR)
			.map((call) => call[1]);
		expect(errors).toContainEqual(expect.stringContaining('Matterbridge version 3.4.0 is incompatible'));
	});

	it('should not throw when the Matterbridge version is missing from the host', () => {
		// Arrange
		const logger = createMockLogger();
		const matterbridge = createMockMatterbridge({
			matterbridgeVersion: undefined,
			matterbridgePluginDirectory: '/tmp',
			matterbridgeDirectory: '/tmp',
		});
		// Act
		const act = (): RoborockMatterbridgePlatform =>
			new RoborockMatterbridgePlatform(matterbridge, logger, createConfig());
		// Assert
		expect(act).not.toThrow();
	});
});
