import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { MatterbridgeDynamicPlatform, type PlatformConfig, type PlatformMatterbridge } from 'matterbridge';
import type { AnsiLogger } from 'matterbridge/logger';
import NodePersist from 'node-persist';
import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from 'vitest';

import {
	createDefaultSettingsSections,
	type RoborockPluginPlatformConfig,
} from '../model/RoborockPluginPlatformConfig.js';
import { RoborockMatterbridgePlatform } from '../module.js';
import type { WssSendSnackbarMessage } from '../types/WssSendSnackbarMessage.js';
import { asType, createMockLocalStorage, createMockLogger } from './helpers/testUtils.js';
import { asPartial } from './testUtils.js';

/** node-persist LocalStorage with the interval stop methods that its typings do not declare. */
type StoppableStorage = NodePersist.LocalStorage & {
	stopWriteQueueInterval(): void;
	stopExpiredKeysInterval(): void;
};

function createMockMatterbridge(): PlatformMatterbridge {
	return asPartial<PlatformMatterbridge>({
		matterbridgeVersion: '3.5.5',
		matterbridgePluginDirectory: '/tmp',
		matterbridgeDirectory: '/tmp',
	});
}

function createMockConfig(): RoborockPluginPlatformConfig {
	return asPartial<RoborockPluginPlatformConfig>({
		name: 'TestPlatform',
		username: 'test@example.com',
		whiteList: [],
		blackList: [],
		...createDefaultSettingsSections(),
		troubleshooting: { ...createDefaultSettingsSections().troubleshooting, sanitizeSensitiveLogs: false, debug: false },
		authentication: asPartial<RoborockPluginPlatformConfig['authentication']>({
			username: 'test@example.com',
			region: 'US',
			forceAuthentication: false,
			authenticationMethod: 'Password',
		}),
	});
}

function createFormData(): PlatformConfig {
	return asPartial<PlatformConfig>({
		authentication: { username: 'a@b.c', region: 'US', password: 'secret-password' },
	});
}

describe('RoborockMatterbridgePlatform.onAction', () => {
	let mockLogger: AnsiLogger;
	let platform: RoborockMatterbridgePlatform;
	let snackbar: Mock<WssSendSnackbarMessage>;

	beforeEach(() => {
		vi.clearAllMocks();
		mockLogger = createMockLogger();
		platform = new RoborockMatterbridgePlatform(createMockMatterbridge(), mockLogger, createMockConfig());
		platform.persist = createMockLocalStorage({ init: vi.fn().mockResolvedValue(undefined) });
		snackbar = vi.fn<WssSendSnackbarMessage>();
		platform['snackbarMessage'] = snackbar;
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	describe('delegation', () => {
		it('should delegate auth actions to the AuthActionHandler with action, value and formData', async () => {
			// Arrange
			const handleSpy = vi.spyOn(platform['authActionHandler'], 'handle').mockResolvedValue(true);
			const debugSpy = vi.spyOn(platform.log, 'debug');
			const formData = createFormData();
			// Act
			await platform.onAction('verifyCode', '123456', 'root_authentication_verifyCode', formData);
			// Assert
			expect(handleSpy).toHaveBeenCalledWith('verifyCode', '123456', formData);
			expect(debugSpy).not.toHaveBeenCalledWith(expect.stringContaining('Ignoring'));
		});

		it.each(['reLogin', 'clearStorage'])(
			'should delegate %s to the MaintenanceActionHandler when the auth handler does not handle it',
			async (action) => {
				// Arrange
				vi.spyOn(platform['authActionHandler'], 'handle').mockResolvedValue(false);
				const maintenanceSpy = vi.spyOn(platform['maintenanceActionHandler'], 'handle').mockResolvedValue(true);
				const debugSpy = vi.spyOn(platform.log, 'debug');
				// Act
				await platform.onAction(action, 'CLEAR', 'root_authentication');
				// Assert
				expect(maintenanceSpy).toHaveBeenCalledWith(action, 'CLEAR');
				expect(debugSpy).not.toHaveBeenCalledWith(expect.stringContaining('Ignoring unknown action'));
			},
		);

		it('should not call the MaintenanceActionHandler when the auth handler handles the action', async () => {
			// Arrange
			vi.spyOn(platform['authActionHandler'], 'handle').mockResolvedValue(true);
			const maintenanceSpy = vi.spyOn(platform['maintenanceActionHandler'], 'handle');
			// Act
			await platform.onAction('verifyCode', '123456', undefined, createFormData());
			// Assert
			expect(maintenanceSpy).not.toHaveBeenCalled();
		});

		it('should delegate sendTestEmail to the EmailActionHandler with action and formData', async () => {
			// Arrange
			vi.spyOn(platform['authActionHandler'], 'handle').mockResolvedValue(false);
			vi.spyOn(platform['maintenanceActionHandler'], 'handle').mockResolvedValue(false);
			const emailSpy = vi.spyOn(platform['emailActionHandler'], 'handle').mockResolvedValue(true);
			const debugSpy = vi.spyOn(platform.log, 'debug');
			const formData = createFormData();
			// Act
			await platform.onAction('sendTestEmail', undefined, 'id', formData);
			// Assert
			expect(emailSpy).toHaveBeenCalledWith('sendTestEmail', formData);
			expect(debugSpy).not.toHaveBeenCalledWith(expect.stringContaining('Ignoring unknown action'));
		});

		it('should handle reLogin in the MaintenanceActionHandler and not call the EmailActionHandler', async () => {
			// Arrange
			vi.spyOn(platform['authActionHandler'], 'handle').mockResolvedValue(false);
			vi.spyOn(platform['maintenanceActionHandler'], 'handle').mockResolvedValue(true);
			const emailSpy = vi.spyOn(platform['emailActionHandler'], 'handle');
			// Act
			await platform.onAction('reLogin', undefined, 'root_authentication');
			// Assert
			expect(emailSpy).not.toHaveBeenCalled();
		});
	});

	describe('storage initialisation', () => {
		it('should call persist.init before the auth handler runs', async () => {
			// Arrange
			const init = vi.mocked(platform.persist.init);
			const handleSpy = vi.spyOn(platform['authActionHandler'], 'handle').mockResolvedValue(true);
			// Act
			await platform.onAction('sendVerificationCode', undefined, 'id', createFormData());
			// Assert
			expect(init).toHaveBeenCalledTimes(1);
			expect(init.mock.invocationCallOrder[0]).toBeLessThan(handleSpy.mock.invocationCallOrder[0] ?? 0);
		});

		it('should call persist.init only once when two actions run in a row', async () => {
			// Arrange
			vi.spyOn(platform['authActionHandler'], 'handle').mockResolvedValue(true);
			// Act
			await platform.onAction('sendVerificationCode', undefined, 'id', createFormData());
			await platform.onAction('verifyCode', '123456', 'id', createFormData());
			// Assert
			expect(platform.persist.init).toHaveBeenCalledTimes(1);
		});

		it('should call persist.init only once when an action runs before the startup storage step', async () => {
			// Arrange
			vi.spyOn(platform['authActionHandler'], 'handle').mockResolvedValue(true);
			// Act
			await platform.onAction('sendVerificationCode', undefined, 'id', createFormData());
			await platform['initStorage']();
			// Assert
			expect(platform.persist.init).toHaveBeenCalledTimes(1);
		});

		it('should show an unexpected error toast, log it and run no handler when the storage cannot open', async () => {
			// Arrange
			vi.mocked(platform.persist.init).mockRejectedValueOnce(new Error('disk locked'));
			const errorSpy = vi.spyOn(platform.log, 'error');
			const authSpy = vi.spyOn(platform['authActionHandler'], 'handle').mockResolvedValue(true);
			const maintenanceSpy = vi.spyOn(platform['maintenanceActionHandler'], 'handle').mockResolvedValue(true);
			const emailSpy = vi.spyOn(platform['emailActionHandler'], 'handle').mockResolvedValue(true);
			// Act
			await platform.onAction('verifyCode', '123456', 'id', createFormData());
			// Assert
			expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('disk locked'));
			expect(snackbar).toHaveBeenCalledWith('Unexpected error: disk locked', 10, 'error');
			expect(authSpy).not.toHaveBeenCalled();
			expect(maintenanceSpy).not.toHaveBeenCalled();
			expect(emailSpy).not.toHaveBeenCalled();
		});

		it('should show the reason when the storage fails with a plain string', async () => {
			// Arrange
			vi.mocked(platform.persist.init).mockRejectedValueOnce('no access');
			// Act
			await platform.onAction('verifyCode', '123456', 'id', createFormData());
			// Assert
			expect(snackbar).toHaveBeenCalledWith('Unexpected error: no access', 10, 'error');
		});

		it('should retry persist.init on the next action and reach the handler after a failed open', async () => {
			// Arrange
			vi.mocked(platform.persist.init).mockRejectedValueOnce(new Error('disk locked'));
			vi.spyOn(platform.log, 'error');
			const authSpy = vi.spyOn(platform['authActionHandler'], 'handle').mockResolvedValue(true);
			await platform.onAction('verifyCode', '123456', 'id', createFormData());
			// Act
			await platform.onAction('verifyCode', '123456', 'id', createFormData());
			// Assert
			expect(platform.persist.init).toHaveBeenCalledTimes(2);
			expect(authSpy).toHaveBeenCalledTimes(1);
			expect(authSpy).toHaveBeenCalledWith('verifyCode', '123456', expect.anything());
		});

		it('should keep a value written by an action when the real storage opens on the first action', async () => {
			// Arrange
			const dir = await mkdtemp(join(tmpdir(), 'roborock-onaction-'));
			const storage = asType<StoppableStorage>(NodePersist.create({ dir }));
			platform.persist = storage;
			vi.spyOn(platform['authActionHandler'], 'handle').mockImplementation(async () => {
				await platform.persist.setItem('sessionId', 'x');
				return true;
			});
			try {
				// Act
				await platform.onAction('sendVerificationCode', undefined, 'id', createFormData());
				// Assert
				expect(await storage.getItem('sessionId')).toBe('x');
			} finally {
				// Cleanup
				storage.stopWriteQueueInterval();
				storage.stopExpiredKeysInterval();
				await rm(dir, { recursive: true, force: true });
			}
		});
	});

	describe('saveLoginSettings', () => {
		it('should write the three login fields into the config, keep other fields and save once', () => {
			// Arrange
			platform.config.authentication.password = 'keep-me';
			const saveConfigSpy = vi.spyOn(platform, 'saveConfig').mockImplementation(() => {});
			// Act
			platform['saveLoginSettings']({
				username: 'new@example.com',
				region: 'EU',
				authenticationMethod: 'VerificationCode',
			});
			// Assert
			expect(platform.config.authentication).toEqual(
				expect.objectContaining({
					username: 'new@example.com',
					region: 'EU',
					authenticationMethod: 'VerificationCode',
					password: 'keep-me',
				}),
			);
			expect(saveConfigSpy).toHaveBeenCalledTimes(1);
			expect(saveConfigSpy).toHaveBeenCalledWith(platform.config);
		});

		it('should save the replaced config copy and keep its other settings when Matterbridge swapped the config', () => {
			// Arrange
			const clone = structuredClone(platform.config);
			clone.homeApp.enableMultipleMap = true;
			platform.config = clone;
			const saveConfigSpy = vi.spyOn(platform, 'saveConfig').mockImplementation(() => {});
			// Act
			platform['saveLoginSettings']({
				username: 'new@example.com',
				region: 'EU',
				authenticationMethod: 'VerificationCode',
			});
			// Assert
			const saved = vi.mocked(saveConfigSpy).mock.calls[0]?.[0] as RoborockPluginPlatformConfig | undefined;
			expect(saved).toBe(clone);
			expect(saved?.homeApp.enableMultipleMap).toBe(true);
			expect(saved?.authentication.username).toBe('new@example.com');
			expect(platform.configManager.username).toBe('new@example.com');
		});
	});

	describe('auth handler wiring', () => {
		it('should save the config when the auth handler saves the login settings', () => {
			// Arrange
			const saveConfigSpy = vi.spyOn(platform, 'saveConfig').mockImplementation(() => {});
			// Act
			platform['authActionHandler']['saveLoginSettings']({
				username: 'new@example.com',
				region: 'EU',
				authenticationMethod: 'Password',
				password: 'pw',
			});
			// Assert
			expect(platform.config.authentication.username).toBe('new@example.com');
			expect(saveConfigSpy).toHaveBeenCalledWith(platform.config);
		});

		it('should log an unknown action without an id suffix when no id is given', async () => {
			// Arrange
			vi.spyOn(platform['authActionHandler'], 'handle').mockResolvedValue(false);
			vi.spyOn(platform['maintenanceActionHandler'], 'handle').mockResolvedValue(false);
			vi.spyOn(platform['emailActionHandler'], 'handle').mockResolvedValue(false);
			const debugSpy = vi.spyOn(platform.log, 'debug');
			// Act
			await platform.onAction('nothing');
			// Assert
			expect(debugSpy).toHaveBeenCalledWith('Ignoring unknown action "nothing"');
		});
	});

	describe('account section publish', () => {
		it.each(['reLogin', 'clearStorage'])('should publish the login schema after %s is handled', async (action) => {
			// Arrange
			vi.spyOn(platform['authActionHandler'], 'handle').mockResolvedValue(false);
			vi.spyOn(platform['maintenanceActionHandler'], 'handle').mockResolvedValue(true);
			const publishSpy = vi.spyOn(platform['loginSchema'], 'publish').mockResolvedValue(undefined);
			// Act
			await platform.onAction(action, 'CLEAR', 'root_authentication');
			// Assert
			expect(publishSpy).toHaveBeenCalledTimes(1);
		});

		it.each([
			{ action: 'passwordLogin', authHandles: true },
			{ action: 'sendTestEmail', authHandles: false },
		])('should not publish the login schema from onAction for $action', async ({ action, authHandles }) => {
			// Arrange
			vi.spyOn(platform['authActionHandler'], 'handle').mockResolvedValue(authHandles);
			vi.spyOn(platform['maintenanceActionHandler'], 'handle').mockResolvedValue(false);
			vi.spyOn(platform['emailActionHandler'], 'handle').mockResolvedValue(true);
			const publishSpy = vi.spyOn(platform['loginSchema'], 'publish');
			// Act
			await platform.onAction(action, undefined, 'id', createFormData());
			// Assert
			expect(publishSpy).not.toHaveBeenCalled();
		});
	});

	describe('login confirmation wiring', () => {
		it('should confirm the login when discovery reports that it worked', async () => {
			// Arrange
			const confirmSpy = vi.spyOn(platform['loginSchema'], 'confirmLogin').mockResolvedValue(undefined);
			// Act
			await platform.discovery['onLoginWorked']();
			// Assert
			expect(confirmSpy).toHaveBeenCalledTimes(1);
		});

		it('should confirm the login when the auth handler reports a login', async () => {
			// Arrange
			const confirmSpy = vi.spyOn(platform['loginSchema'], 'confirmLogin').mockResolvedValue(undefined);
			// Act
			await platform['authActionHandler']['onLoggedIn']();
			// Assert
			expect(confirmSpy).toHaveBeenCalledTimes(1);
		});
	});

	describe('unknown action', () => {
		it('should log the action name at debug level without the value when the action is not handled', async () => {
			// Arrange
			vi.spyOn(platform['authActionHandler'], 'handle').mockResolvedValue(false);
			const debugSpy = vi.spyOn(platform.log, 'debug');
			// Act
			await platform.onAction('foo', 'top-secret-value', 'some-id');
			// Assert
			expect(debugSpy).toHaveBeenCalledWith(expect.stringContaining('Ignoring unknown action "foo"'));
			expect(debugSpy).not.toHaveBeenCalledWith(expect.stringContaining('top-secret-value'));
		});
	});

	describe('base class', () => {
		it('should not call the base MatterbridgeDynamicPlatform onAction', async () => {
			// Arrange
			const baseOnActionSpy = vi.spyOn(MatterbridgeDynamicPlatform.prototype, 'onAction');
			vi.spyOn(platform['authActionHandler'], 'handle').mockResolvedValue(true);
			// Act
			await platform.onAction('verifyCode', '123456', undefined, createFormData());
			// Assert
			expect(baseOnActionSpy).not.toHaveBeenCalled();
		});
	});

	describe('restart wiring', () => {
		it('should trigger wssSendRestartRequired once when the handler requests a restart', () => {
			// Arrange
			const restartSpy = vi.spyOn(platform, 'wssSendRestartRequired').mockImplementation(() => {});
			// Act
			platform['maintenanceActionHandler']['requestRestart']();
			// Assert
			expect(restartSpy).toHaveBeenCalledTimes(1);
		});
	});
});
