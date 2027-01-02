import type { PlatformConfig } from 'matterbridge';
import type { AnsiLogger } from 'matterbridge/logger';

import { DEFAULT_SMTP_PORT, MAX_SMTP_PORT, MIN_SMTP_PORT, SMTP_PROVIDER_PRESETS } from '../constants/index.js';
import type { EmailNotificationSettings, RoborockPluginPlatformConfig } from '../model/RoborockPluginPlatformConfig.js';
import { EmailNotificationService } from '../services/emailNotificationService.js';
import type { WssSendSnackbarMessage } from '../types/WssSendSnackbarMessage.js';
import { PlatformConfigManager } from './platformConfigManager.js';

export const SEND_TEST_EMAIL_ACTION = 'sendTestEmail';

const TEST_EMAIL_TIMEOUT_MS = 20000;

type StringSettingKey = 'smtpHost' | 'smtpUser' | 'smtpPassword' | 'recipient';

/**
 * Handles the SEND TEST EMAIL frontend button. Sends one test email using the values on the page
 * (saved config as fallback). Never throws.
 */
export class EmailActionHandler {
	public constructor(
		private readonly configManager: PlatformConfigManager,
		private readonly toastMessage: WssSendSnackbarMessage,
		private readonly log: AnsiLogger,
	) {}

	/** Returns true when `action` was SEND TEST EMAIL (handled), false otherwise. Never throws. */
	public async handle(action: string, formData: PlatformConfig | undefined): Promise<boolean> {
		if (action === SEND_TEST_EMAIL_ACTION) {
			await this.runSafely(action, () => this.sendTestEmail(formData));
			return true;
		}
		return false;
	}

	private async runSafely(action: string, run: () => Promise<void>): Promise<void> {
		try {
			await run();
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			this.log.error(`Email action "${action}" failed: ${message}`);
			this.toastMessage(`Unexpected error: ${message}`, 10, 'error');
		}
	}

	private async sendTestEmail(formData: PlatformConfig | undefined): Promise<void> {
		const pageSettings = (formData as Partial<RoborockPluginPlatformConfig> | undefined)?.email;
		const savedSettings = this.configManager.rawConfig.email;
		// The page's choice wins as a whole: no provider on the page means Other, not the saved provider.
		const preset = SMTP_PROVIDER_PRESETS.get((pageSettings ?? savedSettings)?.smtpProvider ?? 'other');

		const smtpHost = preset?.smtpHost ?? this.pickString(pageSettings, savedSettings, 'smtpHost').trim();
		const smtpUser = this.pickString(pageSettings, savedSettings, 'smtpUser').trim();
		const smtpPassword = this.pickString(pageSettings, savedSettings, 'smtpPassword');
		const recipient = this.pickString(pageSettings, savedSettings, 'recipient').trim();

		const missing = [
			smtpHost === '' ? 'SMTP Host' : undefined,
			smtpUser === '' ? 'SMTP Username' : undefined,
			smtpPassword === '' ? 'SMTP Password' : undefined,
			recipient === '' ? 'Recipient Email' : undefined,
		].filter((name): name is string => name !== undefined);
		if (missing.length > 0) {
			this.toastMessage(`Cannot send the test email. Missing: ${missing.join(', ')}.`, 8, 'error');
			return;
		}

		const smtpPort = preset?.smtpPort ?? pageSettings?.smtpPort ?? savedSettings?.smtpPort ?? DEFAULT_SMTP_PORT;
		if (!Number.isInteger(smtpPort) || smtpPort < MIN_SMTP_PORT || smtpPort > MAX_SMTP_PORT) {
			this.toastMessage(`SMTP Port must be a whole number from ${MIN_SMTP_PORT} to ${MAX_SMTP_PORT}.`, 8, 'error');
			return;
		}

		const settings: EmailNotificationSettings = {
			smtpHost,
			smtpPort,
			smtpSecure: preset?.smtpSecure ?? pageSettings?.smtpSecure ?? savedSettings?.smtpSecure ?? false,
			smtpUser,
			smtpPassword,
			recipient,
		};
		const service = new EmailNotificationService(settings, this.log, { timeoutMs: TEST_EMAIL_TIMEOUT_MS });
		try {
			await service.sendTestEmail();
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			this.log.error(`Test email failed: ${message}`);
			this.toastMessage(`Test email failed: ${message}`, 10, 'error');
			return;
		}
		this.toastMessage(`Test email sent to ${recipient}. Check your inbox (and spam folder).`, 8, 'success');
	}

	private pickString(
		pageSettings: EmailNotificationSettings | undefined,
		savedSettings: EmailNotificationSettings | undefined,
		key: StringSettingKey,
	): string {
		const pageValue = pageSettings?.[key];
		if (pageValue !== undefined && pageValue !== '') {
			return pageValue;
		}
		return savedSettings?.[key] ?? '';
	}
}
