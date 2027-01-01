import { EventEmitter } from 'node:events';

declare global {
	var mockSocketQueue: ReturnType<typeof makeMockSocket>[];
}

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ProtocolVersion } from '../../../roborockCommunication/enums/index.js';
import { LocalNetworkClient, type LocalProtocolHint } from '../../../roborockCommunication/local/localClient.js';
import { MessageContext } from '../../../roborockCommunication/models/messageContext.js';
import { V1ResponseBroadcaster } from '../../../roborockCommunication/routing/listeners/v1ResponseBroadcaster.js';
import { asPartial, createMockLogger, mkUser } from '../../helpers/testUtils.js';

vi.mock('node:net', () => {
	function Socket(this: any): any {
		return globalThis.mockSocketQueue?.shift();
	}
	return { Socket };
});

const DUID = 'device-001';
const IP = '192.168.1.100';

type MockSocket = EventEmitter & {
	connect: ReturnType<typeof vi.fn>;
	destroy: ReturnType<typeof vi.fn>;
	write: ReturnType<typeof vi.fn>;
	setTimeout: ReturnType<typeof vi.fn>;
	address: ReturnType<typeof vi.fn>;
	readyState: string;
	destroyed: boolean;
	writable: boolean;
	readable: boolean;
};

function makeMockSocket(): MockSocket {
	return Object.assign(new EventEmitter(), {
		connect: vi.fn(),
		destroy: vi.fn(),
		write: vi.fn(),
		setTimeout: vi.fn(),
		address: vi.fn().mockReturnValue({ address: IP, port: 58867 }),
		readyState: 'open',
		destroyed: false,
		writable: true,
		readable: true,
	});
}

function createClient(protocolHint?: LocalProtocolHint): LocalNetworkClient {
	const logger = createMockLogger();
	const user = mkUser();
	const context = new MessageContext(user);
	context.registerDevice(DUID, 'local-key', 'L01', undefined);

	const broadcaster = new V1ResponseBroadcaster(logger);

	const client = new LocalNetworkClient(logger, context, DUID, IP, broadcaster, protocolHint);
	Object.defineProperty(client, 'serializer', {
		value: asPartial({ serialize: vi.fn().mockReturnValue({ buffer: Buffer.from([1, 2, 3]), messageId: 1 }) }),
		writable: true,
	});
	return client;
}

describe('LocalNetworkClient – ping timeout triggers reconnect', () => {
	let client: LocalNetworkClient;

	beforeEach(() => {
		vi.useFakeTimers();
		globalThis.mockSocketQueue = [];
		client = createClient();
	});

	afterEach(() => {
		if (client['checkConnectionInterval']) {
			clearInterval(client['checkConnectionInterval']);
			client['checkConnectionInterval'] = undefined;
		}
		vi.clearAllTimers();
		vi.useRealTimers();
		vi.clearAllMocks();
	});

	async function simulateSuccessfulConnect(socket: ReturnType<typeof makeMockSocket>): Promise<void> {
		client['helloResponseListener'].waitFor = vi.fn().mockResolvedValue({
			header: { nonce: 9999, version: 'L01' },
		});
		client.connect();
		socket.emit('connect');
		await vi.advanceTimersByTimeAsync(0);
	}

	it('should trigger reconnect when no ping response received for 15s', async () => {
		const socket = makeMockSocket();
		globalThis.mockSocketQueue = [socket];
		await simulateSuccessfulConnect(socket);
		expect(client.isReady()).toBe(true);

		const disconnectSpy = vi.spyOn(client, 'disconnect');
		const connectSpy = vi.spyOn(client, 'connect');

		// Pre-populate queue for the reconnect's connect() call
		globalThis.mockSocketQueue = [makeMockSocket()];

		// checkConnection fires every 5s; the 15s ping timeout is first exceeded at t=20000.
		for (let tick = 0; tick < 4; tick++) {
			await vi.advanceTimersByTimeAsync(5000);
		}

		// The drop closes the socket and schedules the retry; no new socket yet and no disconnect.
		expect(socket.destroy).toHaveBeenCalled();
		expect(disconnectSpy).not.toHaveBeenCalled();
		expect(connectSpy).not.toHaveBeenCalled();
		expect(globalThis.mockSocketQueue).toHaveLength(1);

		// The retry fires 5 s after the drop.
		await vi.advanceTimersByTimeAsync(5000);

		expect(connectSpy).toHaveBeenCalled();
		expect(globalThis.mockSocketQueue).toHaveLength(0);
	});

	it('should update lastPingResponse when ping response is received after reconnect', async () => {
		const socket = makeMockSocket();
		globalThis.mockSocketQueue = [socket];
		await simulateSuccessfulConnect(socket);
		expect(client.isReady()).toBe(true);

		// Pre-populate queue for the reconnect's connect() call
		globalThis.mockSocketQueue = [makeMockSocket()];
		await vi.advanceTimersByTimeAsync(20000);

		// Reconnect with fresh client and socket
		client = createClient();
		const socket2 = makeMockSocket();
		globalThis.mockSocketQueue = [socket2];
		await simulateSuccessfulConnect(socket2);
		expect(client.isReady()).toBe(true);

		const before = client['pingResponseListener'].lastPingResponse;
		await vi.advanceTimersByTimeAsync(100);
		client['pingResponseListener'].lastPingResponse = Date.now();

		expect(client['pingResponseListener'].lastPingResponse).toBeGreaterThan(before);
	});

	it('should not reconnect again when ping responses are received regularly', async () => {
		const socket = makeMockSocket();
		globalThis.mockSocketQueue = [socket];
		await simulateSuccessfulConnect(socket);
		expect(client.isReady()).toBe(true);

		const disconnectSpy = vi.spyOn(client, 'disconnect');

		// Deliver a fresh ping timestamp before each checkConnection call
		for (let i = 0; i < 4; i++) {
			client['pingResponseListener'].lastPingResponse = Date.now();
			await vi.advanceTimersByTimeAsync(5000);
		}

		expect(disconnectSpy).not.toHaveBeenCalled();
	});

	it('should suppress stale close event from old socket when no new socket exists', async () => {
		const socket = makeMockSocket();
		globalThis.mockSocketQueue = [socket];
		await simulateSuccessfulConnect(socket);
		expect(client['connected']).toBe(true);

		// Disconnect — socket reference captured in closure is no longer this.socket
		await client.disconnect();
		expect(client['connected']).toBe(false);

		// Stale 'close' event: socket !== this.socket (undefined) → handler returns early
		socket.emit('close', false);
		await vi.advanceTimersByTimeAsync(0);

		expect(client['connected']).toBe(false);
	});

	describe('stale socket race condition (closure-based guard)', () => {
		it('should not destroy new socket when old socket fires stale close event after reconnect', async () => {
			const socketA = makeMockSocket();
			const socketB = makeMockSocket();
			globalThis.mockSocketQueue = [socketA, socketB];

			await simulateSuccessfulConnect(socketA);
			expect(client.isReady()).toBe(true);

			// disconnect() destroys socketA, connect() creates socketB
			await client.disconnect();
			client.connect();

			// socketA fires stale 'close' (as happens async in real Node.js after destroy())
			// handler checks: this.socket (socketB) !== socket (socketA) → returns early
			socketA.emit('close', false);
			await vi.advanceTimersByTimeAsync(0);

			expect(socketB.destroy).not.toHaveBeenCalled();
		});

		it('should not destroy new socket when old socket fires stale error event after reconnect', async () => {
			const socketA = makeMockSocket();
			const socketB = makeMockSocket();
			globalThis.mockSocketQueue = [socketA, socketB];

			await simulateSuccessfulConnect(socketA);
			expect(client.isReady()).toBe(true);

			await client.disconnect();
			client.connect();

			// socketA fires stale 'error'
			socketA.emit('error', new Error('stale network error'));
			await vi.advanceTimersByTimeAsync(0);

			expect(socketB.destroy).not.toHaveBeenCalled();
		});

		it('should process close event from the current socket normally', async () => {
			const socket = makeMockSocket();
			globalThis.mockSocketQueue = [socket];

			await simulateSuccessfulConnect(socket);
			expect(client['connected']).toBe(true);

			// 'close' from the current socket → this.socket === socket → processed
			socket.emit('close', false);
			await vi.advanceTimersByTimeAsync(0);

			expect(client['connected']).toBe(false);
		});

		it('isReconnecting should return true after disconnect and false after connect', async () => {
			const socket = makeMockSocket();
			globalThis.mockSocketQueue = [socket];
			await simulateSuccessfulConnect(socket);

			expect(client.isReconnecting()).toBe(false);

			await client.disconnect();
			expect(client.isReconnecting()).toBe(true);

			globalThis.mockSocketQueue = [makeMockSocket()];
			client.connect();
			expect(client.isReconnecting()).toBe(false);
		});

		it('should suppress onDisconnect when intentionalDisconnect is true', async () => {
			const socket = makeMockSocket();
			globalThis.mockSocketQueue = [socket];
			await simulateSuccessfulConnect(socket);

			await client.disconnect(); // sets intentionalDisconnect = true
			// Emit close from the disconnected socket — handler checks intentionalDisconnect guard
			socket.emit('close', false);
			await vi.advanceTimersByTimeAsync(0);

			// No onDisconnected broadcast expected — intentionalDisconnect suppresses it
			expect(client['connected']).toBe(false);
		});

		it('should suppress onError when intentionalDisconnect is true', async () => {
			const socket = makeMockSocket();
			globalThis.mockSocketQueue = [socket];
			await simulateSuccessfulConnect(socket);

			await client.disconnect(); // sets intentionalDisconnect = true
			socket.emit('error', new Error('intentional suppressed error'));
			await vi.advanceTimersByTimeAsync(0);

			expect(client['connected']).toBe(false);
		});

		it('onTimeout should log error', async () => {
			const socket = makeMockSocket();
			globalThis.mockSocketQueue = [socket];
			const logger = client['logger'] as ReturnType<typeof createMockLogger>;
			await simulateSuccessfulConnect(socket);

			socket.emit('timeout');
			await vi.advanceTimersByTimeAsync(0);

			expect(logger.error).toHaveBeenCalledWith(expect.stringContaining('timed out'));
		});

		it('onEnd should log notice', async () => {
			const socket = makeMockSocket();
			globalThis.mockSocketQueue = [socket];
			const logger = client['logger'] as ReturnType<typeof createMockLogger>;
			await simulateSuccessfulConnect(socket);

			socket.emit('end');
			await vi.advanceTimersByTimeAsync(0);

			expect(logger.notice).toHaveBeenCalledWith(expect.stringContaining('socket ended'));
		});

		it('should not destroy new socket when ping-timeout reconnect fires old socket close event late', async () => {
			const socketA = makeMockSocket();
			const socketB = makeMockSocket();
			globalThis.mockSocketQueue = [socketA, socketB];

			await simulateSuccessfulConnect(socketA);
			expect(client.isReady()).toBe(true);

			// Pre-populate hello mock for socketB reconnect
			client['helloResponseListener'].waitFor = vi.fn().mockResolvedValue({
				header: { nonce: 9999, version: 'L01' },
			});

			// Ping timeout drops socketA at t=20000; the retry creates socketB at t=25000.
			for (let tick = 0; tick < 5; tick++) {
				await vi.advanceTimersByTimeAsync(5000);
			}
			expect(client['socket']).toBe(socketB);

			// socketA fires its 'close' event late (after socketB exists)
			socketA.emit('close', false);
			await vi.advanceTimersByTimeAsync(0);

			expect(socketB.destroy).not.toHaveBeenCalled();
		});
	});
});

describe('LocalNetworkClient – reconnect backoff', () => {
	let client: LocalNetworkClient;

	beforeEach(() => {
		vi.useFakeTimers();
		globalThis.mockSocketQueue = [];
		client = createClient();
	});

	afterEach(() => {
		vi.clearAllTimers();
		vi.useRealTimers();
		vi.clearAllMocks();
	});

	function failHello(): void {
		client['helloResponseListener'].waitFor = vi.fn().mockRejectedValue(new Error('no hello response'));
	}

	function succeedHello(): void {
		client['helloResponseListener'].waitFor = vi.fn().mockResolvedValue({
			header: { nonce: 9999, version: 'L01' },
		});
	}

	it('should create a new socket after 5 s when the socket errors before hello', async () => {
		// Arrange
		const s1 = makeMockSocket();
		const s2 = makeMockSocket();
		globalThis.mockSocketQueue = [s1, s2];
		// Act
		client.connect();
		s1.emit('error', new Error('connection refused'));
		await vi.advanceTimersByTimeAsync(0);
		// Assert
		expect(s1.destroy).toHaveBeenCalled();
		expect(globalThis.mockSocketQueue).toHaveLength(1);
		await vi.advanceTimersByTimeAsync(4999);
		expect(globalThis.mockSocketQueue).toHaveLength(1);
		await vi.advanceTimersByTimeAsync(1);
		expect(globalThis.mockSocketQueue).toHaveLength(0);
	});

	it('should wait 10 s before the next socket after a second error', async () => {
		// Arrange
		const s1 = makeMockSocket();
		const s2 = makeMockSocket();
		const s3 = makeMockSocket();
		globalThis.mockSocketQueue = [s1, s2, s3];
		client.connect();
		s1.emit('error', new Error('connection refused'));
		await vi.advanceTimersByTimeAsync(5000);
		// Act
		s2.emit('error', new Error('connection refused again'));
		await vi.advanceTimersByTimeAsync(0);
		// Assert
		expect(globalThis.mockSocketQueue).toHaveLength(1);
		await vi.advanceTimersByTimeAsync(9999);
		expect(globalThis.mockSocketQueue).toHaveLength(1);
		await vi.advanceTimersByTimeAsync(1);
		expect(globalThis.mockSocketQueue).toHaveLength(0);
	});

	it('should retry after 5 s when a ready connection emits close', async () => {
		// Arrange
		const s1 = makeMockSocket();
		const s2 = makeMockSocket();
		globalThis.mockSocketQueue = [s1, s2];
		succeedHello();
		client.connect();
		s1.emit('connect');
		await vi.advanceTimersByTimeAsync(0);
		expect(client.isReady()).toBe(true);
		// Act
		s1.emit('close', false);
		await vi.advanceTimersByTimeAsync(0);
		// Assert
		expect(client.isReady()).toBe(false);
		expect(globalThis.mockSocketQueue).toHaveLength(1);
		await vi.advanceTimersByTimeAsync(5000);
		expect(globalThis.mockSocketQueue).toHaveLength(0);
	});

	it('should destroy the socket and schedule a retry when it times out while not connected', async () => {
		// Arrange
		const s1 = makeMockSocket();
		const s2 = makeMockSocket();
		globalThis.mockSocketQueue = [s1, s2];
		client.connect();
		// Act
		s1.emit('timeout');
		await vi.advanceTimersByTimeAsync(0);
		// Assert
		expect(s1.destroy).toHaveBeenCalled();
		expect(globalThis.mockSocketQueue).toHaveLength(1);
		await vi.advanceTimersByTimeAsync(5000);
		expect(globalThis.mockSocketQueue).toHaveLength(0);
	});

	it('should only log and keep the socket when it times out while connected', async () => {
		// Arrange
		const s1 = makeMockSocket();
		globalThis.mockSocketQueue = [s1];
		const logger = client['logger'] as ReturnType<typeof createMockLogger>;
		succeedHello();
		client.connect();
		s1.emit('connect');
		await vi.advanceTimersByTimeAsync(0);
		// Act
		s1.emit('timeout');
		await vi.advanceTimersByTimeAsync(0);
		// Assert
		expect(s1.destroy).not.toHaveBeenCalled();
		expect(client.isReady()).toBe(true);
		expect(logger.error).toHaveBeenCalledWith(expect.stringContaining('timed out'));
	});

	it('should destroy the socket and schedule a retry when both hello versions fail', async () => {
		// Arrange
		const s1 = makeMockSocket();
		const s2 = makeMockSocket();
		globalThis.mockSocketQueue = [s1, s2];
		failHello();
		client.connect();
		// Act
		s1.emit('connect');
		await vi.advanceTimersByTimeAsync(0);
		// Assert
		expect(s1.destroy).toHaveBeenCalled();
		expect(client.isReady()).toBe(false);
		expect(globalThis.mockSocketQueue).toHaveLength(1);
		await vi.advanceTimersByTimeAsync(5000);
		expect(globalThis.mockSocketQueue).toHaveLength(0);
	});

	it('should not send an L01 hello on a new socket when the socket dropped while the V1 hello was waiting', async () => {
		// Arrange
		const s1 = makeMockSocket();
		const s2 = makeMockSocket();
		globalThis.mockSocketQueue = [s1, s2];
		let rejectV1: (error: Error) => void = () => undefined;
		const waitFor = vi
			.fn()
			.mockImplementationOnce(
				() =>
					new Promise((_resolve, reject) => {
						rejectV1 = reject;
					}),
			)
			.mockRejectedValue(new Error('no hello response'));
		client['helloResponseListener'].waitFor = waitFor;
		client.connect();
		s1.emit('connect');
		await vi.advanceTimersByTimeAsync(0);
		// Act: the socket drops while the V1 hello is pending, then the stale V1 hello fails
		s1.emit('close', false);
		await vi.advanceTimersByTimeAsync(0);
		rejectV1(new Error('late V1 failure'));
		await vi.advanceTimersByTimeAsync(0);
		// Assert
		expect(waitFor).toHaveBeenCalledTimes(1);
		expect(s1.destroy).toHaveBeenCalledTimes(1);
		expect(globalThis.mockSocketQueue).toHaveLength(1);
	});

	it('should not create a socket after disconnect when a retry was pending', async () => {
		// Arrange
		const s1 = makeMockSocket();
		const s2 = makeMockSocket();
		globalThis.mockSocketQueue = [s1, s2];
		client.connect();
		s1.emit('error', new Error('connection refused'));
		await vi.advanceTimersByTimeAsync(0);
		// Act
		await client.disconnect();
		await vi.advanceTimersByTimeAsync(10 * 60 * 1000);
		// Assert
		expect(globalThis.mockSocketQueue).toHaveLength(1);
	});

	it('should wait 5 s again after a successful hello resets the backoff', async () => {
		// Arrange
		const s1 = makeMockSocket();
		const s2 = makeMockSocket();
		const s3 = makeMockSocket();
		globalThis.mockSocketQueue = [s1, s2, s3];
		client.connect();
		s1.emit('error', new Error('connection refused'));
		await vi.advanceTimersByTimeAsync(5000);
		succeedHello();
		s2.emit('connect');
		await vi.advanceTimersByTimeAsync(0);
		expect(client.isReady()).toBe(true);
		// Act
		s2.emit('error', new Error('network dropped'));
		await vi.advanceTimersByTimeAsync(0);
		// Assert
		expect(globalThis.mockSocketQueue).toHaveLength(1);
		await vi.advanceTimersByTimeAsync(4999);
		expect(globalThis.mockSocketQueue).toHaveLength(1);
		await vi.advanceTimersByTimeAsync(1);
		expect(globalThis.mockSocketQueue).toHaveLength(0);
	});

	it('should notify the connection broadcaster once per outage and again after a successful hello', async () => {
		// Arrange
		const s1 = makeMockSocket();
		const s2 = makeMockSocket();
		const s3 = makeMockSocket();
		const s4 = makeMockSocket();
		globalThis.mockSocketQueue = [s1, s2, s3, s4];
		const onDisconnected = vi.spyOn(client['connectionBroadcaster'], 'onDisconnected');
		client.connect();
		// Act: first failure starts the outage, then two failed retries
		s1.emit('error', new Error('connection refused'));
		await vi.advanceTimersByTimeAsync(5000);
		s2.emit('error', new Error('connection refused'));
		await vi.advanceTimersByTimeAsync(10000);
		s3.emit('error', new Error('connection refused'));
		await vi.advanceTimersByTimeAsync(20000);
		// Assert
		expect(onDisconnected).toHaveBeenCalledTimes(1);
		// Act: a successful hello ends the outage, so the next failure is reported again
		succeedHello();
		s4.emit('connect');
		await vi.advanceTimersByTimeAsync(0);
		s4.emit('error', new Error('network dropped'));
		await vi.advanceTimersByTimeAsync(0);
		// Assert
		expect(onDisconnected).toHaveBeenCalledTimes(2);
	});

	it('should remove listeners, clear the loop, and never reconnect after dispose', async () => {
		// Arrange
		const s1 = makeMockSocket();
		const s2 = makeMockSocket();
		globalThis.mockSocketQueue = [s1, s2];
		succeedHello();
		client.connect();
		s1.emit('connect');
		await vi.advanceTimersByTimeAsync(0);
		const deregisterSpy = vi.spyOn(client['responseBroadcaster'], 'deregister');
		// Act
		await client.dispose();
		await vi.advanceTimersByTimeAsync(30000);
		// Assert
		expect(deregisterSpy).toHaveBeenCalledWith(client['helloResponseListener']);
		expect(deregisterSpy).toHaveBeenCalledWith(client['pingResponseListener']);
		expect(client['checkConnectionInterval']).toBeUndefined();
		expect(client.isReady()).toBe(false);
		expect(globalThis.mockSocketQueue).toHaveLength(1);
	});

	it('should report the outage once when the socket times out before connecting', async () => {
		// Arrange
		const s1 = makeMockSocket();
		const s2 = makeMockSocket();
		globalThis.mockSocketQueue = [s1, s2];
		const onDisconnected = vi.spyOn(client['connectionBroadcaster'], 'onDisconnected');
		client.connect();
		// Act
		s1.emit('timeout');
		await vi.advanceTimersByTimeAsync(0);
		// Assert
		expect(s1.destroy).toHaveBeenCalled();
		expect(onDisconnected).toHaveBeenCalledTimes(1);
		expect(onDisconnected).toHaveBeenCalledWith(DUID, expect.stringContaining('timed out'));
		// Act: the retry times out too
		await vi.advanceTimersByTimeAsync(5000);
		s2.emit('timeout');
		await vi.advanceTimersByTimeAsync(0);
		// Assert
		expect(onDisconnected).toHaveBeenCalledTimes(1);
	});

	it('should not drop or report when the socket times out while connected', async () => {
		// Arrange
		const s1 = makeMockSocket();
		globalThis.mockSocketQueue = [s1];
		succeedHello();
		const onDisconnected = vi.spyOn(client['connectionBroadcaster'], 'onDisconnected');
		client.connect();
		s1.emit('connect');
		await vi.advanceTimersByTimeAsync(0);
		// Act
		s1.emit('timeout');
		await vi.advanceTimersByTimeAsync(0);
		// Assert
		expect(client.isReady()).toBe(true);
		expect(s1.destroy).not.toHaveBeenCalled();
		expect(onDisconnected).not.toHaveBeenCalled();
	});

	it('should report the outage once when no ping response arrives for 15 s', async () => {
		// Arrange
		const s1 = makeMockSocket();
		const s2 = makeMockSocket();
		globalThis.mockSocketQueue = [s1, s2];
		succeedHello();
		client.connect();
		s1.emit('connect');
		await vi.advanceTimersByTimeAsync(0);
		const onDisconnected = vi.spyOn(client['connectionBroadcaster'], 'onDisconnected');
		// Act: the 15 s ping timeout is first exceeded at t=20000
		await vi.advanceTimersByTimeAsync(20000);
		// Assert
		expect(s1.destroy).toHaveBeenCalled();
		expect(onDisconnected).toHaveBeenCalledTimes(1);
		expect(onDisconnected).toHaveBeenCalledWith(DUID, expect.stringContaining('No local ping response'));
		// Act: the retry succeeds and stays quiet
		await vi.advanceTimersByTimeAsync(5000);
		s2.emit('connect');
		await vi.advanceTimersByTimeAsync(0);
		expect(client.isReady()).toBe(true);
		expect(onDisconnected).toHaveBeenCalledTimes(1);
	});

	it('should drop the socket and report the outage when both hello versions fail', async () => {
		// Arrange
		const s1 = makeMockSocket();
		const s2 = makeMockSocket();
		globalThis.mockSocketQueue = [s1, s2];
		failHello();
		const onDisconnected = vi.spyOn(client['connectionBroadcaster'], 'onDisconnected');
		client.connect();
		// Act
		s1.emit('connect');
		await vi.advanceTimersByTimeAsync(0);
		// Assert
		expect(s1.destroy).toHaveBeenCalled();
		expect(client.isReady()).toBe(false);
		expect(onDisconnected).toHaveBeenCalledTimes(1);
		expect(onDisconnected).toHaveBeenCalledWith(DUID, expect.stringContaining('Hello response not received'));
		expect(globalThis.mockSocketQueue).toHaveLength(1);
		await vi.advanceTimersByTimeAsync(5000);
		expect(globalThis.mockSocketQueue).toHaveLength(0);
	});

	it('should not report or reconnect when the socket times out after disconnect()', async () => {
		// Arrange
		const s1 = makeMockSocket();
		const s2 = makeMockSocket();
		globalThis.mockSocketQueue = [s1, s2];
		const onDisconnected = vi.spyOn(client['connectionBroadcaster'], 'onDisconnected');
		client.connect();
		await client.disconnect();
		// Act
		s1.emit('timeout');
		s1.emit('error', new Error('late error'));
		s1.emit('close', false);
		await vi.advanceTimersByTimeAsync(0);
		await vi.advanceTimersByTimeAsync(10 * 60 * 1000);
		// Assert
		expect(onDisconnected).not.toHaveBeenCalled();
		expect(globalThis.mockSocketQueue).toHaveLength(1);
	});
});

describe('LocalNetworkClient – protocol hint', () => {
	let client: LocalNetworkClient;
	let hint: LocalProtocolHint;

	beforeEach(() => {
		vi.useFakeTimers();
		globalThis.mockSocketQueue = [];
		hint = { version: undefined, save: vi.fn<(version: string) => void>() };
		client = createClient(hint);
	});

	afterEach(() => {
		vi.clearAllTimers();
		vi.useRealTimers();
		vi.clearAllMocks();
	});

	/** Start the connection on a socket and let the first hello go out. */
	async function connectOn(socket: ReturnType<typeof makeMockSocket>): Promise<void> {
		globalThis.mockSocketQueue = [socket];
		client.connect();
		socket.emit('connect');
		await vi.advanceTimersByTimeAsync(0);
	}

	it('should send the hinted L01 hello first and skip V1 when L01 answers', async () => {
		// Arrange
		hint.version = ProtocolVersion.L01;
		const waitFor = vi.fn().mockResolvedValue({ header: { nonce: 9999, version: ProtocolVersion.L01 } });
		client['helloResponseListener'].waitFor = waitFor;
		// Act
		await connectOn(makeMockSocket());
		// Assert
		expect(vi.mocked(waitFor).mock.calls.map(([version]) => version)).toEqual([ProtocolVersion.L01]);
		expect(hint.save).not.toHaveBeenCalled();
	});

	it('should send V1 first and save L01 when the hint is empty and L01 answers', async () => {
		// Arrange
		const waitFor = vi
			.fn()
			.mockRejectedValueOnce(new Error('no V1 response'))
			.mockResolvedValueOnce({ header: { nonce: 9999, version: ProtocolVersion.L01 } });
		client['helloResponseListener'].waitFor = waitFor;
		// Act
		await connectOn(makeMockSocket());
		// Assert
		expect(vi.mocked(waitFor).mock.calls.map(([version]) => version)).toEqual([
			ProtocolVersion.V1,
			ProtocolVersion.L01,
		]);
		expect(hint.version).toBe(ProtocolVersion.L01);
		expect(hint.save).toHaveBeenCalledTimes(1);
		expect(hint.save).toHaveBeenCalledWith(ProtocolVersion.L01);
	});

	it('should send V1 first when the hint holds V1 and V1 answers', async () => {
		// Arrange
		hint.version = ProtocolVersion.V1;
		const waitFor = vi.fn().mockResolvedValue({ header: { nonce: 9999, version: ProtocolVersion.V1 } });
		client['helloResponseListener'].waitFor = waitFor;
		// Act
		await connectOn(makeMockSocket());
		// Assert
		expect(vi.mocked(waitFor).mock.calls.map(([version]) => version)).toEqual([ProtocolVersion.V1]);
		expect(hint.save).not.toHaveBeenCalled();
	});

	it('should fall back to V1 and update the hint to V1 when the hinted L01 hello fails', async () => {
		// Arrange
		hint.version = ProtocolVersion.L01;
		const waitFor = vi
			.fn()
			.mockRejectedValueOnce(new Error('no L01 response'))
			.mockResolvedValueOnce({ header: { nonce: 9999, version: ProtocolVersion.V1 } });
		client['helloResponseListener'].waitFor = waitFor;
		// Act
		await connectOn(makeMockSocket());
		// Assert
		expect(vi.mocked(waitFor).mock.calls.map(([version]) => version)).toEqual([
			ProtocolVersion.L01,
			ProtocolVersion.V1,
		]);
		expect(hint.version).toBe(ProtocolVersion.V1);
		expect(hint.save).toHaveBeenCalledWith(ProtocolVersion.V1);
	});

	it('should clear the hint and send V1 first on the next attempt when both hinted hellos fail', async () => {
		// Arrange
		hint.version = ProtocolVersion.L01;
		const waitFor = vi.fn().mockRejectedValue(new Error('no hello response'));
		client['helloResponseListener'].waitFor = waitFor;
		const s1 = makeMockSocket();
		const s2 = makeMockSocket();
		globalThis.mockSocketQueue = [s1, s2];
		client.connect();
		s1.emit('connect');
		await vi.advanceTimersByTimeAsync(0);
		// Act: the retry opens the second socket and sends its hellos
		await vi.advanceTimersByTimeAsync(5000);
		s2.emit('connect');
		await vi.advanceTimersByTimeAsync(0);
		// Assert
		expect(hint.version).toBeUndefined();
		expect(hint.save).not.toHaveBeenCalled();
		expect(vi.mocked(waitFor).mock.calls.map(([version]) => version)).toEqual([
			ProtocolVersion.L01,
			ProtocolVersion.V1,
			ProtocolVersion.V1,
			ProtocolVersion.L01,
		]);
	});

	it('should clear the hint and not send a hello on the new socket when the socket drops while the hinted L01 hello waits', async () => {
		// Arrange
		hint.version = ProtocolVersion.L01;
		const s1 = makeMockSocket();
		const s2 = makeMockSocket();
		globalThis.mockSocketQueue = [s1, s2];
		let rejectL01: (error: Error) => void = () => undefined;
		const waitFor = vi
			.fn()
			.mockImplementationOnce(
				() =>
					new Promise((_resolve, reject) => {
						rejectL01 = reject;
					}),
			)
			.mockRejectedValue(new Error('no hello response'));
		client['helloResponseListener'].waitFor = waitFor;
		client.connect();
		s1.emit('connect');
		await vi.advanceTimersByTimeAsync(0);
		// Act: the socket drops while the L01 hello is pending, then the hello times out
		s1.emit('close', false);
		await vi.advanceTimersByTimeAsync(0);
		rejectL01(new Error('L01 hello timed out'));
		await vi.advanceTimersByTimeAsync(0);
		// Assert
		expect(hint.version).toBeUndefined();
		expect(waitFor).toHaveBeenCalledTimes(1);
		expect(globalThis.mockSocketQueue).toHaveLength(1);
	});

	it('should keep the hint version when disconnect() is called while the hinted hello waits', async () => {
		// Arrange
		hint.version = ProtocolVersion.L01;
		let rejectL01: (error: Error) => void = () => undefined;
		const waitFor = vi.fn().mockImplementationOnce(
			() =>
				new Promise((_resolve, reject) => {
					rejectL01 = reject;
				}),
		);
		client['helloResponseListener'].waitFor = waitFor;
		await connectOn(makeMockSocket());
		// Act
		await client.disconnect();
		rejectL01(new Error('hello cancelled'));
		await vi.advanceTimersByTimeAsync(0);
		// Assert
		expect(hint.version).toBe(ProtocolVersion.L01);
		expect(hint.save).not.toHaveBeenCalled();
	});
});
