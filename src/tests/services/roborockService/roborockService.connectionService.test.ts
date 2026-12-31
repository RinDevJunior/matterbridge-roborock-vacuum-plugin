import type { AnsiLogger } from 'matterbridge/logger';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
	createDefaultSettingsSections,
	type RoborockPluginPlatformConfig,
} from '../../../model/RoborockPluginPlatformConfig.js';
import { PlatformConfigManager as PlatformConfigManagerStatic } from '../../../platform/platformConfigManager.js';
import { RoborockService } from '../../../services/roborockService.js';
import { makeDeviceFixture } from '../../helpers/fixtures.js';
import { makeLogger } from '../../testUtils.js';
import { createMockLocalStorage } from '../../testUtils.js';

describe('initializeMessageClientForLocal', () => {
	let service: RoborockService;
	let mockLogger: AnsiLogger;
	let mockDevice: any;

	beforeEach(async () => {
		mockLogger = makeLogger();
		mockDevice = makeDeviceFixture({ duid: 'd1', pv: 'pv', localKey: 'lk' });

		const persist = createMockLocalStorage();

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

		service = new RoborockService(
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

	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('returns false if messageClient is not initialized', async () => {
		// Without message client setup, should throw error
		await expect(service.initializeMessageClientForLocal(mockDevice)).rejects.toThrow(
			'Message client not initialized in ConnectionService',
		);
	});
});
