import type { AnsiLogger } from 'matterbridge/logger';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { EmailNotificationSettings } from '../../model/RoborockPluginPlatformConfig.js';
import { EmailNotificationService } from '../../services/emailNotificationService.js';
import { asType } from '../helpers/testUtils.js';

vi.mock('nodemailer', () => ({
	default: {
		createTransport: vi.fn(),
	},
}));

import nodemailer, { type Transporter } from 'nodemailer';

function createMockLogger(): AnsiLogger {
	return asType<AnsiLogger>({
		debug: vi.fn(),
		info: vi.fn(),
		warn: vi.fn(),
		error: vi.fn(),
		notice: vi.fn(),
		log: vi.fn(),
	});
}

function createSettings(overrides: Partial<EmailNotificationSettings> = {}): EmailNotificationSettings {
	return {
		smtpHost: 'smtp.example.com',
		smtpPort: 587,
		smtpSecure: false,
		smtpUser: 'user@example.com',
		smtpPassword: 'secret',
		recipient: 'recipient@example.com',
		...overrides,
	};
}

describe('EmailNotificationService', () => {
	let mockLogger: AnsiLogger;
	let mockSendMail: ReturnType<typeof vi.fn>;
	let mockTransporter: { sendMail: ReturnType<typeof vi.fn> };

	beforeEach(() => {
		mockLogger = createMockLogger();
		mockSendMail = vi.fn().mockResolvedValue({ messageId: 'test-id' });
		mockTransporter = { sendMail: mockSendMail };
		vi.mocked(nodemailer.createTransport).mockReturnValue(asType<Transporter>(mockTransporter));
	});

	afterEach(() => {
		vi.clearAllMocks();
	});

	describe('send', () => {
		it('should send email with correct subject and body', async () => {
			const service = new EmailNotificationService(createSettings(), mockLogger);

			await service.send('Test Subject', 'Test Body');
			expect(mockSendMail).toHaveBeenCalledExactlyOnceWith({
				from: 'user@example.com',
				to: 'recipient@example.com',
				subject: 'Test Subject',
				text: 'Test Body',
			});
		});

		it('should log error and not throw when sendMail fails', async () => {
			mockSendMail.mockRejectedValue(new Error('SMTP connection refused'));
			const service = new EmailNotificationService(createSettings(), mockLogger);

			await expect(service.send('Subject', 'Body')).resolves.toBeUndefined();

			expect(mockLogger.error).toHaveBeenCalledWith(
				'[EmailNotificationService] Failed to send email: SMTP connection refused',
			);
		});

		it('should log stringified non-Error rejection and not throw', async () => {
			mockSendMail.mockRejectedValue('timeout');
			const service = new EmailNotificationService(createSettings(), mockLogger);

			await expect(service.send('Subject', 'Body')).resolves.toBeUndefined();

			expect(mockLogger.error).toHaveBeenCalledWith('[EmailNotificationService] Failed to send email: timeout');
		});

		it('should use empty strings for from/recipient when smtpUser and recipient are undefined', async () => {
			const service = new EmailNotificationService(
				createSettings({ smtpUser: undefined, recipient: undefined }),
				mockLogger,
			);

			await service.send('Subject', 'Body');

			expect(mockSendMail).toHaveBeenCalledWith(expect.objectContaining({ from: '', to: '' }));
		});

		it('should use default port 587 and secure false when smtpPort and smtpSecure are undefined', async () => {
			new EmailNotificationService(createSettings({ smtpPort: undefined, smtpSecure: undefined }), mockLogger);

			expect(nodemailer.createTransport).toHaveBeenCalledWith(expect.objectContaining({ port: 587, secure: false }));
		});
	});

	describe('sendTestEmail', () => {
		it('should send email with correct test subject and body', async () => {
			const service = new EmailNotificationService(createSettings(), mockLogger);

			await service.sendTestEmail();

			expect(mockSendMail).toHaveBeenCalledOnce();
			const call = mockSendMail.mock.calls[0][0];
			expect(call.subject).toBe('[Roborock] Email notification setup successful');
			expect(call.text).toContain('Your email notification settings are working correctly.');
		});

		it('should reject with the SMTP error when sendMail fails', async () => {
			// Arrange
			mockSendMail.mockRejectedValue(new Error('SMTP error'));
			const service = new EmailNotificationService(createSettings(), mockLogger);
			// Act
			const result = service.sendTestEmail();
			// Assert
			await expect(result).rejects.toThrow('SMTP error');
		});

		it('should not log an error when sendMail fails', async () => {
			// Arrange
			mockSendMail.mockRejectedValue(new Error('SMTP error'));
			const service = new EmailNotificationService(createSettings(), mockLogger);
			// Act
			await expect(service.sendTestEmail()).rejects.toThrow();
			// Assert
			expect(mockLogger.error).not.toHaveBeenCalled();
		});
	});

	describe('transport timeouts', () => {
		it('should not set timeout keys on the transport when no options are given', () => {
			// Arrange
			// Act
			new EmailNotificationService(createSettings(), mockLogger);
			// Assert
			const options = vi.mocked(nodemailer.createTransport).mock.calls[0][0] as Record<string, unknown>;
			expect(options).not.toHaveProperty('connectionTimeout');
			expect(options).not.toHaveProperty('greetingTimeout');
			expect(options).not.toHaveProperty('socketTimeout');
		});

		it('should set connection, greeting and socket timeouts to timeoutMs when provided', () => {
			// Arrange
			// Act
			new EmailNotificationService(createSettings(), mockLogger, { timeoutMs: 20000 });
			// Assert
			expect(nodemailer.createTransport).toHaveBeenCalledWith(
				expect.objectContaining({ connectionTimeout: 20000, greetingTimeout: 20000, socketTimeout: 20000 }),
			);
		});
	});
});
