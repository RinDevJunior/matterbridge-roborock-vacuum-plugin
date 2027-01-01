import { AnsiLogger } from 'matterbridge/logger';

import { CONNECTION_RETRY_DELAY_MS, MAX_CONNECTION_ATTEMPTS } from '../constants/index.js';
import { DeviceConnectionError, DeviceError, DeviceInitializationError } from '../errors/index.js';
import { PlatformConfigManager } from '../platform/platformConfigManager.js';
import { ProtocolVersion } from '../roborockCommunication/enums/index.js';
import { LocalNetworkUDPClient } from '../roborockCommunication/local/udpClient.js';
import {
	Device,
	NetworkInfoDTO,
	Protocol,
	RPC_Request_Segments,
	UserData,
} from '../roborockCommunication/models/index.js';
import { type AbstractMessageDispatcher } from '../roborockCommunication/protocol/dispatcher/abstractMessageDispatcher.js';
import { MessageDispatcherFactory } from '../roborockCommunication/protocol/dispatcher/dispatcherFactory.js';
import { Client } from '../roborockCommunication/routing/client.js';
import { ClientRouter } from '../roborockCommunication/routing/clientRouter.js';
import { SimpleMessageHandler } from '../roborockCommunication/routing/handlers/implementation/simpleMessageHandler.js';
import { B01StatusListener } from '../roborockCommunication/routing/listeners/implementation/b01StatusListener.js';
import { DeviceStatusListener } from '../roborockCommunication/routing/listeners/implementation/deviceStatusListener.js';
import { DisconnectNotificationListener } from '../roborockCommunication/routing/listeners/implementation/disconnectNotificationListener.js';
import { MapInfoListener } from '../roborockCommunication/routing/listeners/implementation/mapInfoListener.js';
import { V1StatusListener } from '../roborockCommunication/routing/listeners/implementation/v1StatusListener.js';
import { type DeviceNotifyCallback, NotifyMessageTypes } from '../types/index.js';
import { AreaManagementService } from './areaManagementService.js';
import ClientManager from './clientManager.js';
import { EmailNotificationService } from './emailNotificationService.js';
import { MessageRoutingService } from './messageRoutingService.js';

/** Manages device connections (MQTT and local network). */
export class ConnectionService {
	clientRouter: ClientRouter | undefined;
	ipMap = new Map<string, string>();
	localClientMap = new Map<string, Client>();
	udpClientMap = new Map<string, LocalNetworkUDPClient>();
	deviceNotify: DeviceNotifyCallback | undefined;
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
			this.clientRouter = this.clientManager.get(userdata);
			if (!this.clientRouter) {
				throw new DeviceInitializationError(device.duid, 'Failed to get ClientRouter from ClientManager');
			}

			this.logger.debug('Initializing message client for device:', device.duid);

			this.clientRouter.registerDevice(device.duid, device.localKey, device.pv, undefined);
			this.clientRouter.connect();

			// Register email notification listener if enabled (covers both MQTT and local via shared broadcaster)
			const emailService = this.getEmailService();
			if (emailService && !this.notifiedRouters.has(this.clientRouter)) {
				this.notifiedRouters.add(this.clientRouter);
				this.clientRouter.registerConnectionListener(
					new DisconnectNotificationListener(emailService, this.logger, 'MQTT'),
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
			await this.closeUdpClient(device.duid);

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

			const localNetworkUDPClient = new LocalNetworkUDPClient(this.logger);
			this.udpClientMap.set(device.duid, localNetworkUDPClient);

			localNetworkUDPClient.registerListener({
				onMessage: async (duid: string, ip: string): Promise<void> => {
					this.logger.debug(`Received UDP broadcast from device ${duid} at IP ${ip}`);
					await this.setupLocalClient(device, ip);
				},
			});

			localNetworkUDPClient.connect();
			return true;
		}

		// Get device IP address from network info
		let localIp = this.ipMap.get(device.duid);

		if (!localIp) {
			this.logger.debug(`Device ${device.duid} IP not cached, fetching from device`);
			const networkInfo = await messageDispatcher.getNetworkInfo(device.duid);

			if (!networkInfo?.ip) {
				this.logger.warn('Failed to get network info, using MQTT only for device:', device.duid);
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
		// Disconnect main message client
		if (this.clientRouter) {
			try {
				await this.clientRouter.disconnect();
			} catch (error) {
				this.logger.error('Error disconnecting message client:', error);
			}
			this.clientRouter = undefined;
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

		// Close all B01 UDP clients
		for (const duid of [...this.udpClientMap.keys()]) {
			await this.closeUdpClient(duid);
		}

		// Clear all state
		this.localClientMap.clear();
		this.udpClientMap.clear();
		this.ipMap.clear();

		this.clientRouter = undefined;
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

	/**
	 * Helper: Disconnect and forget the B01 UDP client for the given device, if any.
	 * Removes the entry before disconnecting so a failed disconnect cannot leave a stale reference.
	 */
	private async closeUdpClient(duid: string): Promise<void> {
		const client = this.udpClientMap.get(duid);
		if (!client) return;

		this.udpClientMap.delete(duid);
		try {
			await client.disconnect();
		} catch (error) {
			this.logger.error(`Error disconnecting UDP client ${duid}:`, error);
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

			localClient.connect();
			await this.waitForConnection(() => localClient.isReady());

			device.specs.hasRealTimeConnection = true;

			this.ipMap.set(device.duid, ip);
			this.localClientMap.set(device.duid, localClient);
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
