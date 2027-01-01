import { RvcOperationalState } from 'matterbridge/matter/clusters';

import { BURST_POLLING_INTERVAL_MS } from '../constants/index.js';
import type { RoborockMatterbridgePlatform } from '../module.js';

/**
 * Manages burst polling for robot vacuum devices.
 * Polls at a high frequency after a vacuum command is triggered,
 * stopping automatically when the device returns to an idle/docked state.
 */
export class BurstPollingManager {
	private readonly timers = new Map<string, NodeJS.Timeout>();
	private readonly loggedStates = new Map<string, unknown>();

	constructor(private readonly platform: RoborockMatterbridgePlatform) {}

	public startBurstPolling(duid: string): void {
		if (this.timers.has(duid)) return;

		const timer = setInterval(async () => {
			try {
				await this.requestLocalDeviceStatus(duid);
				this.logBurstTick(duid);
				if (this.isDeviceIdle(duid)) {
					this.stopBurstPolling(duid);
				}
			} catch (error) {
				this.platform.log.error(`Burst polling failed: ${error instanceof Error ? error.message : String(error)}`);
			}
		}, BURST_POLLING_INTERVAL_MS);

		this.timers.set(duid, timer);
	}

	public stopBurstPolling(duid: string): void {
		const timer = this.timers.get(duid);
		if (timer !== undefined) {
			this.platform.log.notice(`Stop burst polling for a specific device: ${duid}`);
			clearInterval(timer);
			this.timers.delete(duid);
			this.loggedStates.delete(duid);
		}
	}

	public stopAllBurstPolling(): void {
		for (const duid of this.timers.keys()) {
			this.stopBurstPolling(duid);
		}
	}

	public has(duid: string): boolean {
		return this.timers.has(duid);
	}

	private async requestLocalDeviceStatus(duid: string): Promise<void> {
		const { roborockService } = this.platform;
		if (roborockService === undefined) return;
		await roborockService.requestDeviceStatusOnce(duid);
	}

	private logBurstTick(duid: string): void {
		const state: unknown = this.platform.registry.robotsMap
			.get(duid)
			?.getAttribute(RvcOperationalState.id, 'operationalState');
		const hasChanged = !this.loggedStates.has(duid) || this.loggedStates.get(duid) !== state;
		this.loggedStates.set(duid, state);

		const message = `Burst polling for a specific device: ${duid}`;
		if (hasChanged) {
			this.platform.log.notice(message);
		} else {
			this.platform.log.debug(message);
		}
	}

	private isDeviceIdle(duid: string): boolean {
		const robot = this.platform.registry.robotsMap.get(duid);
		if (!robot) return true;
		const state: RvcOperationalState.OperationalState = robot.getAttribute(RvcOperationalState.id, 'operationalState');
		return (
			state === RvcOperationalState.OperationalState.Docked || state === RvcOperationalState.OperationalState.Charging
		);
	}
}
