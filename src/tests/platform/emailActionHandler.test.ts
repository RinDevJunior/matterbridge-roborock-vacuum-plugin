import type { PlatformConfig } from 'matterbridge';
import type { AnsiLogger } from 'matterbridge/logger';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { RoborockPluginPlatformConfig } from '../../model/RoborockPluginPlatformConfig.js';
import { EmailActionHandler, SEND_TEST_EMAIL_ACTION } from '../../platform/emailActionHandler.js';
import type { PlatformConfigManager } from '../../platform/platformConfigManager.js';
import { EmailNotificationService } from '../../services/emailNotificationService.js';
import type { WssSendSnackbarMessage } from '../../types/WssSendSnackbarMessage.js';
import { asPartial, asType, createMockLogger } from '../helpers/testUtils.js';

const emailService = vi.hoisted(() => ({ sendTestEmail: vi.fn() }));

vi.mock('../../services/emailNotificationService.js', () => ({
	EmailNotificationService: vi.fn(function () {
		return emailService;
	}),
}));

const FULL_SAVED_SETTINGS = {
	smtpHost: 'saved.example.com',
	smtpPort: 2525,
	smtpSecure: true,
	smtpUser: 'saved-user@example.com',
	smtpPassword: 'saved-pw',
	recipient: 'saved-recipient@example.com',
};

function createMockConfigManager(savedSettings?: Record<string, unknown>): PlatformConfigManager {
	const rawConfig = asType<RoborockPluginPlatformConfig>({
		name: 'matterbridge-roborock-vacuum-plugin',
		email: savedSettings,
	});
	return asPartial<PlatformConfigManager>({ rawConfig });
}

function createFormData(settings?: Record<string, unknown>): PlatformConfig {
	return asType<PlatformConfig>({
		name: 'matterbridge-roborock-vacuum-plugin',
		email: settings,
	});
}

describe('EmailActionHandler', () => {
	let mockLogger: ReturnType<typeof createMockLogger>;
	let mockToast: ReturnType<typeof vi.fn<WssSendSnackbarMessage>>;
	let savedSettings: Record<string, unknown> | undefined;
	let instance: EmailActionHandler;

	function buildInstance(): EmailActionHandler {
		return new EmailActionHandler(createMockConfigManager(savedSettings), mockToast, asType<AnsiLogger>(mockLogger));
	}

	beforeEach(() => {
		vi.clearAllMocks();
		mockLogger = createMockLogger();
		mockToast = vi.fn<WssSendSnackbarMessage>();
		savedSettings = undefined;
		emailService.sendTestEmail.mockResolvedValue(undefined);
		instance = buildInstance();
	});

	describe('handle', () => {
		it('should return true when action is sendTestEmail', async () => {
			// Arrange
			const formData = createFormData(FULL_SAVED_SETTINGS);
			// Act
			const handled = await instance.handle(SEND_TEST_EMAIL_ACTION, formData);
			// Assert
			expect(handled).toBe(true);
			expect(emailService.sendTestEmail).toHaveBeenCalledOnce();
		});

		it.each(['reLogin', 'foo'])('should return false and send nothing when action is %s', async (action) => {
			// Arrange
			const formData = createFormData(FULL_SAVED_SETTINGS);
			// Act
			const handled = await instance.handle(action, formData);
			// Assert
			expect(handled).toBe(false);
			expect(EmailNotificationService).not.toHaveBeenCalled();
			expect(emailService.sendTestEmail).not.toHaveBeenCalled();
		});

		it('should construct service from formData values and show success toast when all fields are only in formData', async () => {
			// Arrange
			const formData = createFormData({ ...FULL_SAVED_SETTINGS });
			// Act
			await instance.handle(SEND_TEST_EMAIL_ACTION, formData);
			// Assert
			expect(EmailNotificationService).toHaveBeenCalledWith(
				expect.objectContaining({ smtpHost: 'saved.example.com', smtpUser: 'saved-user@example.com' }),
				mockLogger,
				{ timeoutMs: 20000 },
			);
			expect(emailService.sendTestEmail).toHaveBeenCalledOnce();
			expect(mockToast).toHaveBeenCalledWith(expect.stringContaining('saved-recipient@example.com'), 8000, 'success');
		});

		it('should use saved config values when formData has nothing', async () => {
			// Arrange
			savedSettings = { ...FULL_SAVED_SETTINGS };
			instance = buildInstance();
			const formData = createFormData({});
			// Act
			await instance.handle(SEND_TEST_EMAIL_ACTION, formData);
			// Assert
			expect(EmailNotificationService).toHaveBeenCalledWith(
				{
					smtpHost: 'saved.example.com',
					smtpPort: 2525,
					smtpSecure: true,
					smtpUser: 'saved-user@example.com',
					smtpPassword: 'saved-pw',
					recipient: 'saved-recipient@example.com',
				},
				mockLogger,
				{ timeoutMs: 20000 },
			);
		});

		it('should merge formData host with saved values for the rest', async () => {
			// Arrange
			savedSettings = { ...FULL_SAVED_SETTINGS };
			instance = buildInstance();
			const formData = createFormData({ smtpHost: 'page.example.com' });
			// Act
			await instance.handle(SEND_TEST_EMAIL_ACTION, formData);
			// Assert
			expect(EmailNotificationService).toHaveBeenCalledWith(
				expect.objectContaining({ smtpHost: 'page.example.com', smtpUser: 'saved-user@example.com', smtpPort: 2525 }),
				mockLogger,
				{ timeoutMs: 20000 },
			);
		});

		it('should fall back to saved value when formData value is an empty string', async () => {
			// Arrange
			savedSettings = { ...FULL_SAVED_SETTINGS };
			instance = buildInstance();
			const formData = createFormData({ smtpHost: '' });
			// Act
			await instance.handle(SEND_TEST_EMAIL_ACTION, formData);
			// Assert
			expect(EmailNotificationService).toHaveBeenCalledWith(
				expect.objectContaining({ smtpHost: 'saved.example.com' }),
				mockLogger,
				{ timeoutMs: 20000 },
			);
		});

		it('should use saved config when formData is undefined', async () => {
			// Arrange
			savedSettings = { ...FULL_SAVED_SETTINGS };
			instance = buildInstance();
			// Act
			await instance.handle(SEND_TEST_EMAIL_ACTION, undefined);
			// Assert
			expect(EmailNotificationService).toHaveBeenCalledWith(
				expect.objectContaining({ smtpHost: 'saved.example.com', recipient: 'saved-recipient@example.com' }),
				mockLogger,
				{ timeoutMs: 20000 },
			);
			expect(emailService.sendTestEmail).toHaveBeenCalledOnce();
		});

		it.each([
			['host', { smtpHost: '' }, 'SMTP Host'],
			['user', { smtpUser: '' }, 'SMTP Username'],
			['password', { smtpPassword: '' }, 'SMTP Password'],
			['recipient', { recipient: '' }, 'Recipient Email'],
			[
				'all four',
				{ smtpHost: '', smtpUser: '', smtpPassword: '', recipient: '' },
				'SMTP Host, SMTP Username, SMTP Password, Recipient Email',
			],
		])(
			'should show error toast naming missing fields and not send when %s is missing',
			async (_label, page, missing) => {
				// Arrange
				const formData = createFormData({
					smtpHost: 'page.example.com',
					smtpUser: 'page-user@example.com',
					smtpPassword: 'pw',
					recipient: 'page-recipient@example.com',
					...page,
				});
				// Act
				await instance.handle(SEND_TEST_EMAIL_ACTION, formData);
				// Assert
				expect(mockToast).toHaveBeenCalledWith(`Cannot send the test email. Missing: ${missing}.`, 8000, 'error');
				expect(EmailNotificationService).not.toHaveBeenCalled();
			},
		);

		it.each([
			['host', { smtpHost: '   ' }],
			['user', { smtpUser: '  ' }],
			['recipient', { recipient: ' \t ' }],
		])('should treat whitespace-only %s as missing and not send', async (_label, page) => {
			// Arrange
			const formData = createFormData({
				smtpHost: 'page.example.com',
				smtpUser: 'page-user@example.com',
				smtpPassword: 'pw',
				recipient: 'page-recipient@example.com',
				...page,
			});
			// Act
			await instance.handle(SEND_TEST_EMAIL_ACTION, formData);
			// Assert
			expect(mockToast).toHaveBeenCalledWith(
				expect.stringContaining('Cannot send the test email. Missing:'),
				8000,
				'error',
			);
			expect(EmailNotificationService).not.toHaveBeenCalled();
		});

		it('should pass password with surrounding spaces unchanged', async () => {
			// Arrange
			const formData = createFormData({ ...FULL_SAVED_SETTINGS, smtpPassword: '  pw with spaces  ' });
			// Act
			await instance.handle(SEND_TEST_EMAIL_ACTION, formData);
			// Assert
			expect(EmailNotificationService).toHaveBeenCalledWith(
				expect.objectContaining({ smtpPassword: '  pw with spaces  ' }),
				mockLogger,
				{ timeoutMs: 20000 },
			);
		});

		it('should use port 587 and secure false when not set anywhere', async () => {
			// Arrange
			const formData = createFormData({
				smtpHost: 'page.example.com',
				smtpUser: 'page-user@example.com',
				smtpPassword: 'pw',
				recipient: 'page-recipient@example.com',
			});
			// Act
			await instance.handle(SEND_TEST_EMAIL_ACTION, formData);
			// Assert
			expect(EmailNotificationService).toHaveBeenCalledWith(
				expect.objectContaining({ smtpPort: 587, smtpSecure: false }),
				mockLogger,
				{ timeoutMs: 20000 },
			);
		});

		it.each([0, 65536, 25.5, NaN])('should show port error toast and not send when smtpPort is %s', async (port) => {
			// Arrange
			const formData = createFormData({ ...FULL_SAVED_SETTINGS, smtpPort: port });
			// Act
			await instance.handle(SEND_TEST_EMAIL_ACTION, formData);
			// Assert
			expect(mockToast).toHaveBeenCalledWith('SMTP Port must be a whole number from 1 to 65535.', 8000, 'error');
			expect(EmailNotificationService).not.toHaveBeenCalled();
		});

		it('should construct service with timeoutMs 20000 as third argument', async () => {
			// Arrange
			const formData = createFormData({ ...FULL_SAVED_SETTINGS });
			// Act
			await instance.handle(SEND_TEST_EMAIL_ACTION, formData);
			// Assert
			expect(EmailNotificationService).toHaveBeenCalledWith(expect.anything(), mockLogger, { timeoutMs: 20000 });
		});

		it('should show error toast and log when sendTestEmail rejects with an Error', async () => {
			// Arrange
			emailService.sendTestEmail.mockRejectedValue(new Error('535 Invalid login'));
			const formData = createFormData({ ...FULL_SAVED_SETTINGS });
			// Act
			const handled = await instance.handle(SEND_TEST_EMAIL_ACTION, formData);
			// Assert
			expect(handled).toBe(true);
			expect(mockLogger.error).toHaveBeenCalledWith('Test email failed: 535 Invalid login');
			expect(mockToast).toHaveBeenCalledWith('Test email failed: 535 Invalid login', 10000, 'error');
		});

		it('should include the string in toast when sendTestEmail rejects with a non-Error value', async () => {
			// Arrange
			emailService.sendTestEmail.mockRejectedValue('connection reset');
			const formData = createFormData({ ...FULL_SAVED_SETTINGS });
			// Act
			await instance.handle(SEND_TEST_EMAIL_ACTION, formData);
			// Assert
			expect(mockToast).toHaveBeenCalledWith(expect.stringContaining('connection reset'), 10000, 'error');
		});

		it('should never log or toast the password on success or failure paths', async () => {
			// Arrange
			const formData = createFormData({ ...FULL_SAVED_SETTINGS, smtpPassword: 's3cret-pw' });
			// Act
			await instance.handle(SEND_TEST_EMAIL_ACTION, formData);
			emailService.sendTestEmail.mockRejectedValueOnce(new Error('auth failed'));
			await instance.handle(SEND_TEST_EMAIL_ACTION, formData);
			// Assert
			const logged = [...vi.mocked(mockLogger.error).mock.calls, ...vi.mocked(mockLogger.warn).mock.calls];
			const toasted = mockToast.mock.calls;
			expect(JSON.stringify(logged)).not.toContain('s3cret-pw');
			expect(JSON.stringify(toasted)).not.toContain('s3cret-pw');
		});

		it('should ignore a page value under the old advancedFeature path and use saved values', async () => {
			// Arrange
			savedSettings = { ...FULL_SAVED_SETTINGS };
			instance = buildInstance();
			const formData = asType<PlatformConfig>({
				name: 'matterbridge-roborock-vacuum-plugin',
				advancedFeature: { settings: { emailNotificationSettings: { smtpHost: 'old-path.example.com' } } },
			});
			// Act
			await instance.handle(SEND_TEST_EMAIL_ACTION, formData);
			// Assert
			expect(EmailNotificationService).toHaveBeenCalledWith(
				expect.objectContaining({ smtpHost: 'saved.example.com' }),
				mockLogger,
				{ timeoutMs: 20000 },
			);
		});

		it('should show unexpected error toast and resolve when resolving settings throws', async () => {
			// Arrange
			const throwingManager = asPartial<PlatformConfigManager>({
				get rawConfig(): RoborockPluginPlatformConfig {
					throw new Error('config unavailable');
				},
			});
			instance = new EmailActionHandler(throwingManager, mockToast, asType<AnsiLogger>(mockLogger));
			const formData = createFormData({ ...FULL_SAVED_SETTINGS });
			// Act
			const handled = await instance.handle(SEND_TEST_EMAIL_ACTION, formData);
			// Assert
			expect(handled).toBe(true);
			expect(mockToast).toHaveBeenCalledWith('Unexpected error: config unavailable', 10000, 'error');
		});
	});
});
