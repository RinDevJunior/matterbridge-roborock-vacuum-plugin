import { AnsiLogger } from 'matterbridge/logger';

import { ResponseMessage } from '../../models/index.js';
import { AbstractMessageListener } from './abstractMessageListener.js';
import { ResponseBroadcaster } from './responseBroadcaster.js';

export abstract class AbstractResponseBroadcaster implements ResponseBroadcaster {
	public abstract readonly name: string;

	private listeners: AbstractMessageListener[] = [];

	constructor(protected readonly logger: AnsiLogger) {}

	public register(listener: AbstractMessageListener): void {
		this.listeners.push(listener);
	}

	public deregister(listener: AbstractMessageListener): void {
		this.listeners = this.listeners.filter((l) => l !== listener);
	}

	public unregister(): void {
		this.listeners = [];
	}

	public async onMessage(message: ResponseMessage): Promise<void> {
		if (this.shouldIgnore(message)) {
			this.logger.debug(`[${this.name}] Ignoring simple 'ok' response`);
			return;
		}

		const matchedListeners = this.listeners.filter((x) => x.duid === message.duid);
		if (matchedListeners.length === 0) {
			this.logger.warn(`[${this.name}] No listener configurated for ${message.duid}`);
			return;
		}

		this.logger.debug(`[${this.name}] Dispatching message to ${matchedListeners.length} listeners.`);
		for (const listener of matchedListeners) {
			if (listener.requiresBody && message.body === undefined) continue;
			try {
				this.logger.debug(`[${this.name}] Invoking listener: ${listener.name}`);
				await listener.onMessage(message);
			} catch (error) {
				const errMsg = error instanceof Error ? error.message : String(error);
				this.logger.error(`[${this.name}] Error in listener: ${errMsg}`);
			}
		}
	}

	protected shouldIgnore(_message: ResponseMessage): boolean {
		return false;
	}
}
