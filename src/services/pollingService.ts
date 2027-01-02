import { AnsiLogger } from 'matterbridge/logger';

import {
	CONSUMABLE_STATUS_REFRESH_INTERVAL_MS,
	LOCAL_REFRESH_INTERVAL_MULTIPLIER,
	MIN_STATUS_REQUEST_GAP_MS,
} from '../constants/index.js';
import { ConsumableStatus } from '../model/ConsumableStatus.js';
import { Device } from '../roborockCommunication/models/index.js';
import { AbstractMessageDispatcher } from '../roborockCommunication/protocol/dispatcher/abstractMessageDispatcher.js';
import { MessageRoutingService } from './messageRoutingService.js';

/** Polls device status via local network or MQTT. */
export class PollingService {
	private localIntervals = new Map<string, NodeJS.Timeout>();
	private consumableIntervals = new Map<string, NodeJS.Timeout>();
	private lastStatusRequestAt = new Map<string, number>();
	private deferredStatusTimers = new Map<string, NodeJS.Timeout>();
	private isShutDown = false;

	constructor(
		private readonly refreshInterval: number,
		private readonly logger: AnsiLogger,
		private readonly messageRoutingService: MessageRoutingService,
	) {}

	/** Start polling device status via local UDP. */
	activateDeviceNotifyOverLocal(device: Device): void {
		this.stopLocalPollingForDevice(device.duid);

		this.logger.debug('Activating device status polling for:', device.duid);

		const interval = setInterval(async () => {
			try {
				const messageDispatcher = this.messageRoutingService.getMessageDispatcher(device.duid);
				if (!messageDispatcher) {
					this.logger.error('Local Polling - No message dispatcher for device:', device.duid);
					return;
				}

				await this.sendStatusRequest(messageDispatcher, device.duid);
			} catch (error) {
				this.logger.error('Failed to get device status:', error);
			}
		}, this.refreshInterval * LOCAL_REFRESH_INTERVAL_MULTIPLIER);

		this.localIntervals.set(device.duid, interval);
	}

	/** Start polling consumable (filter) status via local network on a slow cadence. */
	activateConsumablePollingOverLocal(device: Device, onResult: (duid: string, status: ConsumableStatus) => void): void {
		this.stopConsumablePollingForDevice(device.duid);

		const interval = setInterval(async () => {
			await this.requestConsumableStatusOnce(device.duid, onResult);
		}, CONSUMABLE_STATUS_REFRESH_INTERVAL_MS);

		this.consumableIntervals.set(device.duid, interval);
	}

	/** Trigger a one-shot local status request without affecting the recurring interval. */
	async requestStatusOnce(duid: string): Promise<void> {
		const messageDispatcher = this.messageRoutingService.getMessageDispatcher(duid);
		if (!messageDispatcher) return;
		try {
			await this.sendStatusRequest(messageDispatcher, duid);
		} catch (error) {
			this.logger.error('Failed to get device status:', error);
		}
	}

	/** Read consumable (filter) status once and pass any result to the caller. */
	async requestConsumableStatusOnce(
		duid: string,
		onResult: (duid: string, status: ConsumableStatus) => void,
	): Promise<void> {
		try {
			const messageDispatcher = this.messageRoutingService.getMessageDispatcher(duid);
			if (!messageDispatcher.getConsumableStatus) return;
			const status = await messageDispatcher.getConsumableStatus(duid);
			if (status) onResult(duid, status);
		} catch (error) {
			this.logger.error('Failed to get consumable status:', error);
		}
	}

	/** Status request for startup or a robot message: deferred, not dropped, when one was just sent. */
	async requestStatusOnUpdate(duid: string): Promise<void> {
		if (this.isShutDown || this.deferredStatusTimers.has(duid)) return;

		const waitMs = this.remainingGapMs(duid, Date.now());
		if (waitMs <= 0) {
			await this.requestStatusOnce(duid);
			return;
		}

		this.deferredStatusTimers.set(
			duid,
			setTimeout(() => {
				this.deferredStatusTimers.delete(duid);
				// A timer may fire 1ms early, so drop the gap mark first.
				this.lastStatusRequestAt.delete(duid);
				this.requestStatusOnce(duid).catch((error: unknown) => {
					this.logger.error('Failed to get device status:', error);
				});
			}, waitMs),
		);
	}

	/** Stop all polling intervals. */
	stopPolling(): void {
		for (const interval of this.localIntervals.values()) {
			clearInterval(interval);
		}
		this.localIntervals.clear();
		for (const interval of this.consumableIntervals.values()) {
			clearInterval(interval);
		}
		this.consumableIntervals.clear();
		for (const timer of this.deferredStatusTimers.values()) {
			clearTimeout(timer);
		}
		this.deferredStatusTimers.clear();
		this.lastStatusRequestAt.clear();
	}

	private async sendStatusRequest(messageDispatcher: AbstractMessageDispatcher, duid: string): Promise<void> {
		const now = Date.now();
		const remainingMs = this.remainingGapMs(duid, now);
		if (remainingMs > 0) {
			this.logger.debug(
				`Skipping status request for ${duid}, one was sent ${MIN_STATUS_REQUEST_GAP_MS - remainingMs}ms ago`,
			);
			return;
		}

		this.lastStatusRequestAt.set(duid, now);
		try {
			await messageDispatcher.getDeviceStatus(duid);
		} catch (error) {
			this.lastStatusRequestAt.delete(duid);
			throw error;
		}
	}

	/** Milliseconds left in the gap since the last status request; 0 when expired or the clock went backwards. */
	private remainingGapMs(duid: string, now: number): number {
		const last = this.lastStatusRequestAt.get(duid);
		if (last === undefined) return 0;
		const elapsed = now - last;
		if (elapsed < 0) return 0;
		return Math.max(0, MIN_STATUS_REQUEST_GAP_MS - elapsed);
	}

	private stopLocalPollingForDevice(duid: string): void {
		const interval = this.localIntervals.get(duid);
		if (interval !== undefined) {
			clearInterval(interval);
			this.localIntervals.delete(duid);
		}
	}

	private stopConsumablePollingForDevice(duid: string): void {
		const interval = this.consumableIntervals.get(duid);
		if (interval !== undefined) {
			clearInterval(interval);
			this.consumableIntervals.delete(duid);
		}
	}

	/** Cleanup and shutdown. */
	async shutdown(): Promise<void> {
		this.isShutDown = true;
		this.stopPolling();
	}
}
