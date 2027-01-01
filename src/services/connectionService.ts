import type { AnsiLogger } from 'matterbridge/logger';
import type NodePersist from 'node-persist';

import {
	CONNECTION_RETRY_DELAY_MS,
	LOCAL_RECONNECT_MAX_DELAY_MS,
	LOCAL_RECONNECT_MIN_DELAY_MS,
	MAX_CONNECTION_ATTEMPTS,
} from '../constants/index.js';
import { DeviceConnectionError, DeviceError, DeviceInitializationError } from '../errors/index.js';
import type { PlatformConfigManager } from '../platform/platformConfigManager.js';
import { ProtocolVersion } from '../roborockCommunication/enums/index.js';
import { BackoffTimer } from '../roborockCommunication/helper/backoffTimer.js';
import type { LocalProtocolHint } from '../roborockCommunication/local/localClient.js';
import { LocalNetworkUDPClient } from '../roborockCommunication/local/udpClient.js';
import type { Device, NetworkInfoDTO, UserData } from '../roborockCommunication/models/index.js';
import { Protocol, RPC_Request_Segments } from '../roborockCommunication/models/index.js';
import { type AbstractMessageDispatcher } from '../roborockCommunication/protocol/dispatcher/abstractMessageDispatcher.js';
import { MessageDispatcherFactory } from '../roborockCommunication/protocol/dispatcher/dispatcherFactory.js';
import type { Client } from '../roborockCommunication/routing/client.js';
import type { ClientRouter } from '../roborockCommunication/routing/clientRouter.js';
import { SimpleMessageHandler } from '../roborockCommunication/routing/handlers/implementation/simpleMessageHandler.js';
import { B01StatusListener } from '../roborockCommunication/routing/listeners/implementation/b01StatusListener.js';
import { DeviceStatusListener } from '../roborockCommunication/routing/listeners/implementation/deviceStatusListener.js';
import { DisconnectNotificationListener } from '../roborockCommunication/routing/listeners/implementation/disconnectNotificationListener.js';
import { MapInfoListener } from '../roborockCommunication/routing/listeners/implementation/mapInfoListener.js';
import { V1StatusListener } from '../roborockCommunication/routing/listeners/implementation/v1StatusListener.js';
import { type DeviceNotifyCallback, NotifyMessageTypes } from '../types/index.js';
import type { AreaManagementService } from './areaManagementService.js';
import type ClientManager from './clientManager.js';
import { EmailNotificationService } from './emailNotificationService.js';
import type { MessageRoutingService } from './messageRoutingService.js';

const LOCAL_PROTOCOL_KEY_PREFIX = 'localProtocol-';

/** Manages device connections (MQTT and local network). */
export class ConnectionService {
	clientRouter: ClientRouter | undefined;
	ipMap = new Map<string, string>();
	localClientMap = new Map<string, Client>();
	deviceNotify: DeviceNotifyCallback | undefined;
	private udpClient: LocalNetworkUDPClient | undefined;
	/** Vacuums still waiting for a UDP broadcast, keyed by duid. */
	private readonly broadcastTargets = new Map<string, Device>();
	/** Local client currently set up for each vacuum, with the IP it targets. */
	private readonly localAttempts = new Map<string, { ip: string; client: Client }>();
	/** Retry timers for vacuums whose IP was not yet reported by the robot. */
	private readonly ipLookupRetries = new Map<string, BackoffTimer>();
	/** Delay before reopening the shared UDP listener after it failed. */
	private readonly udpReopen = new BackoffTimer(LOCAL_RECONNECT_MIN_DELAY_MS, LOCAL_RECONNECT_MAX_DELAY_MS);
	private emailService: EmailNotificationService | undefined;
	/** Routers that already have the email listener; all vacuums of one account share a router. */
	private notifiedRouters = new WeakSet<ClientRouter>();

	constructor(
		private readonly clientManager: ClientManager,
		private readonly logger: AnsiLogger,
		private readonly messageRoutingService: MessageRoutingService,
		private readonly configManager?: PlatformConfigManager,
		private readonly areaManagementService?: AreaManagementService,
		private readonly requestStatusOnUpdate?: (duid: string) => Promise<void>,
		private readonly persist?: NodePersist.LocalStorage,
	) {}

	private getEmailService(): EmailNotificationService | undefined {
		if (!this.configManager?.isEmailNotificationEnabled) return undefined;
		const settings = this.configManager.emailNotificationSettings;
		if (!settings) return undefined;
		this.emailService ??= new EmailNotificationService(settings, this.logger);
		return this.emailService;
	}

	/** Set callback for device notifications. */
	public setDeviceNotify(callback: DeviceNotifyCallback): void {
		this.deviceNotify = callback;
	}

	/** Wait for connection with retry logic. Returns attempt count. */
	public async waitForConnection(
		checkConnection: () => boolean,
		maxAttempts = MAX_CONNECTION_ATTEMPTS,
		delayMs = CONNECTION_RETRY_DELAY_MS,
	): Promise<number> {
		let attempts = 0;
		while (!checkConnection() && attempts < maxAttempts) {
			await this.sleep(delayMs);
			attempts++;
		}

		if (!checkConnection()) {
			throw new Error(`Connection timeout after ${attempts} attempts`);
		}

		return attempts;
	}

	/**
	 * Initialize the message client for cloud/MQTT communication.
	 * Registers device, sets up message listeners, and waits for connection.
	 */
	public async initializeMessageClient(device: Device, userdata: UserData): Promise<void> {
		if (!this.clientManager) {
			throw new DeviceInitializationError(device.duid, 'ClientManager not initialized');
		}

		try {
			const protocolHint = this.persist ? await this.loadProtocolHint(device.duid, this.persist) : undefined;

			this.clientRouter = this.clientManager.get(userdata);
			if (!this.clientRouter) {
				throw new DeviceInitializationError(device.duid, 'Failed to get ClientRouter from ClientManager');
			}

			this.logger.debug('Initializing message client for device:', device.duid);

			this.clientRouter.registerDevice(device.duid, device.localKey, device.pv, undefined);
			if (protocolHint) this.clientRouter.setLocalProtocolHint(device.duid, protocolHint);
			this.clientRouter.connect();

			// Register email notification listener if enabled (covers both MQTT and local via shared broadcaster)
			const emailService = this.getEmailService();
			if (emailService && !this.notifiedRouters.has(this.clientRouter)) {
				this.notifiedRouters.add(this.clientRouter);
				this.clientRouter.registerConnectionListener(
					// One listener for the shared router: MQTT events are sent as `mqtt-<user>`, local ones as the duid
					new DisconnectNotificationListener(emailService, this.logger, (source) =>
						source.startsWith('mqtt-') ? 'MQTT' : 'Local',
					),
				);
			}

			// Wait for connection
			try {
				await this.waitForConnection(() => (this.clientRouter?.isReady() && this.clientRouter?.isConnected()) ?? false);
				this.logger.debug(`clientRouter.isReady: ${this.clientRouter?.isReady()}`);
				this.logger.debug(`clientRouter.isConnected: ${this.clientRouter?.isConnected()}`);
				device.specs.hasRealTimeConnection = true;
			} catch {
				throw new DeviceConnectionError(device.duid, 'MQTT connection timeout');
			}

			this.logger.debug('clientRouter connected for device:', device.duid);
		} catch (error) {
			this.logger.error('Failed to initialize message client:', error);
			if (error instanceof DeviceError) {
				throw error;
			}
			throw new DeviceInitializationError(device.duid, error instanceof Error ? error.message : String(error));
		}
	}

	/**
	 * Initialize local network client for direct device communication.
	 * Creates message processor, retrieves device IP, and establishes local connection.
	 * Devices with protocol version B01 will skip local connection and use MQTT only.
	 */
	public async initializeMessageClientForLocal(device: Device): Promise<boolean> {
		this.logger.debug('Initializing local network client for device:', device.duid);

		if (!this.clientRouter) {
			this.logger.error('clientRouter not initialized');
			return false;
		}

		if (!this.deviceNotify) {
			this.logger.error('deviceNotify callback not set');
			return false;
		}

		const deviceSpecs = device.specs;
		const messageDispatcher = new MessageDispatcherFactory(this.clientRouter, this.logger).getMessageDispatcher(
			deviceSpecs.protocol,
			deviceSpecs.model,
		);

		this.logger.debug(
			`[ConnectionService] Resolve ${messageDispatcher.dispatcherName} for device: ${device.duid}, protocol: ${deviceSpecs.protocol}, model: ${deviceSpecs.model}`,
		);

		const isB01 = device.pv === ProtocolVersion.B01;

		const deviceStatusListener = new DeviceStatusListener(device.duid, this.logger);
		this.clientRouter.registerMessageListener(deviceStatusListener);

		if (!isB01) {
			const v1StatusListener = new V1StatusListener(
				device.duid,
				this.logger,
				() => void this.refreshDeviceStatus(device.duid, messageDispatcher),
			);
			v1StatusListener.registerHandler(new SimpleMessageHandler(device.duid, this.logger, this.deviceNotify));
			this.clientRouter.registerMessageListener(v1StatusListener);
		} else {
			const b01StatusListener = new B01StatusListener(device.duid, this.logger);
			b01StatusListener.registerHandler(new SimpleMessageHandler(device.duid, this.logger, this.deviceNotify));
			this.clientRouter.registerMessageListener(b01StatusListener);
		}

		if (this.areaManagementService) {
			const deviceNotify = this.deviceNotify;
			const onActiveMapChanged = deviceNotify
				? (mapId: number) => {
						void deviceNotify({
							type: NotifyMessageTypes.ActiveMapChanged,
							data: { duid: device.duid, mapId },
						});
					}
				: undefined;
			const liveMapUpdates = this.configManager?.isLiveMapUpdatesEnabled ?? false;
			const allowV1AreaUpdate = liveMapUpdates || !messageDispatcher.supportsMapQueryResponse;
			const mapInfoListener = new MapInfoListener(
				device.duid,
				device.store.homeData.rooms,
				this.areaManagementService,
				this.logger,
				device.specs.model,
				device.serialNumber,
				onActiveMapChanged,
				device.specs.protocol,
				allowV1AreaUpdate,
				this.areaManagementService.isMultipleMapEnabled(),
				() => this.clientRouter?.getSerializeNonce(),
				(segmentId: number) => this.areaManagementService?.setV1ResolvedSegment(device.duid, segmentId),
			);
			this.clientRouter.registerMessageListener(mapInfoListener);
		}

		// Register message listeners
		this.messageRoutingService.registerMessageDispatcher(device.duid, messageDispatcher);

		// B01 devices use MQTT-only communication
		if (device.pv === ProtocolVersion.B01) {
			this.logger.debug(`Device: ${device.duid} uses B01 protocol, switch to use UDPClient`);

			const networkInfo = this.getNetworkInfoFromDeviceStatus(device);

			if (networkInfo?.ipAddress) {
				this.logger.debug(
					`Device ${device.duid} has network info IP: ${networkInfo.ipAddress}, setting up UDP listener`,
				);
				const success = await this.setupLocalClient(device, networkInfo.ipAddress);
				if (success) {
					return true;
				}

				this.logger
					.error(`Failed to set up local client for device ${device.duid} at IP ${networkInfo.ipAddress} via B01 setup.
            Continuing to listen for broadcasts.`);
			}

			this.watchForBroadcast(device);
			return true;
		}

		// Get device IP address from network info
		let localIp = this.ipMap.get(device.duid);

		if (!localIp) {
			this.logger.debug(`Device ${device.duid} IP not cached, fetching from device`);
			const networkInfo = await messageDispatcher.getNetworkInfo(device.duid);

			if (!networkInfo?.ip) {
				this.logger.warn('Failed to get network info, using MQTT only for device:', device.duid);
				this.scheduleLocalSetupRetry(device, messageDispatcher);
				return false;
			}

			this.logger.debug(
				`Device ${device.duid} is on local network, attempting local connection at IP ${networkInfo.ip}`,
			);
			localIp = networkInfo.ip;
		}

		if (localIp) {
			return await this.setupLocalClient(device, localIp);
		}

		return false;
	}

	/**
	 * Get the current message client instance.
	 * @returns The active ClientRouter or undefined if not initialized
	 */
	getMessageClient(): ClientRouter | undefined {
		return this.clientRouter;
	}

	/**
	 * Shutdown all connections and cleanup resources.
	 */
	async shutdown(): Promise<void> {
		// Stop retries and broadcast handling first, so nothing reconnects while closing
		for (const retry of this.ipLookupRetries.values()) {
			retry.reset();
		}
		this.ipLookupRetries.clear();
		this.broadcastTargets.clear();

		// Disconnect main message client. Cleared first so a running retry sees the shutdown.
		const router = this.clientRouter;
		this.clientRouter = undefined;
		if (router) {
			try {
				await router.disconnect();
			} catch (error) {
				this.logger.error('Error disconnecting message client:', error);
			}
		}

		// Disconnect all local clients
		for (const [duid, client] of this.localClientMap) {
			try {
				this.logger.debug('Disconnecting local client:', duid);
				await client.disconnect();
			} catch (error) {
				this.logger.error(`Error disconnecting local client ${duid}:`, error);
			}
		}

		await this.closeUdpListener();

		// Clear all state
		this.localClientMap.clear();
		this.localAttempts.clear();
		this.ipMap.clear();

		this.deviceNotify = undefined;
		// disconnect() removes the router's listeners, so a later start must register again
		this.notifiedRouters = new WeakSet();
	}

	/**
	 * Sleep for specified milliseconds.
	 * @param ms - Milliseconds to sleep
	 */
	private async sleep(ms: number): Promise<void> {
		return new Promise((resolve) => setTimeout(resolve, ms));
	}

	/** Helper: Read the hello version saved for this vacuum, and return how to save a new one. */
	private async loadProtocolHint(duid: string, persist: NodePersist.LocalStorage): Promise<LocalProtocolHint> {
		const key = `${LOCAL_PROTOCOL_KEY_PREFIX}${duid}`;
		const onError = (action: string, error: unknown): void => {
			this.logger.debug(
				`Could not ${action} the local protocol for ${duid}: ${error instanceof Error ? error.message : String(error)}`,
			);
		};

		let version: string | undefined;
		try {
			version = (await persist.getItem(key)) as string | undefined;
		} catch (error) {
			onError('read', error);
		}

		const write = async (worked: string): Promise<void> => {
			try {
				await persist.setItem(key, worked);
			} catch (error) {
				onError('save', error);
			}
		};
		return { version, save: (worked: string) => void write(worked) };
	}

	/**
	 * Helper: Refresh device status after a robot message, through polling when it is wired.
	 */
	private async refreshDeviceStatus(duid: string, messageDispatcher: AbstractMessageDispatcher): Promise<void> {
		try {
			await (this.requestStatusOnUpdate ? this.requestStatusOnUpdate(duid) : messageDispatcher.getDeviceStatus(duid));
		} catch (error) {
			this.logger.error(`Failed to get device status for ${duid}:`, error);
		}
	}

	/** Helper: Wait for a UDP broadcast from this vacuum, on the one shared listener. */
	private watchForBroadcast(device: Device): void {
		// shutdown() clears the router first; a late caller must not reopen the listener
		if (!this.clientRouter) return;

		this.broadcastTargets.set(device.duid, device);
		this.openUdpListener();
	}

	/** Helper: Open the shared UDP listener if a vacuum still waits for a broadcast. */
	private openUdpListener(): void {
		if (!this.clientRouter || this.udpClient || this.broadcastTargets.size === 0) return;

		const udpClient: LocalNetworkUDPClient = new LocalNetworkUDPClient(this.logger, () =>
			this.onUdpListenerFailed(udpClient),
		);
		udpClient.registerListener({
			onMessage: (duid: string, ip: string): Promise<void> => this.onBroadcast(duid, ip),
		});
		// Set before connect(), which can report a failure at once
		this.udpClient = udpClient;
		udpClient.connect();
	}

	private onUdpListenerFailed(udpClient: LocalNetworkUDPClient): void {
		if (this.udpClient !== udpClient) return;
		this.udpClient = undefined;
		if (!this.clientRouter || this.broadcastTargets.size === 0) return;
		this.udpReopen.schedule(() => this.openUdpListener());
	}

	private async onBroadcast(duid: string, ip: string): Promise<void> {
		this.udpReopen.reset();
		if (!ip) return;
		const device = this.broadcastTargets.get(duid);
		if (!device) return;

		const attempt = this.localAttempts.get(duid);
		if (attempt?.client.isReady()) {
			await this.unwatchBroadcast(duid);
			return;
		}
		// The client for this address is connecting or retrying on its own
		if (attempt?.ip === ip) return;

		this.logger.debug(`Received UDP broadcast from device ${duid} at IP ${ip}`);
		await this.setupLocalClient(device, ip);
	}

	/** Helper: Stop waiting for this vacuum and close the listener when none is left. */
	private async unwatchBroadcast(duid: string): Promise<void> {
		if (!this.broadcastTargets.delete(duid)) return;
		if (this.broadcastTargets.size === 0) {
			await this.closeUdpListener();
		}
	}

	private async closeUdpListener(): Promise<void> {
		this.udpReopen.reset();
		const udpClient = this.udpClient;
		if (!udpClient) return;

		this.udpClient = undefined;
		try {
			await udpClient.disconnect();
		} catch (error) {
			this.logger.error('Error disconnecting UDP client:', error);
		}
	}

	/** Helper: Retry a local setup that failed because the robot did not report its IP. */
	private scheduleLocalSetupRetry(device: Device, messageDispatcher: AbstractMessageDispatcher): void {
		const retry =
			this.ipLookupRetries.get(device.duid) ??
			new BackoffTimer(LOCAL_RECONNECT_MIN_DELAY_MS, LOCAL_RECONNECT_MAX_DELAY_MS);
		this.ipLookupRetries.set(device.duid, retry);
		retry.schedule(() => void this.retryLocalSetup(device, messageDispatcher));
	}

	private async retryLocalSetup(device: Device, messageDispatcher: AbstractMessageDispatcher): Promise<void> {
		const router = this.clientRouter;
		if (!router) return;

		try {
			const networkInfo = await messageDispatcher.getNetworkInfo(device.duid);
			if (this.clientRouter !== router) return;

			if (!networkInfo?.ip) {
				this.scheduleLocalSetupRetry(device, messageDispatcher);
				return;
			}

			this.ipLookupRetries.delete(device.duid);
			await this.setupLocalClient(device, networkInfo.ip);
		} catch (error) {
			this.logger.error(`Failed to retry local setup for device ${device.duid}:`, error);
			if (this.clientRouter === router) {
				this.scheduleLocalSetupRetry(device, messageDispatcher);
			}
		}
	}

	/**
	 * Helper: Set up a local client for the given device and IP.
	 */
	private async setupLocalClient(device: Device, ip: string): Promise<boolean> {
		if (!this.clientRouter) {
			this.logger.error('clientRouter not initialized');
			return false;
		}

		try {
			const localClient = this.clientRouter.registerClient(device.duid, ip);
			if (!localClient) {
				this.logger.error(`Failed to create local client for device ${device.duid} at IP ${ip}`);
				return false;
			}

			this.localAttempts.set(device.duid, { ip, client: localClient });
			localClient.connect();
			await this.waitForConnection(() => localClient.isReady());

			device.specs.hasRealTimeConnection = true;

			this.ipMap.set(device.duid, ip);
			this.localClientMap.set(device.duid, localClient);
			await this.unwatchBroadcast(device.duid);
			this.logger.debug(`Local connection established for device ${device.duid} at ${ip}`);
			return true;
		} catch (error) {
			this.logger.error(`Error setting up local client for device ${device.duid} at IP ${ip}:`, error);
			return false;
		}
	}

	/**
	 * Extract network info from device status.
	 */
	private getNetworkInfoFromDeviceStatus(device: Device): NetworkInfoDTO | undefined {
		const rpcRequest = device.deviceStatus?.[Protocol.rpc_request];
		if (!rpcRequest) return undefined;

		return (rpcRequest as Record<number, unknown>)[RPC_Request_Segments.network_info] as NetworkInfoDTO | undefined;
	}
}
