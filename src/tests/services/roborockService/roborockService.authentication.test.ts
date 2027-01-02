import type { AnsiLogger } from 'matterbridge/logger';
import { beforeEach, describe, expect, it, type Mock, vi } from 'vitest';

import {
	createDefaultSettingsSections,
	type RoborockPluginPlatformConfig,
} from '../../../model/RoborockPluginPlatformConfig.js';
import { PlatformConfigManager as PlatformConfigManagerStatic } from '../../../platform/platformConfigManager.js';
import { RoborockService } from '../../../services/roborockService.js';
import type { WssSendSnackbarMessage } from '../../../types/WssSendSnackbarMessage.js';
import { localStorageMock } from '../../testData/localStorageMock.js';
import { createMockLocalStorage, makeLogger } from '../../testUtils.js';

describe('RoborockService - Authentication', () => {
	let roborockService: RoborockService;
	let mockLogger: AnsiLogger;
	let mockContainer: any;
	let mockAuthCoordinator: any;
	let mockToast: Mock<WssSendSnackbarMessage>;

	beforeEach(async () => {
		mockLogger = makeLogger();
		mockToast = vi.fn<WssSendSnackbarMessage>();

		mockAuthCoordinator = {
			authenticate: vi.fn(),
		};

		mockContainer = {
			getAuthenticationCoordinator: vi.fn(() => mockAuthCoordinator),
			getDeviceManagementService: vi.fn(() => ({})),
			getAreaManagementService: vi.fn(() => ({})),
			getMessageRoutingService: vi.fn(() => ({})),
			getPollingService: vi.fn(() => ({})),
			getConnectionService: vi.fn(() => ({})),
			setUserData: vi.fn(),
		};

		const persist = createMockLocalStorage();

		const PlatformConfigManager = PlatformConfigManagerStatic;
		const config = {
			authentication: {
				username: 'test@example.com',
				region: 'US',
				forceAuthentication: false,
				authenticationMethod: 'Password',
				password: 'password123',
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
		const mockConfigManager = PlatformConfigManager.create(config, mockLogger as AnsiLogger);

		roborockService = new RoborockService(
			{
				refreshInterval: 10,
				baseUrl: 'https://api.roborock.com',
				persist: persist,
				configManager: mockConfigManager,
				container: mockContainer,
				toastMessage: mockToast,
			},
			mockLogger,
			mockConfigManager,
		);
	});

	it('should return success when authentication succeeds', async () => {
		const mockUserData = { username: 'test@example.com', nickname: 'Test' };
		mockAuthCoordinator.authenticate.mockResolvedValue(mockUserData);

		const result = await roborockService.authenticate();

		expect(result.userData).toEqual(mockUserData);
		expect(result.shouldContinue).toBe(true);
		expect(result.isSuccess).toBe(true);
		expect(mockLogger.info).toHaveBeenCalledWith(expect.stringContaining('Authentication successful'));
	});

	it('should show a success toast with a 5 second timeout when authentication succeeds', async () => {
		// Arrange
		mockAuthCoordinator.authenticate.mockResolvedValue({ username: 'test@example.com', nickname: 'Test' });
		// Act
		await roborockService.authenticate();
		// Assert
		expect(mockToast).toHaveBeenCalledWith(expect.stringContaining('Authentication successful'), 5, 'success');
	});

	it('should call logger.error and return failure when authentication throws', async () => {
		mockAuthCoordinator.authenticate.mockRejectedValue(new Error('auth failed'));

		const result = await roborockService.authenticate();

		expect(result.userData).toBeUndefined();
		expect(result.shouldContinue).toBe(false);
		expect(result.isSuccess).toBe(false);
		expect(mockLogger.error).toHaveBeenCalledWith(expect.stringContaining('Authentication failed: auth failed'));
	});

	it('should show an error toast with a 5 second timeout when authentication throws', async () => {
		// Arrange
		mockAuthCoordinator.authenticate.mockRejectedValue(new Error('auth failed'));
		// Act
		await roborockService.authenticate();
		// Assert
		expect(mockToast).toHaveBeenCalledWith(expect.stringContaining('Authentication failed: auth failed'), 5, 'error');
	});
});
