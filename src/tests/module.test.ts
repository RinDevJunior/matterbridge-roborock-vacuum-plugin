import type { PlatformMatterbridge } from 'matterbridge';
import { LogLevel } from 'matterbridge/logger';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createDefaultSettingsSections, RoborockPluginPlatformConfig } from '../model/RoborockPluginPlatformConfig.js';
import { RoborockMatterbridgePlatform } from '../module.js';
import { asType, createMockLogger, createMockMatterbridge } from './helpers/testUtils.js';

vi.mock('../services/roborockService.js');
vi.mock('../types/roborockVacuumCleaner.js');
vi.mock('node-persist');

function createMockConfig(overrides: Partial<RoborockPluginPlatformConfig> = {}): RoborockPluginPlatformConfig {
	return asType<RoborockPluginPlatformConfig>({
		name: 'Test Platform',
		type: 'DynamicPlatform',
		authentication: {
			username: 'test@example.com',
			region: 'US',
			authenticationMethod: 'VerificationCode',
		},
		...createDefaultSettingsSections(),
		troubleshooting: { debug: false, sanitizeSensitiveLogs: false, unregisterOnShutdown: false },
		...overrides,
	});
}

describe('RoborockMatterbridgePlatform', () => {
	let mockMatterbridge: PlatformMatterbridge;
	let mockLogger: ReturnType<typeof createMockLogger>;
	let mockConfig: RoborockPluginPlatformConfig;

	beforeEach(() => {
		mockLogger = createMockLogger();
		mockMatterbridge = createMockMatterbridge();
		mockConfig = createMockConfig();
	});

	describe('constructor', () => {
		it('should set debug log level when debug is enabled', () => {
			const debugConfig = createMockConfig({
				troubleshooting: { ...mockConfig.troubleshooting, debug: true },
			});
			const validMatterbridge = createMockMatterbridge({});

			const platform = new RoborockMatterbridgePlatform(validMatterbridge, mockLogger, debugConfig);
			platform.verifyMatterbridgeVersion = vi.fn().mockReturnValue(true);

			expect(platform.log.logLevel).toBe(LogLevel.DEBUG);
		});

		it('should set info log level when debug is disabled', () => {
			const platform = new RoborockMatterbridgePlatform(mockMatterbridge, mockLogger, mockConfig);
			platform.verifyMatterbridgeVersion = vi.fn().mockReturnValue(true);

			expect(platform.log.logLevel).toBe(LogLevel.INFO);
		});

		it('should not throw and set info log level when the troubleshooting section is missing', () => {
			// Arrange
			const config = asType<RoborockPluginPlatformConfig>({
				name: 'Test Platform',
				authentication: {
					username: 'test@example.com',
					region: 'US',
					authenticationMethod: 'Password',
					password: 'pw',
				},
			});
			// Act
			const act = (): RoborockMatterbridgePlatform =>
				new RoborockMatterbridgePlatform(mockMatterbridge, mockLogger, config);
			// Assert
			expect(act).not.toThrow();
			expect(mockLogger.logLevel).toBe(LogLevel.INFO);
		});
	});

	describe('lifecycle methods', () => {
		it('should change logger level when onChangeLoggerLevel is called', async () => {
			const validMatterbridge = createMockMatterbridge({});
			const platform = new RoborockMatterbridgePlatform(validMatterbridge, mockLogger, mockConfig);
			platform.verifyMatterbridgeVersion = vi.fn().mockReturnValue(true);

			await platform.onChangeLoggerLevel(LogLevel.ERROR);

			expect(platform.log.logLevel).toBe(LogLevel.ERROR);
		});
	});
});
