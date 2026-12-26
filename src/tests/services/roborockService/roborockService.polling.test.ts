import type { AnsiLogger } from 'matterbridge/logger';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
	createDefaultSettingsSections,
	type RoborockPluginPlatformConfig,
} from '../../../model/RoborockPluginPlatformConfig.js';
import { PlatformConfigManager as PlatformConfigManagerStatic } from '../../../platform/platformConfigManager.js';
import { Device } from '../../../roborockCommunication/models/index.js';
import { RoborockService } from '../../../services/roborockService.js';
import { localStorageMock } from '../../testData/localStorageMock.js';
import { createMockLocalStorage, createMockLogger } from '../../testUtils.js';

describe('RoborockService - Polling', () => {
	let roborockService: RoborockService;
	let mockLogger: AnsiLogger;

	beforeEach(async () => {
		mockLogger = createMockLogger();

		// Use localStorage mock for tests
		const persist = createMockLocalStorage();

		// Create a minimal valid platform config manager for tests
		const PlatformConfigManager = PlatformConfigManagerStatic;
		const config = {
			authentication: {
				username: 'test',
				region: 'US',
				forceAuthentication: false,
				authenticationMethod: 'Password',
				password: '',
			},
			...createDefaultSettingsSections(),
			devices: { ...createDefaultSettingsSections().devices, whiteList: [], enableServerMode: false },
			homeApp: { ...createDefaultSettingsSections().homeApp, enableMultipleMap: false },
			advanced: { ...createDefaultSettingsSections().advanced, refreshInterval: 10 },
			troubleshooting: {
				...createDefaultSettingsSections().troubleshooting,
				debug: false,
				sanitizeSensitiveLogs: false,
				unregisterOnShutdown: false,
			},
		} as Partial<RoborockPluginPlatformConfig> as RoborockPluginPlatformConfig;
		const configManager = PlatformConfigManager.create(config, mockLogger as AnsiLogger);

		roborockService = new RoborockService(
			{
				refreshInterval: 10,
				baseUrl: 'https://api.roborock.com',
				persist: persist,
				configManager: configManager,
				toastMessage: vi.fn(),
			},
			mockLogger,
			configManager,
		);
	});

	it('activateDeviceNotify delegates to device service', () => {
		const device: Device = { duid: 'test-duid' } as Device;

		// Test that method exists and doesn't throw with basic call
		expect(() => {
			roborockService.activateDeviceNotify(device);
		}).not.toThrow();
	});
});
