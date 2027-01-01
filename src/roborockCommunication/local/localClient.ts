import { Socket } from 'node:net';
import { clearInterval } from 'node:timers';

import { AnsiLogger, debugStringify } from 'matterbridge/logger';

import { LOCAL_RECONNECT_MAX_DELAY_MS, LOCAL_RECONNECT_MIN_DELAY_MS } from '../../constants/timeouts.js';
import { ProtocolVersion } from '../enums/index.js';
import { BackoffTimer } from '../helper/backoffTimer.js';
import { ChunkBuffer } from '../helper/chunkBuffer.js';
import { Sequence } from '../helper/sequence.js';
import { MessageContext, Protocol, RequestMessage, ResponseMessage } from '../models/index.js';
import { AbstractClient } from '../routing/abstractClient.js';
import { HelloResponseListener } from '../routing/listeners/implementation/helloResponseListener.js';
import { ResponseBroadcaster } from '../routing/listeners/responseBroadcaster.js';
import { LocalPingResponseListener } from './localPingResponseListener.js';

/** The hello version that last worked for one vacuum, and how to keep it. */
export interface LocalProtocolHint {
	version: string | undefined;
	save(version: string): void;
}

export class LocalNetworkClient extends AbstractClient {
	protected override clientName = 'LocalNetworkClient';

	private socket: Socket | undefined = undefined;
	private buffer: ChunkBuffer = new ChunkBuffer();
	private messageIdSeq: Sequence;
	private checkConnectionInterval: NodeJS.Timeout | undefined;
	private helloResponseListener: HelloResponseListener;
	private pingResponseListener: LocalPingResponseListener;
	private connected = false;
	private intentionalDisconnect = false;
	private readonly reconnectBackoff = new BackoffTimer(LOCAL_RECONNECT_MIN_DELAY_MS, LOCAL_RECONNECT_MAX_DELAY_MS);
	/** True after listeners were told about the current outage, so retries stay quiet. */
	private outageReported = false;

	constructor(
		logger: AnsiLogger,
		context: MessageContext,
		private readonly duid: string,
		private readonly ip: string,
		responseBroadcaster: ResponseBroadcaster,
		private readonly protocolHint?: LocalProtocolHint,
	) {
		super(logger, context, responseBroadcaster);
		this.messageIdSeq = new Sequence(100000, 999999);

		this.helloResponseListener = new HelloResponseListener(this.duid, logger);
		this.pingResponseListener = new LocalPingResponseListener(this.duid, logger);
		this.responseBroadcaster.register(this.helloResponseListener);
		this.responseBroadcaster.register(this.pingResponseListener);
	}

	public override isReady(): boolean {
		return this.connected;
	}

	public isReconnecting(): boolean {
		return this.intentionalDisconnect;
	}

	public override isConnected(): boolean {
		return !!this.socket && this.socket.readyState === 'open' && !this.socket.destroyed;
	}

	public override connect(): void {
		if (this.socket) {
			return; // Already connected
		}

		this.intentionalDisconnect = false;
		this.reconnectBackoff.cancel();

		const connectMessage = `[LocalNetworkClient] [${this.duid}] Trying to connect to ip: ${this.ip}`;
		if (this.reconnectBackoff.attempts === 0) {
			this.logger.notice(connectMessage);
		} else {
			this.logger.debug(connectMessage);
		}

		super.connect();
		this.buffer.reset();
		this.socket = new Socket();
		const socket = this.socket;

		// Socket event listeners
		socket.on(
			'close',
			this.safeHandler(async (hadError: boolean) => {
				if (this.socket !== socket) return;
				await this.onDisconnect(hadError);
			}),
		);
		socket.on(
			'end',
			this.safeHandler(async () => {
				if (this.socket !== socket) return;
				await this.onEnd();
			}),
		);
		socket.on(
			'error',
			this.safeHandler(async (error: Error) => {
				if (this.socket !== socket) return;
				await this.onError(error);
			}),
		);
		socket.on('connect', this.safeHandler(this.onConnect));
		socket.on(
			'timeout',
			this.safeHandler(async () => {
				if (this.socket !== socket) return;
				await this.onTimeout();
			}),
		);

		// Data event listener
		socket.on('data', this.safeHandler(this.onMessage));
		socket.setTimeout(15000);
		socket.connect(58867, this.ip);
	}

	public override async disconnect(): Promise<void> {
		this.intentionalDisconnect = true;
		this.reconnectBackoff.reset();
		this.outageReported = false;
		this.closeSocket();
		await super.disconnect();
	}

	/** Final close of a client that is being replaced: also removes its message listeners. */
	public async dispose(): Promise<void> {
		this.responseBroadcaster.deregister(this.helloResponseListener);
		this.responseBroadcaster.deregister(this.pingResponseListener);
		await this.disconnect();
	}

	private closeSocket(): void {
		if (this.checkConnectionInterval) {
			clearInterval(this.checkConnectionInterval);
			this.checkConnectionInterval = undefined;
		}

		this.connected = false;

		if (this.socket) {
			this.socket.destroy();
			this.socket = undefined;
		}
	}

	/** Closes a failed connection and schedules the next attempt. */
	private dropConnection(): void {
		this.closeSocket();
		if (!this.intentionalDisconnect) {
			this.reconnectBackoff.schedule(() => this.connect());
		}
	}

	private async reportOutage(message: string): Promise<void> {
		if (this.outageReported || this.intentionalDisconnect) return;
		this.outageReported = true;
		await this.connectionBroadcaster.onDisconnected(this.duid, message);
	}

	protected async sendInternal(duid: string, request: RequestMessage): Promise<void> {
		if (!this.socket || !this.isConnected()) {
			this.logger.error(
				`[LocalNetworkClient] [${this.duid}]: socket is not online, request: ${debugStringify(request)}`,
			);
			return;
		}

		if (!request.isForProtocol(Protocol.hello_request) && !this.connected) {
			this.logger.error(
				`[LocalNetworkClient] [${this.duid}]: socket is not connected, cannot send request, request: ${debugStringify(request)}`,
			);
			return;
		}

		const protocolVersion = request.version ?? this.context.getLocalProtocolVersion(duid);
		const localRequest = request.toLocalRequest(protocolVersion);
		const message = this.serializer.serialize(duid, localRequest);

		this.logger.debug(
			`[LocalNetworkClient] sending message ${message.messageId}, protocol version: ${localRequest.version}, protocol:${Protocol[localRequest.protocol]}, method:${localRequest.method}, secure:${request.secure} to ${duid}`,
		);
		this.socket.write(this.wrapWithLengthData(message.buffer));
		this.logger.debug(`[LocalNetworkClient] sent message ${message.messageId} to ${duid}`);
	}

	private async onConnect(): Promise<void> {
		this.logger.debug(`[LocalNetworkClient]: ${this.duid} connected to ${this.ip}`);
		this.logger.debug(
			`[LocalNetworkClient]: ${this.duid} socket writable: ${this.socket?.writable}, readable: ${this.socket?.readable}`,
		);
		await this.trySendHelloRequest();
	}

	private async onDisconnect(hadError: boolean): Promise<void> {
		if (this.intentionalDisconnect) {
			return;
		}

		this.logger.warn(
			`[LocalNetworkClient] [${this.duid}]: socket disconnected. ${hadError ? 'Is having error' : 'No error detected'}`,
		);

		this.dropConnection();
		await this.reportOutage(`Socket disconnected. Had error: ${hadError}`);
	}

	private async onError(error: Error): Promise<void> {
		if (this.intentionalDisconnect) {
			return;
		}

		const message = `[LocalNetworkClient]: Socket error for ${this.duid}: ${error.message}`;
		if (this.outageReported) {
			this.logger.debug(message);
		} else {
			this.logger.error(message);
		}

		this.dropConnection();
		await this.reportOutage(`Socket error: ${error.message}`);
	}

	private async onTimeout(): Promise<void> {
		this.logger.error(`[LocalNetworkClient]: Socket for ${this.duid} timed out.`);
		if (!this.connected && this.socket) {
			this.dropConnection();
			await this.reportOutage(`Socket timed out for ${this.duid}`);
		}
	}

	private async onEnd(): Promise<void> {
		this.logger.notice(`[LocalNetworkClient]: ${this.duid} socket ended.`);
	}

	private async onMessage(message: Buffer): Promise<void> {
		if (!this.socket) {
			return;
		}

		if (!message || message.length == 0) {
			this.logger.debug('[LocalNetworkClient] received empty message from socket.');
			return;
		}

		try {
			this.buffer.append(message);

			const receivedBuffer = this.buffer.get();
			if (!this.isMessageComplete(receivedBuffer)) {
				return;
			}
			this.buffer.reset();

			let offset = 0;
			while (offset + 4 <= receivedBuffer.length) {
				const segmentLength = receivedBuffer.readUInt32BE(offset);
				try {
					const currentBuffer = receivedBuffer.subarray(offset + 4, offset + segmentLength + 4);
					const response = this.deserializer.deserialize(this.duid, currentBuffer, 'LocalNetworkClient');
					await this.responseBroadcaster.onMessage(response);
				} catch (error) {
					const errMsg = error instanceof Error ? (error.stack ?? error.message) : String(error);
					this.logger.error(`[LocalNetworkClient]: unable to process message with error: ${errMsg}`);
				}
				offset += 4 + segmentLength;
			}
		} catch (error) {
			this.logger.error(
				`[LocalNetworkClient]: read socket buffer error: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`,
			);
		}
	}

	private isMessageComplete(buffer: Buffer): boolean {
		let totalLength = 0;
		let offset = 0;

		while (offset + 4 <= buffer.length) {
			const segmentLength = buffer.readUInt32BE(offset);
			totalLength += 4 + segmentLength;
			offset += 4 + segmentLength;

			if (offset > buffer.length) {
				return false;
			}
		}

		return totalLength <= buffer.length;
	}

	// oxlint-disable-next-line typescript/no-explicit-any
	private safeHandler<T extends (...args: any[]) => Promise<void>>(fn: T): (...args: Parameters<T>) => void {
		return (...args: Parameters<T>) => {
			fn.apply(this, args).catch((error: unknown) => {
				this.logger.error(
					`[LocalNetworkClient]: unhandled error in ${fn.name}: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`,
				);
			});
		};
	}

	private wrapWithLengthData(buffer: Buffer): Buffer {
		const lengthBuffer = Buffer.alloc(4);
		lengthBuffer.writeUInt32BE(buffer.length, 0);
		return Buffer.concat([lengthBuffer, buffer]);
	}

	private async trySendHelloRequest(): Promise<void> {
		const socket = this.socket;
		const versions =
			this.protocolHint?.version === ProtocolVersion.L01
				? [ProtocolVersion.L01, ProtocolVersion.V1]
				: [ProtocolVersion.V1, ProtocolVersion.L01];

		for (const version of versions) {
			if (await this.sendHelloMessage(version)) return;
			// A version that stopped answering must not stay first on the next attempt
			if (!this.intentionalDisconnect && !this.connected && this.protocolHint?.version === version) {
				this.protocolHint.version = undefined;
			}
			if (this.socket !== socket) return;
		}
		this.dropConnection();
		await this.reportOutage(`Hello response not received for ${this.duid}`);
	}

	private async sendHelloMessage(version: ProtocolVersion): Promise<boolean> {
		const request = new RequestMessage({
			version: version,
			protocol: Protocol.hello_request,
			messageId: this.messageIdSeq.next(),
			nonce: this.context.nonce,
		});

		try {
			const responsePromise = this.helloResponseListener.waitFor(version);
			// Promise.all also handles the later timeout rejection when the send fails.
			const [response] = await Promise.all([responsePromise, this.send(this.duid, request)]);
			await this.processHelloResponse(response);
			return true;
		} catch (error) {
			const message = `[LocalNetworkClient]: ${this.duid} failed to receive hello response: ${error}`;
			if (this.reconnectBackoff.attempts === 0) {
				this.logger.error(message);
			} else {
				this.logger.debug(message);
			}
			return false;
		}
	}

	private async processHelloResponse(response: ResponseMessage): Promise<void> {
		this.logger.info(`[LocalNetworkClient]: ${this.duid} received hello response: ${debugStringify(response)}`);

		if (response.header === undefined) {
			this.logger.error(`[LocalNetworkClient]: ${this.duid} hello response missing header.`);
			return;
		}

		this.context.updateNonce(this.duid, response.header.nonce);
		this.context.updateLocalProtocolVersion(this.duid, response.header.version);
		const { version } = response.header;
		if (this.protocolHint && this.protocolHint.version !== version) {
			this.protocolHint.version = version;
			this.protocolHint.save(version);
		}
		this.connected = true;
		if (this.reconnectBackoff.attempts > 0) {
			this.logger.notice(`[LocalNetworkClient]: ${this.duid} local connection restored`);
		}
		this.reconnectBackoff.reset();
		this.outageReported = false;
		this.pingResponseListener.resetLastPingResponse();

		if (this.checkConnectionInterval) {
			clearInterval(this.checkConnectionInterval);
		}
		this.checkConnectionInterval = setInterval(this.checkConnection.bind(this), 5000);
	}

	private checkingConnection = false;

	private async checkConnection(): Promise<void> {
		if (this.checkingConnection) {
			return;
		}
		this.checkingConnection = true;

		try {
			const now = Date.now();

			if (now - this.pingResponseListener.lastPingResponse > 15000) {
				this.logger.warn(
					`[LocalNetworkClient]: There is no local ping response for device ${this.duid} for 15s, closing and retrying`,
				);
				this.dropConnection();
				await this.reportOutage(`No local ping response for ${this.duid}`);
				return;
			}

			await this.sendPingRequest();
		} catch (error) {
			this.logger.error(
				`[LocalNetworkClient]: connection check failed for ${this.duid}: ${error instanceof Error ? error.message : String(error)}`,
			);
		} finally {
			this.checkingConnection = false;
		}
	}

	private async sendPingRequest(): Promise<void> {
		const request = new RequestMessage({
			version: this.context.getLocalProtocolVersion(this.duid),
			protocol: Protocol.ping_request,
			messageId: this.messageIdSeq.next(),
		});
		await this.send(this.duid, request);
	}
}
