import type { AnsiLogger } from 'matterbridge/logger';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { RoborockPluginPlatformConfig } from '../../model/RoborockPluginPlatformConfig.js';
import {
	CLEAR_STORAGE_ACTION,
	MaintenanceActionHandler,
	RE_LOGIN_ACTION,
} from '../../platform/maintenanceActionHandler.js';
import type { PlatformConfigManager } from '../../platform/platformConfigManager.js';
import { UserDataRepository } from '../../services/authentication/UserDataRepository.js';
import type { WssSendSnackbarMessage } from '../../types/WssSendSnackbarMessage.js';
import { asPartial, asType, createMockLocalStorage, createMockLogger } from '../helpers/testUtils.js';

const userDataRepository = vi.hoisted(() => ({ clearUserData: vi.fn() }));

vi.mock('../../services/authentication/UserDataRepository.js', () => ({
	UserDataRepository: vi.fn(function () {
		return userDataRepository;
	}),
}));

function createMockConfigManager(rawConfig: RoborockPluginPlatformConfig): PlatformConfigManager {
	return asPartial<PlatformConfigManager>({ rawConfig });
}

function createMockRawConfig(verificationCode?: string): RoborockPluginPlatformConfig {
	return asType<RoborockPluginPlatformConfig>({
		name: 'matterbridge-roborock-vacuum-plugin',
		authentication: { username: 'user@example.com', region: 'US', verificationCode },
	});
}

describe('MaintenanceActionHandler', () => {
	let mockLogger: ReturnType<typeof createMockLogger>;
	let mockToast: ReturnType<typeof vi.fn<WssSendSnackbarMessage>>;
	let mockRestart: ReturnType<typeof vi.fn<() => void>>;
	let mockUnregister: ReturnType<typeof vi.fn<() => Promise<void>>>;
	let mockSaveConfig: ReturnType<typeof vi.fn<(config: RoborockPluginPlatformConfig) => void>>;
	let mockPersist: ReturnType<typeof createMockLocalStorage>;
	let rawConfig: RoborockPluginPlatformConfig;
	let instance: MaintenanceActionHandler;

	beforeEach(() => {
		vi.clearAllMocks();
		mockLogger = createMockLogger();
		mockToast = vi.fn<WssSendSnackbarMessage>();
		mockRestart = vi.fn<() => void>();
		mockUnregister = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
		mockSaveConfig = vi.fn<(config: RoborockPluginPlatformConfig) => void>();
		mockPersist = createMockLocalStorage();
		rawConfig = createMockRawConfig();
		instance = new MaintenanceActionHandler(
			createMockConfigManager(rawConfig),
			() => mockPersist,
			mockToast,
			mockRestart,
			mockUnregister,
			mockSaveConfig,
			asType<AnsiLogger>(mockLogger),
		);
	});

	describe('handle', () => {
		it('should return true when action is reLogin', async () => {
			// Arrange
			userDataRepository.clearUserData.mockResolvedValue(undefined);
			// Act
			const handled = await instance.handle(RE_LOGIN_ACTION);
			// Assert
			expect(handled).toBe(true);
		});

		it('should return true when action is clearStorage', async () => {
			// Arrange
			// Act
			const handled = await instance.handle(CLEAR_STORAGE_ACTION, 'CLEAR');
			// Assert
			expect(handled).toBe(true);
		});

		it('should return false without toast or persist call when action is unknown', async () => {
			// Arrange
			const clearSpy = vi.spyOn(mockPersist, 'clear');
			// Act
			const handled = await instance.handle('someOtherAction');
			// Assert
			expect(handled).toBe(false);
			expect(mockToast).not.toHaveBeenCalled();
			expect(clearSpy).not.toHaveBeenCalled();
			expect(mockUnregister).not.toHaveBeenCalled();
		});
	});

	describe('reLogin', () => {
		it('should delete saved user data, show success toast and request restart when clearUserData succeeds', async () => {
			// Arrange
			userDataRepository.clearUserData.mockResolvedValue(undefined);
			const clearSpy = vi.spyOn(mockPersist, 'clear');
			// Act
			await instance.handle(RE_LOGIN_ACTION);
			// Assert
			expect(userDataRepository.clearUserData).toHaveBeenCalledTimes(1);
			expect(mockToast).toHaveBeenCalledTimes(1);
			expect(mockToast).toHaveBeenCalledWith(expect.any(String), 10, 'success');
			expect(mockRestart).toHaveBeenCalledTimes(1);
			expect(clearSpy).not.toHaveBeenCalled();
		});

		it('should show error toast, log error and skip restart when clearUserData rejects', async () => {
			// Arrange
			userDataRepository.clearUserData.mockRejectedValue(new Error('disk full'));
			// Act
			const handled = await instance.handle(RE_LOGIN_ACTION);
			// Assert
			expect(handled).toBe(true);
			expect(mockToast).toHaveBeenCalledWith('Failed to delete the saved login: disk full', 10, 'error');
			expect(mockLogger.error).toHaveBeenCalled();
			expect(mockRestart).not.toHaveBeenCalled();
		});
	});

	describe('clearStorage', () => {
		it.each(['CLEAR', 'clear', '  Clear  '])('should clear storage when the typed word is "%s"', async (value) => {
			// Arrange
			const clearSpy = vi.spyOn(mockPersist, 'clear');
			// Act
			await instance.handle(CLEAR_STORAGE_ACTION, value);
			// Assert
			expect(clearSpy).toHaveBeenCalledTimes(1);
			expect(mockUnregister).toHaveBeenCalledTimes(1);
		});

		it.each([undefined, '', '   ', 'yes', 'CLEAR STORAGE'])(
			'should delete nothing and show a warning when the typed word is %j',
			async (value) => {
				// Arrange
				const clearSpy = vi.spyOn(mockPersist, 'clear');
				// Act
				const handled = await instance.handle(CLEAR_STORAGE_ACTION, value);
				// Assert
				expect(handled).toBe(true);
				expect(clearSpy).not.toHaveBeenCalled();
				expect(mockUnregister).not.toHaveBeenCalled();
				expect(mockSaveConfig).not.toHaveBeenCalled();
				expect(mockRestart).not.toHaveBeenCalled();
				expect(mockToast).toHaveBeenCalledWith('Nothing was deleted. Type CLEAR to clear storage.', 10, 'warning');
			},
		);

		it('should clear storage without a typed word when clearStorageWithoutConfirmation is called', async () => {
			// Arrange
			const clearSpy = vi.spyOn(mockPersist, 'clear');
			// Act
			await instance.clearStorageWithoutConfirmation();
			// Assert
			expect(clearSpy).toHaveBeenCalledTimes(1);
			expect(mockUnregister).toHaveBeenCalledTimes(1);
			expect(mockRestart).toHaveBeenCalledTimes(1);
		});

		it('should clear persistence, unregister devices, then show toast and request restart in order', async () => {
			// Arrange
			const clearSpy = vi.spyOn(mockPersist, 'clear');
			// Act
			await instance.handle(CLEAR_STORAGE_ACTION, 'CLEAR');
			// Assert
			expect(clearSpy).toHaveBeenCalledTimes(1);
			expect(mockUnregister).toHaveBeenCalledTimes(1);
			expect(mockToast).toHaveBeenCalledWith(expect.any(String), 10, 'success');
			expect(mockRestart).toHaveBeenCalledTimes(1);
			const clearOrder = clearSpy.mock.invocationCallOrder[0] ?? 0;
			const unregisterOrder = mockUnregister.mock.invocationCallOrder[0] ?? 0;
			const toastOrder = mockToast.mock.invocationCallOrder[0] ?? 0;
			const restartOrder = mockRestart.mock.invocationCallOrder[0] ?? 0;
			expect(clearOrder).toBeLessThan(unregisterOrder);
			expect(unregisterOrder).toBeLessThan(toastOrder);
			expect(toastOrder).toBeLessThan(restartOrder);
		});

		it('should blank verificationCode and save config once when verificationCode is non-empty', async () => {
			// Arrange
			rawConfig = createMockRawConfig('123456');
			instance = new MaintenanceActionHandler(
				createMockConfigManager(rawConfig),
				() => mockPersist,
				mockToast,
				mockRestart,
				mockUnregister,
				mockSaveConfig,
				asType<AnsiLogger>(mockLogger),
			);
			// Act
			await instance.handle(CLEAR_STORAGE_ACTION, 'CLEAR');
			// Assert
			expect(rawConfig.authentication?.verificationCode).toBe('');
			expect(mockSaveConfig).toHaveBeenCalledTimes(1);
			expect(mockSaveConfig).toHaveBeenCalledWith(rawConfig);
		});

		it.each([
			{ label: 'empty string', code: '' },
			{ label: 'undefined', code: undefined },
		])('should not save config when verificationCode is $label', async ({ code }) => {
			// Arrange
			rawConfig = createMockRawConfig(code);
			instance = new MaintenanceActionHandler(
				createMockConfigManager(rawConfig),
				() => mockPersist,
				mockToast,
				mockRestart,
				mockUnregister,
				mockSaveConfig,
				asType<AnsiLogger>(mockLogger),
			);
			// Act
			await instance.handle(CLEAR_STORAGE_ACTION, 'CLEAR');
			// Assert
			expect(mockSaveConfig).not.toHaveBeenCalled();
			expect(mockRestart).toHaveBeenCalledTimes(1);
		});

		it('should show error toast, log error, skip unregister and skip restart when persist.clear rejects', async () => {
			// Arrange
			vi.spyOn(mockPersist, 'clear').mockRejectedValueOnce(new Error('locked'));
			// Act
			await instance.handle(CLEAR_STORAGE_ACTION, 'CLEAR');
			// Assert
			expect(mockLogger.error).toHaveBeenCalledWith(expect.stringContaining('Error clearing persistence storage'));
			expect(mockToast).toHaveBeenCalledWith('Failed to clear storage: locked', 10, 'error');
			expect(mockUnregister).not.toHaveBeenCalled();
			expect(mockRestart).not.toHaveBeenCalled();
		});

		it('should show error toast and skip restart when unregisterAllDevices rejects', async () => {
			// Arrange
			mockUnregister.mockRejectedValueOnce(new Error('registry busy'));
			// Act
			await instance.handle(CLEAR_STORAGE_ACTION, 'CLEAR');
			// Assert
			expect(mockToast).toHaveBeenCalledWith('Failed to clear storage: registry busy', 10, 'error');
			expect(mockRestart).not.toHaveBeenCalled();
		});

		it('should never log or toast secret values from the config', async () => {
			// Arrange
			rawConfig = asType<RoborockPluginPlatformConfig>({
				name: 'matterbridge-roborock-vacuum-plugin',
				authentication: { username: 'user@example.com', verificationCode: '123456', password: 'secret-pw' },
			});
			instance = new MaintenanceActionHandler(
				createMockConfigManager(rawConfig),
				() => mockPersist,
				mockToast,
				mockRestart,
				mockUnregister,
				mockSaveConfig,
				asType<AnsiLogger>(mockLogger),
			);
			// Act
			await instance.handle(CLEAR_STORAGE_ACTION, 'CLEAR');
			await instance.handle(RE_LOGIN_ACTION);
			// Assert
			const logArgs = [
				...vi.mocked(mockLogger.debug).mock.calls,
				...vi.mocked(mockLogger.info).mock.calls,
				...vi.mocked(mockLogger.warn).mock.calls,
				...vi.mocked(mockLogger.error).mock.calls,
			].map((call) => JSON.stringify(call));
			const toastArgs = vi.mocked(mockToast).mock.calls.map((call) => JSON.stringify(call));
			for (const text of [...logArgs, ...toastArgs]) {
				expect(text).not.toContain('123456');
				expect(text).not.toContain('secret-pw');
			}
		});
	});

	describe('unexpected errors', () => {
		it.each([new Error('no restart'), 'no restart'])(
			'should log and toast the reason when requesting the restart throws %s',
			async (thrown) => {
				// Arrange
				mockRestart.mockImplementation(() => {
					// oxlint-disable-next-line typescript/only-throw-error
					throw thrown;
				});
				// Act
				await expect(instance.handle(CLEAR_STORAGE_ACTION, 'CLEAR')).resolves.toBe(true);
				// Assert
				expect(mockLogger.error).toHaveBeenCalledWith('Maintenance action "clearStorage" failed: no restart');
				expect(mockToast).toHaveBeenCalledWith('Unexpected error: no restart', 10, 'error');
			},
		);
	});
});
