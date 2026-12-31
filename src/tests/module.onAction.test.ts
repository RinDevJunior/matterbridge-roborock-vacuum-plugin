import { MatterbridgeDynamicPlatform, type PlatformConfig, type PlatformMatterbridge } from 'matterbridge';
import type { AnsiLogger } from 'matterbridge/logger';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
	createDefaultSettingsSections,
	type RoborockPluginPlatformConfig,
} from '../model/RoborockPluginPlatformConfig.js';
import { RoborockMatterbridgePlatform } from '../module.js';
import { createMockLogger } from './helpers/testUtils.js';
import { asPartial } from './testUtils.js';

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

	beforeEach(() => {
		vi.clearAllMocks();
		mockLogger = createMockLogger();
		platform = new RoborockMatterbridgePlatform(createMockMatterbridge(), mockLogger, createMockConfig());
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
				await platform.onAction(action, undefined, 'root_authentication');
				// Assert
				expect(maintenanceSpy).toHaveBeenCalledWith(action);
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
