import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { cmdRooms } from '../../cli/commands/rooms.js';
import { type DeviceModel, type DeviceSpecs, Protocol } from '../../roborockCommunication/models/index.js';
import type { AbstractMessageDispatcher } from '../../roborockCommunication/protocol/dispatcher/abstractMessageDispatcher.js';
import { createFakeRouter, makeCommandContext } from '../helpers/commandContext.js';
import { makeDevice } from '../helpers/statusSources.js';
import { asPartial, asType } from '../helpers/testUtils.js';

const mockParse = vi.fn();
const TRACE = Buffer.from([0]);
const MAP = Buffer.from([1, 2, 3]);

vi.mock('../../roborockCommunication/map/b01/b01MapParser.js', () => ({
	B01MapParser: vi.fn().mockImplementation(function B01MapParser(this: {
		parseRoomsFromEncryptedBinary: (...args: unknown[]) => unknown;
		isTracePacket: (buffer: Buffer) => boolean;
	}) {
		this.parseRoomsFromEncryptedBinary = (...args: unknown[]) => mockParse(...args);
		this.isTracePacket = (buffer) => buffer.length === 1;
	}),
}));

describe.each([
	['Q7', 'sc05'],
	['Q10', 'ss07'],
])('room-info on a %s vacuum', (_kind, code) => {
	beforeEach(() => {
		vi.clearAllMocks();
		vi.useFakeTimers();
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	function setup(buffers: Buffer[]) {
		const fake = createFakeRouter();
		const requests = {
			getRoomMapV2: vi.fn().mockResolvedValue(undefined),
			getMapInfoV2: vi.fn(async () => {
				for (const buffer of buffers) fake.push('duid-1', { [Protocol.map_response]: buffer });
			}),
		};
		const device = makeDevice('duid-1', {
			specs: asPartial<DeviceSpecs>({ model: asType<DeviceModel>(`roborock.vacuum.${code}`) }),
			pv: 'B01',
			serialNumber: 'serial-1',
		});
		const made = makeCommandContext({
			device,
			dispatcher: asType<Partial<AbstractMessageDispatcher>>(requests),
			clientRouter: fake.clientRouter,
		});
		const start = async () => {
			const running = cmdRooms(made.context);
			await vi.advanceTimersByTimeAsync(30_000);
			await running;
		};
		return { ...made, fake, requests, start };
	}

	it('should skip a position message and print the rooms of the map', async () => {
		mockParse.mockReturnValue({ rooms: [{ roomId: 10, roomName: 'Kitchen' }] });
		const { start, output, requests, fake } = setup([TRACE, MAP]);

		await start();

		expect(requests.getRoomMapV2).toHaveBeenCalledExactlyOnceWith('duid-1', -1);
		expect(requests.getMapInfoV2).toHaveBeenCalledExactlyOnceWith('duid-1');
		expect(mockParse).toHaveBeenCalledExactlyOnceWith(MAP, code, 'serial-1');
		expect(output.log).toHaveBeenLastCalledWith('  10  Kitchen');
		expect(fake.listeners.size).toBe(0);
	});

	it('should say the map has no rooms', async () => {
		mockParse.mockReturnValue({ rooms: [] });
		const { start, output } = setup([MAP]);

		await start();

		expect(output.log).toHaveBeenLastCalledWith('The map has no rooms.');
	});

	it('should report a map it cannot read', async () => {
		mockParse.mockImplementation(() => {
			throw new Error('corrupt buffer');
		});
		const { start, output } = setup([MAP]);

		await start();

		expect(output.error).toHaveBeenCalledExactlyOnceWith('Could not read the map:', 'corrupt buffer');
	});

	it('should give up after 30 seconds without a map', async () => {
		const { context, output, fake } = setup([TRACE]);

		const running = cmdRooms(context);
		await vi.advanceTimersByTimeAsync(29_999);
		expect(output.log).toHaveBeenLastCalledWith('Waiting for the map, up to 30 seconds...');
		await vi.advanceTimersByTimeAsync(1);
		await running;

		expect(output.log).toHaveBeenLastCalledWith('No map received within 30 seconds.');
		expect(mockParse).not.toHaveBeenCalled();
		expect(fake.listeners.size).toBe(0);
	});
});
