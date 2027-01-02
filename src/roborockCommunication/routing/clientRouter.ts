import { AnsiLogger } from 'matterbridge/logger';

import { LocalNetworkClient, type LocalProtocolHint } from '../local/localClient.js';
import { MessageContext, RequestMessage, ResponseMessage, UserData } from '../models/index.js';
import { MQTTClient } from '../mqtt/mqttClient.js';
import { AbstractClient } from './abstractClient.js';
import { Client } from './client.js';
import { AbstractConnectionListener } from './listeners/abstractConnectionListener.js';
import { AbstractMessageListener } from './listeners/abstractMessageListener.js';
import { ConnectionBroadcaster } from './listeners/connectionBroadcaster.js';
import { OneShotResponseListener } from './listeners/oneShotResponseListener.js';
import { ResponseBroadcasterFactory } from './listeners/responseBroadcasterFactory.js';

/** Which way a normal request to a vacuum goes right now. */
export type ConnectionRoute = 'local' | 'cloud' | 'none';

export class ClientRouter implements Client {
	protected readonly connectionBroadcaster: ConnectionBroadcaster;
	protected readonly broadcasterFactory: ResponseBroadcasterFactory;

	private readonly context: MessageContext;
	private readonly localClients = new Map<string, AbstractClient>();
	private readonly localProtocolHints = new Map<string, LocalProtocolHint>();
	private mqttClient: MQTTClient;

	public constructor(
		private readonly logger: AnsiLogger,
		userdata: UserData,
	) {
		this.context = new MessageContext(userdata);

		this.broadcasterFactory = new ResponseBroadcasterFactory(this.context, this.logger);
		this.mqttClient = new MQTTClient(logger, this.context, userdata, this.broadcasterFactory);
		this.connectionBroadcaster = new ConnectionBroadcaster(this.logger);
		this.mqttClient.registerConnectionListener(this.connectionBroadcaster);
	}

	public registerDevice(duid: string, localKey: string, pv: string, nonce: number | undefined): void {
		this.context.registerDevice(duid, localKey, pv, nonce);
	}

	public setLocalProtocolHint(duid: string, hint: LocalProtocolHint): void {
		this.localProtocolHints.set(duid, hint);
	}

	public updateNonce(duid: string, nonce: number): void {
		this.context.updateNonce(duid, nonce);
	}

	public getSerializeNonce(): Buffer {
		return this.context.serializeNonce;
	}

	public registerClient(duid: string, ip: string): Client {
		const previous = this.localClients.get(duid);
		if (previous instanceof LocalNetworkClient) {
			previous.dispose().catch((error: unknown) => {
				this.logger.error(
					`[ClientRouter] Failed to close the previous local client for ${duid}: ${error instanceof Error ? error.message : String(error)}`,
				);
			});
		}

		const localClient = new LocalNetworkClient(
			this.logger,
			this.context,
			duid,
			ip,
			this.broadcasterFactory,
			this.localProtocolHints.get(duid),
		);
		localClient.registerConnectionListener(this.connectionBroadcaster);

		this.localClients.set(duid, localClient);
		return localClient;
	}

	public registerConnectionListener(listener: AbstractConnectionListener): void {
		this.connectionBroadcaster.register(listener);
	}

	public registerMessageListener(listener: AbstractMessageListener): void {
		this.broadcasterFactory.register(listener);
	}

	public deregisterMessageListener(listener: AbstractMessageListener): void {
		this.broadcasterFactory.deregister(listener);
	}

	public isConnected(): boolean {
		return this.mqttClient.isConnected();
	}

	public isReady(): boolean {
		return this.mqttClient.isReady();
	}

	public getConnectionRoute(duid: string): ConnectionRoute {
		// Not getLocalClient: it logs on every call while reconnecting
		const localClient = this.localClients.get(duid);
		const isReconnecting = localClient instanceof LocalNetworkClient && localClient.isReconnecting();
		if (localClient?.isReady() && !isReconnecting) return 'local';
		return this.mqttClient.isReady() && this.mqttClient.isConnected() ? 'cloud' : 'none';
	}

	public connect(): void {
		this.mqttClient.connect();

		this.localClients.forEach((client) => {
			client.connect();
		});
	}

	public async disconnect(): Promise<void> {
		await this.mqttClient.disconnect();
		this.connectionBroadcaster.unregister();
		this.broadcasterFactory.unregister();
		this.context.unregisterAllDevices();

		for (const client of this.localClients.values()) {
			await client.disconnect();
		}
	}

	public async send(duid: string, request: RequestMessage): Promise<void> {
		if (request.secure) {
			await this.mqttClient.send(duid, request);
		} else {
			await this.getLocalClient(duid).send(duid, request);
		}
	}

	public async query<T>(
		duid: string,
		request: RequestMessage,
		parseFn: (msg: ResponseMessage) => T | undefined,
		timeoutMs?: number,
	): Promise<T | undefined> {
		const listener = new OneShotResponseListener<T>(duid, parseFn, timeoutMs);
		this.broadcasterFactory.register(listener);
		try {
			await this.send(duid, request);
			return await listener.waitFor();
		} catch (error) {
			this.logger.error(error instanceof Error ? error.message : String(error));
			return undefined;
		} finally {
			this.broadcasterFactory.deregister(listener);
		}
	}

	private getLocalClient(duid: string): Client {
		const localClient = this.localClients.get(duid);
		if (localClient === undefined) {
			return this.mqttClient;
		}
		if (localClient instanceof LocalNetworkClient && localClient.isReconnecting()) {
			this.logger.notice(`[ClientRouter] Local client for ${duid} is reconnecting, falling back to MQTT`);
			return this.mqttClient;
		}
		if (!localClient.isReady()) {
			return this.mqttClient;
		}
		return localClient;
	}
}
