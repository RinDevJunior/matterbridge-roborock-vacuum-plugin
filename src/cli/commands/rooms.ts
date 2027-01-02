import { B01MapParser } from '../../roborockCommunication/map/b01/b01MapParser.js';
import { normalizeB01RoomName } from '../../roborockCommunication/map/b01/roomNameNormalizer.js';
import { Protocol } from '../../roborockCommunication/models/index.js';
import { isV1Device } from '../../roborockCommunication/protocol/dispatcher/dispatcherFactory.js';
import type { VacuumCommandContext } from '../vacuumCommands.js';
import { waitForPush } from '../waitForPush.js';

const B01_MAP_TIMEOUT_MS = 30_000;

/** Q7 and Q10 send their rooms only inside the map picture. */
async function showB01Rooms({ device, output, connect }: VacuumCommandContext): Promise<void> {
	const modelShortCode = device.specs.model.split('.').at(-1);
	if (!modelShortCode) {
		output.error('Could not determine device model short code.');
		return;
	}

	const { clientRouter, dispatcher } = await connect();
	const parser = new B01MapParser();
	const mapPromise = waitForPush(
		clientRouter,
		device.duid,
		(msg) => {
			const buf = msg.body?.get(Protocol.map_response);
			// A trace packet holds only the position
			return Buffer.isBuffer(buf) && !parser.isTracePacket(buf) ? buf : undefined;
		},
		B01_MAP_TIMEOUT_MS,
	);

	// Q7 sends the map after the first request, Q10 was seen to send it with the second
	await dispatcher.getRoomMapV2(device.duid, -1);
	await dispatcher.getMapInfoV2(device.duid);
	output.log('Waiting for the map, up to 30 seconds...');

	const rawBuffer = await mapPromise;
	if (!rawBuffer) {
		output.log('No map received within 30 seconds.');
		return;
	}

	try {
		const { rooms } = parser.parseRoomsFromEncryptedBinary(rawBuffer, modelShortCode, device.serialNumber);
		if (rooms.length === 0) {
			output.log('The map has no rooms.');
			return;
		}
		output.log('\nRooms:');
		for (const { roomId, roomName, roomTypeId } of rooms) {
			output.log(`  ${roomId}  ${normalizeB01RoomName(roomName, roomTypeId, roomId)}`);
		}
	} catch (err) {
		output.error('Could not read the map:', err instanceof Error ? err.message : String(err));
	}
}

export async function cmdRooms(context: VacuumCommandContext): Promise<void> {
	const { device, output, connect } = context;
	if (!isV1Device(device.pv, device.specs.model)) {
		await showB01Rooms(context);
		return;
	}

	const { clientRouter, dispatcher } = await connect();
	const resultPromise = waitForPush(clientRouter, device.duid, (msg) => {
		const dps = (msg.get(Protocol.rpc_response) ?? msg.get(Protocol.general_response)) as
			{ result?: unknown } | undefined;
		if (!dps?.result) return undefined;
		const raw = dps.result;
		if (
			Array.isArray(raw) &&
			raw.length > 0 &&
			Array.isArray(raw[0]) &&
			typeof raw[0][0] === 'number' &&
			typeof raw[0][1] === 'string'
		) {
			return raw as [number, string, number?][];
		}
		return undefined;
	});

	await dispatcher.getRoomMapV2(device.duid, -1);
	output.log('Waiting for room map response...');

	const result = await resultPromise;
	if (result) {
		output.log(JSON.stringify(result, null, 2));
	} else {
		output.log('No response received within timeout.');
	}
}
