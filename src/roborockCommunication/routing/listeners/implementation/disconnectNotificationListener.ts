import type { AnsiLogger } from 'matterbridge/logger';

import { OUTAGE_EMAIL_QUIET_PERIOD_MS } from '../../../../constants/timeouts.js';
import { EmailNotificationService } from '../../../../services/emailNotificationService.js';
import { AbstractConnectionListener } from '../abstractConnectionListener.js';

export type ConnectionType = 'Local' | 'MQTT';

export class DisconnectNotificationListener implements AbstractConnectionListener {
	/** Time of the latest failure event per duid, used to send one email per outage. */
	private readonly lastFailureAt = new Map<string, number>();

	public constructor(
		private readonly emailService: EmailNotificationService,
		private readonly logger: AnsiLogger,
		private readonly connectionType: ConnectionType,
	) {}

	public async onDisconnected(duid: string, message: string): Promise<void> {
		if (this.isSameOutage(duid, 'disconnected')) return;

		this.logger.warn(
			`[DisconnectNotificationListener] ${duid} ${this.connectionType} disconnected — sending email notification`,
		);
		await this.emailService.send(
			`[Roborock] ${this.connectionType} connection dropped: ${duid}`,
			`Device ${duid} lost its ${this.connectionType} connection.\n\nReason: ${message}\nTime: ${new Date().toISOString()}`,
		);
	}

	public async onConnected(duid: string): Promise<void> {
		this.lastFailureAt.delete(duid);
		this.logger.info(
			`[DisconnectNotificationListener] ${duid} ${this.connectionType} connected — sending email notification`,
		);
		await this.emailService.send(
			`[Roborock] ${this.connectionType} connection established: ${duid}`,
			`Device ${duid} successfully connected via ${this.connectionType}.\n\nTime: ${new Date().toISOString()}`,
		);
	}

	public async onError(duid: string, message: string): Promise<void> {
		if (this.isSameOutage(duid, 'error')) return;

		this.logger.warn(
			`[DisconnectNotificationListener] ${duid} ${this.connectionType} error — sending email notification`,
		);
		await this.emailService.send(
			`[Roborock] ${this.connectionType} connection error: ${duid}`,
			`Device ${duid} encountered a ${this.connectionType} connection error.\n\nError: ${message}\nTime: ${new Date().toISOString()}`,
		);
	}

	public async onOffline(duid: string): Promise<void> {
		if (this.isSameOutage(duid, 'went offline')) return;

		this.logger.warn(
			`[DisconnectNotificationListener] ${duid} ${this.connectionType} went offline — sending email notification`,
		);
		await this.emailService.send(
			`[Roborock] ${this.connectionType} connection offline: ${duid}`,
			`Device ${duid} lost network connectivity on ${this.connectionType}.\n\nTime: ${new Date().toISOString()}`,
		);
	}

	public async onClose(duid: string): Promise<void> {
		if (this.isSameOutage(duid, 'connection closed')) return;

		this.logger.warn(
			`[DisconnectNotificationListener] ${duid} ${this.connectionType} connection closed — sending email notification`,
		);
		await this.emailService.send(
			`[Roborock] ${this.connectionType} connection closed: ${duid}`,
			`Device ${duid} ${this.connectionType} connection was closed.\n\nTime: ${new Date().toISOString()}`,
		);
	}

	public async onReconnect(_duid: string, _message: string): Promise<void> {
		this.logger.debug(_duid);
	}

	/** Records a failure event; true when it follows another one closely enough to belong to the same outage. */
	private isSameOutage(duid: string, event: string): boolean {
		const now = Date.now();
		const previous = this.lastFailureAt.get(duid);
		this.lastFailureAt.set(duid, now);

		if (previous === undefined || now - previous >= OUTAGE_EMAIL_QUIET_PERIOD_MS) return false;

		this.logger.debug(
			`[DisconnectNotificationListener] ${duid} ${this.connectionType} ${event} — same outage, no new email`,
		);
		return true;
	}
}
