import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from 'vitest';

vi.mock('nodemailer', () => ({
	default: {
		createTransport: vi.fn().mockReturnValue({
			sendMail: vi.fn().mockResolvedValue(undefined),
		}),
	},
}));

vi.mock('../../roborockCommunication/local/udpClient.js', () => ({
	LocalNetworkUDPClient: vi.fn(function () {
		return udpStub;
	}),
}));

vi.mock('../../roborockCommunication/routing/listeners/implementation/mapInfoListener.js', () => ({
	MapInfoListener: vi.fn(function () {
		return { name: 'MapInfoListener' };
	}),
}));

import type { AnsiLogger } from 'matterbridge/logger';

import { LOCAL_RECONNECT_MIN_DELAY_MS } from '../../constants/index.js';
import type { PlatformConfigManager } from '../../platform/platformConfigManager.js';
import { ProtocolVersion } from '../../roborockCommunication/enums/protocolVersion.js';
import { LocalNetworkUDPClient } from '../../roborockCommunication/local/udpClient.js';
import {
	Device,
	DeviceModel,
	DeviceSpecs,
	Protocol,
	ResponseMessage,
	RPC_Request_Segments,
} from '../../roborockCommunication/models/index.js';
import type { AbstractMessageDispatcher } from '../../roborockCommunication/protocol/dispatcher/abstractMessageDispatcher.js';
import type { Client } from '../../roborockCommunication/routing/client.js';
import type { ClientRouter } from '../../roborockCommunication/routing/clientRouter.js';
import { MapInfoListener } from '../../roborockCommunication/routing/listeners/implementation/mapInfoListener.js';
import type { AreaManagementService } from '../../services/areaManagementService.js';
import type ClientManager from '../../services/clientManager.js';
import { ConnectionService } from '../../services/connectionService.js';
import type { MessageRoutingService } from '../../services/messageRoutingService.js';
import { type DeviceNotifyCallback, NotifyMessageTypes } from '../../types/index.js';
import { asPartial, asType, makeLocalClientStub, makeLogger, makeMockClientRouter } from '../testUtils.js';

type UdpListener = Parameters<LocalNetworkUDPClient['registerListener']>[0];
type RegisteredListener = Parameters<ClientRouter['registerMessageListener']>[0];

const { udpStub } = vi.hoisted(() => ({
	udpStub: {
		registerListener: vi.fn(),
		connect: vi.fn(),
		disconnect: vi.fn().mockResolvedValue(undefined),
	},
}));

const V1_DUID = 'v1-duid';
const B01_DUID = 'b01-duid';

function createMockClientManager(clientRouter: ClientRouter): ClientManager {
	return asPartial<ClientManager>({ get: vi.fn().mockReturnValue(clientRouter) });
}

function createMockMessageRoutingService(): MessageRoutingService {
	return asPartial<MessageRoutingService>({ registerMessageDispatcher: vi.fn() });
}

function createMockAreaManagementService(): AreaManagementService {
	return asPartial<AreaManagementService>({
		isMultipleMapEnabled: vi.fn().mockReturnValue(true),
		setV1ResolvedSegment: vi.fn(),
	});
}

function createConfigManager(liveMapUpdates: boolean): PlatformConfigManager {
	return asPartial<PlatformConfigManager>({ isLiveMapUpdatesEnabled: liveMapUpdates });
}

function createV1Device(overrides: Partial<Device> = {}): Device {
	return asPartial<Device>({
		duid: V1_DUID,
		localKey: 'local-key',
		pv: ProtocolVersion.V1,
		serialNumber: 'SN1',
		specs: asPartial<DeviceSpecs>({ protocol: ProtocolVersion.V1, model: DeviceModel.S6 }),
		store: asType<Device['store']>({ homeData: { rooms: [] } }),
		...overrides,
	});
}

function createB01Device(overrides: Partial<Device> = {}): Device {
	return asPartial<Device>({
		duid: B01_DUID,
		localKey: 'local-key',
		pv: ProtocolVersion.B01,
		serialNumber: 'SN2',
		specs: asPartial<DeviceSpecs>({ protocol: ProtocolVersion.B01, model: DeviceModel.Q10_S5_PLUS }),
		store: asType<Device['store']>({ homeData: { rooms: [] } }),
		...overrides,
	});
}

describe('ConnectionService local setup', () => {
	let mockLogger: ReturnType<typeof makeLogger>;
	let mockClientRouter: ClientRouter;
	let mockClientManager: ClientManager;
	let mockMessageRoutingService: MessageRoutingService;
	let mockAreaManagementService: AreaManagementService;
	let mockDeviceNotify: Mock<DeviceNotifyCallback>;
	let localClient: ReturnType<typeof makeLocalClientStub>;
	let service: ConnectionService;

	function createService(
		configManager?: PlatformConfigManager,
		requestStatusOnUpdate?: (duid: string) => Promise<void>,
	): ConnectionService {
		return new ConnectionService(
			mockClientManager,
			asType<AnsiLogger>(mockLogger),
			mockMessageRoutingService,
			configManager,
			mockAreaManagementService,
			requestStatusOnUpdate,
		);
	}

	function getRegisteredListener(name: string): RegisteredListener {
		const listener = vi
			.mocked(mockClientRouter.registerMessageListener)
			.mock.calls.map(([registered]) => registered)
			.find((registered) => registered.name === name);
		if (!listener) {
			throw new Error(`Listener ${name} was not registered`);
		}
		return listener;
	}

	beforeEach(() => {
		vi.clearAllMocks();
		mockLogger = makeLogger();
		mockClientRouter = makeMockClientRouter({
			getSerializeNonce: vi.fn().mockReturnValue(Buffer.from('nonce')),
		});
		mockClientManager = createMockClientManager(mockClientRouter);
		mockMessageRoutingService = createMockMessageRoutingService();
		mockAreaManagementService = createMockAreaManagementService();
		mockDeviceNotify = vi.fn<DeviceNotifyCallback>();
		localClient = makeLocalClientStub();
		vi.mocked(mockClientRouter.registerClient).mockReturnValue(asType<Client>(localClient));
		udpStub.disconnect.mockReset();
		udpStub.disconnect.mockResolvedValue(undefined);

		service = createService(createConfigManager(false));
		service.setDeviceNotify(mockDeviceNotify);
		service.clientRouter = mockClientRouter;
	});

	describe('area management wiring', () => {
		it('should construct MapInfoListener with device rooms, area service and V1 flags', async () => {
			const device = createV1Device();

			await service.initializeMessageClientForLocal(device);

			expect(MapInfoListener).toHaveBeenCalledWith(
				V1_DUID,
				device.store.homeData.rooms,
				mockAreaManagementService,
				mockLogger,
				DeviceModel.S6,
				'SN1',
				expect.any(Function),
				ProtocolVersion.V1,
				false,
				true,
				expect.any(Function),
				expect.any(Function),
			);
			expect(mockClientRouter.registerMessageListener).toHaveBeenCalledWith(
				vi.mocked(MapInfoListener).mock.results[0].value,
			);
		});

		it('should notify ActiveMapChanged with duid and mapId when the listener reports a map change', async () => {
			await service.initializeMessageClientForLocal(createV1Device());

			vi.mocked(MapInfoListener).mock.calls[0][6]?.(7);

			expect(mockDeviceNotify).toHaveBeenCalledWith({
				type: NotifyMessageTypes.ActiveMapChanged,
				data: { duid: V1_DUID, mapId: 7 },
			});
		});

		it('should return the client nonce when the listener requests one', async () => {
			await service.initializeMessageClientForLocal(createV1Device());

			const nonce = vi.mocked(MapInfoListener).mock.calls[0][10]?.();

			expect(mockClientRouter.getSerializeNonce).toHaveBeenCalled();
			expect(nonce).toEqual(Buffer.from('nonce'));
		});

		it('should return undefined nonce when the client router has been shut down', async () => {
			await service.initializeMessageClientForLocal(createV1Device());
			service.clientRouter = undefined;

			const nonce = vi.mocked(MapInfoListener).mock.calls[0][10]?.();

			expect(nonce).toBeUndefined();
		});

		it('should forward resolved V1 segment to area management when the listener resolves a room', async () => {
			await service.initializeMessageClientForLocal(createV1Device());

			vi.mocked(MapInfoListener).mock.calls[0][11]?.(42);

			expect(mockAreaManagementService.setV1ResolvedSegment).toHaveBeenCalledWith(V1_DUID, 42);
		});

		it.each([
			{ label: 'V1 device with live map updates disabled', device: 'v1', live: false, expected: false },
			{ label: 'V1 device with live map updates enabled', device: 'v1', live: true, expected: true },
			{ label: 'B01 Q10 device without map query response', device: 'b01', live: false, expected: true },
			{ label: 'V1 device without config manager', device: 'v1', live: undefined, expected: false },
		])('should pass allowV1AreaUpdate=$expected for $label', async ({ device, live, expected }) => {
			service = createService(live === undefined ? undefined : createConfigManager(live));
			service.setDeviceNotify(mockDeviceNotify);
			service.clientRouter = mockClientRouter;

			await service.initializeMessageClientForLocal(device === 'v1' ? createV1Device() : createB01Device());

			expect(vi.mocked(MapInfoListener).mock.calls[0][8]).toBe(expected);
		});
	});

	describe('V1 status listener refresh', () => {
		it('should request device status when V1StatusListener receives additional props', async () => {
			await service.initializeMessageClientForLocal(createV1Device());
			const dispatcher = vi.mocked(mockMessageRoutingService.registerMessageDispatcher).mock.calls[0][1];
			const getDeviceStatusSpy = vi.spyOn(dispatcher, 'getDeviceStatus').mockResolvedValue(undefined);
			const listener = getRegisteredListener('V1StatusListener');

			await listener.onMessage(
				asPartial<ResponseMessage>({
					duid: V1_DUID,
					body: asType<ResponseMessage['body']>({
						get: (protocol: Protocol) => (protocol === Protocol.additional_props ? {} : undefined),
					}),
				}),
			);

			expect(getDeviceStatusSpy).toHaveBeenCalledWith(V1_DUID);
		});

		it('should pass the duid to requestStatusOnUpdate instead of the dispatcher when additional props arrive', async () => {
			// Arrange
			const requestStatusOnUpdate = vi.fn().mockResolvedValue(undefined);
			const serviceWithPolling = createService(undefined, requestStatusOnUpdate);
			serviceWithPolling.setDeviceNotify(mockDeviceNotify);
			serviceWithPolling.clientRouter = mockClientRouter;
			await serviceWithPolling.initializeMessageClientForLocal(createV1Device());
			const dispatcher = vi.mocked(mockMessageRoutingService.registerMessageDispatcher).mock.calls[0][1];
			const getDeviceStatusSpy = vi.spyOn(dispatcher, 'getDeviceStatus').mockResolvedValue(undefined);
			const listener = getRegisteredListener('V1StatusListener');

			// Act
			await listener.onMessage(
				asPartial<ResponseMessage>({
					duid: V1_DUID,
					body: asType<ResponseMessage['body']>({
						get: (protocol: Protocol) => (protocol === Protocol.additional_props ? {} : undefined),
					}),
				}),
			);

			// Assert
			expect(requestStatusOnUpdate).toHaveBeenCalledWith(V1_DUID);
			expect(getDeviceStatusSpy).not.toHaveBeenCalled();
		});

		it('should log the error when the requestStatusOnUpdate refresh rejects', async () => {
			// Arrange
			const error = new Error('refresh failed');
			const requestStatusOnUpdate = vi.fn().mockRejectedValue(error);
			const serviceWithPolling = createService(undefined, requestStatusOnUpdate);
			serviceWithPolling.setDeviceNotify(mockDeviceNotify);
			serviceWithPolling.clientRouter = mockClientRouter;
			await serviceWithPolling.initializeMessageClientForLocal(createV1Device());
			const listener = getRegisteredListener('V1StatusListener');

			// Act
			await listener.onMessage(
				asPartial<ResponseMessage>({
					duid: V1_DUID,
					body: asType<ResponseMessage['body']>({
						get: (protocol: Protocol) => (protocol === Protocol.additional_props ? {} : undefined),
					}),
				}),
			);
			await new Promise<void>((resolve) => setTimeout(resolve, 0));

			// Assert
			expect(mockLogger.error).toHaveBeenCalledWith(`Failed to get device status for ${V1_DUID}:`, error);
		});
	});

	describe('B01 UDP and local setup', () => {
		it('should connect local client using network info from device status when IP is present', async () => {
			const device = createB01Device({
				deviceStatus: {
					[Protocol.rpc_request]: {
						[RPC_Request_Segments.network_info]: { ipAddress: '10.0.0.5' },
					},
				},
			});

			const result = await service.initializeMessageClientForLocal(device);

			expect(result).toBe(true);
			expect(mockClientRouter.registerClient).toHaveBeenCalledWith(B01_DUID, '10.0.0.5');
			expect(service.ipMap.get(B01_DUID)).toBe('10.0.0.5');
			expect(service.localClientMap.has(B01_DUID)).toBe(true);
			expect(udpStub.connect).not.toHaveBeenCalled();
		});

		it.each([
			{ label: 'deviceStatus is undefined', deviceStatus: undefined },
			{ label: 'deviceStatus is empty', deviceStatus: {} },
		])('should fall back to UDP broadcast listening when $label', async ({ deviceStatus }) => {
			const device = createB01Device({ deviceStatus });

			const result = await service.initializeMessageClientForLocal(device);

			expect(result).toBe(true);
			expect(udpStub.registerListener).toHaveBeenCalledTimes(1);
			expect(udpStub.connect).toHaveBeenCalledTimes(1);
		});

		it('should set up local client when a UDP broadcast is received', async () => {
			await service.initializeMessageClientForLocal(createB01Device());
			const udpListener = vi.mocked(udpStub.registerListener).mock.calls[0][0] as UdpListener;

			await udpListener.onMessage(B01_DUID, '10.0.0.9');

			expect(mockLogger.debug).toHaveBeenCalledWith(`Received UDP broadcast from device ${B01_DUID} at IP 10.0.0.9`);
			expect(mockClientRouter.registerClient).toHaveBeenCalledWith(B01_DUID, '10.0.0.9');
			expect(service.ipMap.get(B01_DUID)).toBe('10.0.0.9');
		});

		it('should skip local setup without logging an error when a UDP broadcast arrives after shutdown', async () => {
			await service.initializeMessageClientForLocal(createB01Device());
			const udpListener = vi.mocked(udpStub.registerListener).mock.calls[0][0] as UdpListener;
			await service.shutdown();

			await udpListener.onMessage(B01_DUID, '10.0.0.9');

			expect(mockLogger.error).not.toHaveBeenCalled();
			expect(mockClientRouter.registerClient).not.toHaveBeenCalled();
		});
	});

	describe('B01 broadcast handling', () => {
		function getUdpListener(): UdpListener {
			return vi.mocked(udpStub.registerListener).mock.calls[0][0] as UdpListener;
		}

		it('should ignore a broadcast from a duid that is not waiting when no client is created', async () => {
			await service.initializeMessageClientForLocal(createB01Device());

			await getUdpListener().onMessage('unknown-duid', '10.0.0.9');

			expect(mockClientRouter.registerClient).not.toHaveBeenCalled();
		});

		it('should connect the first waiting vacuum and keep the listener open until the second connects', async () => {
			// Arrange
			await service.initializeMessageClientForLocal(createB01Device());
			await service.initializeMessageClientForLocal(createB01Device({ duid: 'b01-duid-2' }));
			const udpListener = getUdpListener();

			// Act
			await udpListener.onMessage(B01_DUID, '10.0.0.9');

			// Assert
			expect(service.localClientMap.has(B01_DUID)).toBe(true);
			expect(udpStub.disconnect).not.toHaveBeenCalled();

			// Act
			await udpListener.onMessage('b01-duid-2', '10.0.0.10');

			// Assert
			expect(service.localClientMap.has('b01-duid-2')).toBe(true);
			expect(udpStub.disconnect).toHaveBeenCalledTimes(1);
		});

		it('should ignore a broadcast for a vacuum whose client is already connected', async () => {
			// Arrange
			await service.initializeMessageClientForLocal(createB01Device());
			const udpListener = getUdpListener();
			await udpListener.onMessage(B01_DUID, '10.0.0.9');

			// Act
			await udpListener.onMessage(B01_DUID, '10.0.0.9');

			// Assert
			expect(mockClientRouter.registerClient).toHaveBeenCalledTimes(1);
		});

		it('should set up the vacuum from a later broadcast when the network-status client failed and became ready', async () => {
			vi.useFakeTimers();
			try {
				// Arrange
				vi.mocked(localClient.isReady).mockReturnValue(false);
				const device = createB01Device({
					deviceStatus: {
						[Protocol.rpc_request]: {
							[RPC_Request_Segments.network_info]: { ipAddress: '10.0.0.5' },
						},
					},
				});
				const init = service.initializeMessageClientForLocal(device);
				await vi.runAllTimersAsync();
				await expect(init).resolves.toBe(true);
				expect(udpStub.connect).toHaveBeenCalledTimes(1);

				// Act
				vi.mocked(localClient.isReady).mockReturnValue(true);
				await getUdpListener().onMessage(B01_DUID, '10.0.0.5');

				// Assert
				expect(mockClientRouter.registerClient).toHaveBeenCalledTimes(1);
				expect(udpStub.disconnect).toHaveBeenCalledTimes(1);
			} finally {
				vi.useRealTimers();
			}
		});

		it('should ignore a broadcast with an empty ip', async () => {
			// Arrange
			await service.initializeMessageClientForLocal(createB01Device());

			// Act
			await getUdpListener().onMessage(B01_DUID, '');

			// Assert
			expect(mockClientRouter.registerClient).not.toHaveBeenCalled();
			expect(service.localClientMap.has(B01_DUID)).toBe(false);
		});

		it('should not open the UDP listener when shutdown happens during B01 local setup', async () => {
			vi.useFakeTimers();
			try {
				// Arrange
				vi.mocked(localClient.isReady).mockReturnValue(false);
				const device = createB01Device({
					deviceStatus: {
						[Protocol.rpc_request]: {
							[RPC_Request_Segments.network_info]: { ipAddress: '10.0.0.5' },
						},
					},
				});
				let settled = false;
				const init = service.initializeMessageClientForLocal(device).finally(() => {
					settled = true;
				});

				// Act
				await service.shutdown();
				// Run timers in a loop: the wait's sleep timer is registered only after a few microtasks
				for (let i = 0; i < 50 && !settled; i++) {
					await vi.runAllTimersAsync();
				}
				await init;

				// Assert
				expect(udpStub.registerListener).not.toHaveBeenCalled();
				expect(udpStub.connect).not.toHaveBeenCalled();
			} finally {
				vi.useRealTimers();
			}
		});
	});

	describe('B01 broadcast while the client is not ready', () => {
		beforeEach(() => {
			vi.useFakeTimers();
			vi.mocked(localClient.isReady).mockReturnValue(false);
		});

		afterEach(() => {
			vi.useRealTimers();
		});

		it('should set up the client once when the same IP is broadcast again while it is not ready', async () => {
			// Arrange
			await service.initializeMessageClientForLocal(createB01Device());
			const udpListener = vi.mocked(udpStub.registerListener).mock.calls[0][0] as UdpListener;

			// Act
			const first = udpListener.onMessage(B01_DUID, '10.0.0.9');
			const second = udpListener.onMessage(B01_DUID, '10.0.0.9');
			await vi.runAllTimersAsync();
			await Promise.all([first, second]);

			// Assert
			expect(mockClientRouter.registerClient).toHaveBeenCalledTimes(1);
		});

		it('should set up the client again when a different IP is broadcast while it is not ready', async () => {
			// Arrange
			await service.initializeMessageClientForLocal(createB01Device());
			const udpListener = vi.mocked(udpStub.registerListener).mock.calls[0][0] as UdpListener;

			// Act
			const first = udpListener.onMessage(B01_DUID, '10.0.0.9');
			const second = udpListener.onMessage(B01_DUID, '10.0.0.10');
			await vi.runAllTimersAsync();
			await Promise.all([first, second]);

			// Assert
			expect(mockClientRouter.registerClient).toHaveBeenCalledTimes(2);
			expect(mockClientRouter.registerClient).toHaveBeenLastCalledWith(B01_DUID, '10.0.0.10');
		});
	});

	describe('V1 IP lookup retry and shutdown', () => {
		beforeEach(() => {
			vi.useFakeTimers();
		});

		afterEach(() => {
			vi.useRealTimers();
		});

		it('should return false and retry the network info lookup after 5 s when no IP is reported', async () => {
			// Arrange
			mockClientRouter.query = vi.fn().mockResolvedValue(undefined);

			// Act
			const result = await service.initializeMessageClientForLocal(createV1Device());
			await vi.advanceTimersByTimeAsync(5000);

			// Assert
			expect(result).toBe(false);
			expect(mockClientRouter.query).toHaveBeenCalledTimes(2);
		});

		it('should connect and stop retrying when the retry returns an IP', async () => {
			// Arrange
			mockClientRouter.query = vi.fn().mockResolvedValueOnce(undefined).mockResolvedValueOnce({ ip: '192.168.1.7' });
			await service.initializeMessageClientForLocal(createV1Device());

			// Act
			await vi.advanceTimersByTimeAsync(5000);
			await vi.advanceTimersByTimeAsync(60 * 60 * 1000);

			// Assert
			expect(mockClientRouter.registerClient).toHaveBeenCalledWith(V1_DUID, '192.168.1.7');
			expect(mockClientRouter.query).toHaveBeenCalledTimes(2);
		});

		it('should wait 10 s before the next lookup when the robot still reports no IP', async () => {
			// Arrange
			mockClientRouter.query = vi.fn().mockResolvedValue(undefined);
			await service.initializeMessageClientForLocal(createV1Device());
			await vi.advanceTimersByTimeAsync(5000);

			// Act
			await vi.advanceTimersByTimeAsync(9999);
			const beforeNextLookup = vi.mocked(mockClientRouter.query).mock.calls.length;
			await vi.advanceTimersByTimeAsync(1);

			// Assert
			expect(beforeNextLookup).toBe(2);
			expect(mockClientRouter.query).toHaveBeenCalledTimes(3);
		});

		it('should not query again after shutdown when a lookup retry is pending', async () => {
			// Arrange
			mockClientRouter.query = vi.fn().mockResolvedValue(undefined);
			await service.initializeMessageClientForLocal(createV1Device());

			// Act
			await service.shutdown();
			await vi.advanceTimersByTimeAsync(10 * 60 * 1000);

			// Assert
			expect(mockClientRouter.query).toHaveBeenCalledTimes(1);
			expect(vi.getTimerCount()).toBe(0);
		});

		it('should not register a client or schedule a retry when shutdown happens while a lookup is in flight', async () => {
			// Arrange
			let resolveLookup: (value: { ip: string } | undefined) => void = () => undefined;
			mockClientRouter.query = vi
				.fn()
				.mockResolvedValueOnce(undefined)
				.mockReturnValueOnce(
					new Promise<{ ip: string } | undefined>((resolve) => {
						resolveLookup = resolve;
					}),
				);
			await service.initializeMessageClientForLocal(createV1Device());
			await vi.advanceTimersByTimeAsync(5000);
			expect(mockClientRouter.query).toHaveBeenCalledTimes(2);

			// Act
			await service.shutdown();
			resolveLookup({ ip: '192.168.1.7' });
			await vi.advanceTimersByTimeAsync(10 * 60 * 1000);

			// Assert
			expect(mockClientRouter.registerClient).not.toHaveBeenCalled();
			expect(mockClientRouter.query).toHaveBeenCalledTimes(2);
			expect(vi.getTimerCount()).toBe(0);
		});
	});

	describe('B01 UDP client lifecycle', () => {
		it('should store the UDP client and connect it when no IP is known', async () => {
			// Arrange
			const device = createB01Device();

			// Act
			const result = await service.initializeMessageClientForLocal(device);

			// Assert
			expect(result).toBe(true);
			expect(udpStub.connect).toHaveBeenCalledTimes(1);
		});

		it('should not create a UDP client when local setup succeeds with a known IP', async () => {
			// Arrange
			const device = createB01Device({
				deviceStatus: {
					[Protocol.rpc_request]: {
						[RPC_Request_Segments.network_info]: { ipAddress: '10.0.0.5' },
					},
				},
			});

			// Act
			const result = await service.initializeMessageClientForLocal(device);

			// Assert
			expect(result).toBe(true);
			expect(LocalNetworkUDPClient).not.toHaveBeenCalled();
			expect(udpStub.connect).not.toHaveBeenCalled();
		});

		it('should disconnect the stored UDP client when shutdown is called', async () => {
			// Arrange
			await service.initializeMessageClientForLocal(createB01Device());

			// Act
			await service.shutdown();

			// Assert
			expect(udpStub.disconnect).toHaveBeenCalledTimes(1);
		});

		it('should keep one UDP client and not disconnect it when the same B01 device is re-initialized', async () => {
			// Arrange
			await service.initializeMessageClientForLocal(createB01Device());

			// Act
			await service.initializeMessageClientForLocal(createB01Device());

			// Assert
			expect(LocalNetworkUDPClient).toHaveBeenCalledTimes(1);
			expect(udpStub.connect).toHaveBeenCalledTimes(1);
			expect(udpStub.disconnect).not.toHaveBeenCalled();
		});

		it.each([
			{
				label: 'rejects',
				arrange: (): void => {
					udpStub.disconnect.mockRejectedValueOnce(new Error('socket closed'));
				},
			},
			{
				label: 'throws synchronously',
				arrange: (): void => {
					udpStub.disconnect.mockImplementationOnce(() => {
						throw new Error('socket closed');
					});
				},
			},
		])('should log and continue shutdown when UDP disconnect $label', async ({ arrange }) => {
			// Arrange
			await service.initializeMessageClientForLocal(createB01Device());
			service.ipMap.set(V1_DUID, '192.168.1.5');
			await service.initializeMessageClientForLocal(createV1Device());
			arrange();

			// Act
			await expect(service.shutdown()).resolves.toBeUndefined();

			// Assert
			expect(mockLogger.error).toHaveBeenCalledWith('Error disconnecting UDP client:', expect.any(Error));
			expect(localClient.disconnect).toHaveBeenCalledTimes(1);
		});

		it('should create one UDP client for two B01 devices and disconnect it once on shutdown', async () => {
			// Arrange
			await service.initializeMessageClientForLocal(createB01Device());
			await service.initializeMessageClientForLocal(createB01Device({ duid: 'b01-duid-2' }));
			expect(LocalNetworkUDPClient).toHaveBeenCalledTimes(1);
			expect(udpStub.connect).toHaveBeenCalledTimes(1);

			// Act
			await service.shutdown();

			// Assert
			expect(udpStub.disconnect).toHaveBeenCalledTimes(1);
		});

		it('should not create a UDP client or disconnect UDP for a V1 device', async () => {
			// Arrange
			service.ipMap.set(V1_DUID, '192.168.1.5');

			// Act
			await service.initializeMessageClientForLocal(createV1Device());
			await service.shutdown();

			// Assert
			expect(LocalNetworkUDPClient).not.toHaveBeenCalled();
			expect(udpStub.disconnect).not.toHaveBeenCalled();
		});
	});

	describe('V1 cached and fetched IP', () => {
		it('should use cached IP without fetching network info when IP is already known', async () => {
			service.ipMap.set(V1_DUID, '192.168.1.5');

			const result = await service.initializeMessageClientForLocal(createV1Device());

			expect(result).toBe(true);
			expect(mockClientRouter.registerClient).toHaveBeenCalledWith(V1_DUID, '192.168.1.5');
			expect(mockClientRouter.query).not.toHaveBeenCalled();
		});

		it('should fetch network info and connect when IP is not cached', async () => {
			mockClientRouter.query = vi.fn().mockResolvedValue({ ip: '192.168.1.7' });

			const result = await service.initializeMessageClientForLocal(createV1Device());

			expect(result).toBe(true);
			expect(mockClientRouter.registerClient).toHaveBeenCalledWith(V1_DUID, '192.168.1.7');
			expect(service.ipMap.get(V1_DUID)).toBe('192.168.1.7');
			expect(mockLogger.debug).toHaveBeenCalledWith(
				expect.stringContaining('attempting local connection at IP 192.168.1.7'),
			);
		});
	});

	describe('V1 IP lookup retry failures', () => {
		beforeEach(() => {
			vi.useFakeTimers();
		});

		afterEach(() => {
			vi.useRealTimers();
		});

		function createDispatcher(getNetworkInfo: () => Promise<undefined>): AbstractMessageDispatcher {
			return asPartial<AbstractMessageDispatcher>({ getNetworkInfo: vi.fn(getNetworkInfo) });
		}

		it('should not query the robot when the router is already gone', async () => {
			// Arrange
			const dispatcher = createDispatcher(async () => undefined);
			service.clientRouter = undefined;
			// Act
			await service['retryLocalSetup'](createV1Device(), dispatcher);
			// Assert
			expect(dispatcher.getNetworkInfo).not.toHaveBeenCalled();
			expect(vi.getTimerCount()).toBe(0);
		});

		it('should log and schedule another retry when the lookup rejects', async () => {
			// Arrange
			const dispatcher = createDispatcher(() => Promise.reject(new Error('lookup failed')));
			// Act
			await service['retryLocalSetup'](createV1Device(), dispatcher);
			// Assert
			expect(mockLogger.error).toHaveBeenCalledWith(
				`Failed to retry local setup for device ${V1_DUID}:`,
				expect.any(Error),
			);
			expect(vi.getTimerCount()).toBe(1);
		});

		it('should not schedule a retry when the lookup rejects after the router is gone', async () => {
			// Arrange
			const dispatcher = createDispatcher(() => {
				service.clientRouter = undefined;
				return Promise.reject(new Error('lookup failed'));
			});
			// Act
			await service['retryLocalSetup'](createV1Device(), dispatcher);
			// Assert
			expect(vi.getTimerCount()).toBe(0);
		});
	});

	describe('UDP listener failure', () => {
		beforeEach(() => {
			vi.useFakeTimers();
		});

		afterEach(() => {
			vi.useRealTimers();
		});

		function failUdpClient(index: number): void {
			vi.mocked(LocalNetworkUDPClient).mock.calls[index]?.[1]?.();
		}

		it('should open a new UDP client after the delay and set up from its broadcast', async () => {
			// Arrange
			await service.initializeMessageClientForLocal(createB01Device());
			// Act
			failUdpClient(0);
			await vi.advanceTimersByTimeAsync(LOCAL_RECONNECT_MIN_DELAY_MS - 1);
			const before = vi.mocked(LocalNetworkUDPClient).mock.calls.length;
			await vi.advanceTimersByTimeAsync(1);
			const udpListener = vi.mocked(udpStub.registerListener).mock.calls[1]?.[0] as UdpListener;
			await udpListener.onMessage(B01_DUID, '10.0.0.9');
			// Assert
			expect(before).toBe(1);
			expect(udpStub.connect).toHaveBeenCalledTimes(2);
			expect(mockClientRouter.registerClient).toHaveBeenCalledWith(B01_DUID, '10.0.0.9');
		});

		it('should retry when connect() reports a failure at once', async () => {
			// Arrange
			udpStub.connect.mockImplementationOnce(() => failUdpClient(0));
			// Act
			await service.initializeMessageClientForLocal(createB01Device());
			await vi.advanceTimersByTimeAsync(LOCAL_RECONNECT_MIN_DELAY_MS);
			// Assert
			expect(LocalNetworkUDPClient).toHaveBeenCalledTimes(2);
		});

		it('should not open a new UDP client when shutdown follows the failure', async () => {
			// Arrange
			await service.initializeMessageClientForLocal(createB01Device());
			failUdpClient(0);
			// Act
			await service.shutdown();
			await vi.advanceTimersByTimeAsync(60 * 60 * 1000);
			// Assert
			expect(LocalNetworkUDPClient).toHaveBeenCalledTimes(1);
		});

		it('should not schedule a retry when the failure arrives after the router is gone', async () => {
			// Arrange
			await service.initializeMessageClientForLocal(createB01Device());
			service.clientRouter = undefined;
			// Act
			failUdpClient(0);
			// Assert
			expect(vi.getTimerCount()).toBe(0);
		});

		it('should ignore a failure reported by an already replaced client', async () => {
			// Arrange
			// The mock returns one shared stub, so the first client needs its own object
			vi.mocked(LocalNetworkUDPClient).mockImplementationOnce(function () {
				return asPartial<LocalNetworkUDPClient>({ registerListener: vi.fn(), connect: vi.fn() });
			});
			await service.initializeMessageClientForLocal(createB01Device());
			failUdpClient(0);
			await vi.advanceTimersByTimeAsync(LOCAL_RECONNECT_MIN_DELAY_MS);
			// Act
			failUdpClient(0);
			await vi.advanceTimersByTimeAsync(60 * 60 * 1000);
			// Assert
			expect(LocalNetworkUDPClient).toHaveBeenCalledTimes(2);
		});

		it('should not open a UDP client when no vacuum waits for a broadcast', () => {
			// Act
			service['openUdpListener']();
			// Assert
			expect(LocalNetworkUDPClient).not.toHaveBeenCalled();
		});
	});
});
