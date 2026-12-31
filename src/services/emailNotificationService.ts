import type { AnsiLogger } from 'matterbridge/logger';
import nodemailer, { type Transporter } from 'nodemailer';

import type { EmailNotificationSettings } from '../model/RoborockPluginPlatformConfig.js';

export class EmailNotificationService {
	private readonly transporter: Transporter;
	private readonly from: string;
	private readonly recipient: string;

	public constructor(
		settings: EmailNotificationSettings,
		private readonly logger: AnsiLogger,
		options?: { timeoutMs?: number },
	) {
		this.from = settings.smtpUser ?? '';
		this.recipient = settings.recipient ?? '';
		const timeoutMs = options?.timeoutMs;
		this.transporter = nodemailer.createTransport({
			host: settings.smtpHost,
			port: settings.smtpPort ?? 587,
			secure: settings.smtpSecure ?? false,
			auth: { user: settings.smtpUser, pass: settings.smtpPassword },
			...(timeoutMs === undefined
				? {}
				: { connectionTimeout: timeoutMs, greetingTimeout: timeoutMs, socketTimeout: timeoutMs }),
		});
	}

	public async send(subject: string, body: string): Promise<void> {
		try {
			await this.deliver(subject, body);
		} catch (error) {
			this.logger.error(
				`[EmailNotificationService] Failed to send email: ${error instanceof Error ? error.message : String(error)}`,
			);
		}
	}

	public async sendTestEmail(): Promise<void> {
		await this.deliver(
			'[Roborock] Email notification setup successful',
			`Your email notification settings are working correctly.\n\nTime: ${new Date().toISOString()}`,
		);
	}

	private async deliver(subject: string, body: string): Promise<void> {
		await this.transporter.sendMail({ from: this.from, to: this.recipient, subject, text: body });
	}
}
