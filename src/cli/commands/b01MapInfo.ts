import { B01MapParser } from '../../roborockCommunication/map/b01/b01MapParser.js';
import { normalizeB01RoomName } from '../../roborockCommunication/map/b01/roomNameNormalizer.js';
import { Protocol } from '../../roborockCommunication/models/index.js';
import type { VacuumCommandContext } from '../vacuumCommands.js';
import { waitForPush } from '../waitForPush.js';

const MAP_BINARY_WAIT_TIMEOUT_MS = 90000;

/**
 * Diagnostic-only inference of which payload shape the raw buffer looks like, mirroring
 * B01MapParser's private isQ10ShapedPayload() and isTracePacket() checks without touching
 * production logic.
 */
function classifyPayloadShape(rawBuffer: Buffer): 'Q10-shaped' | 'Trace-shaped' | 'Q7-shaped' {
	if (rawBuffer.length >= 2 && rawBuffer[0] === 0x01 && rawBuffer[1] === 0x01) {
		return 'Q10-shaped';
	}
	if (rawBuffer.length >= 2 && rawBuffer[0] === 0x02 && rawBuffer[1] === 0x01) {
		return 'Trace-shaped';
	}
	return 'Q7-shaped';
}

export async function cmdB01MapInfo({ device, output, connect }: VacuumCommandContext): Promise<void> {
	const modelShortCode = device.specs.model.split('.').at(-1);
	const deviceSerial = device.serialNumber;
	if (!modelShortCode) {
		output.error('Could not determine device model short code.');
		return;
	}

	const { clientRouter, dispatcher } = await connect();
	if (dispatcher.supportsMapQueryResponse) {
		output.log('This command works only with Q7 and Q10 vacuums.');
		return;
	}

	const mapBinaryPromise = waitForPush(
		clientRouter,
		device.duid,
		(msg) => {
			const buf = msg.body?.get(Protocol.map_response);
			return Buffer.isBuffer(buf) ? buf : undefined;
		},
		MAP_BINARY_WAIT_TIMEOUT_MS,
	);

	await dispatcher.getMapInfoV2(device.duid);
	output.log('Waiting for B01 map binary...');

	const rawBuffer = await mapBinaryPromise;
	if (!rawBuffer) {
		output.log('No map binary received within timeout.');
		return;
	}

	const shape = classifyPayloadShape(rawBuffer);
	output.log(`\nPayload classification (inferred from leading bytes): ${shape}`);
	output.log(`Raw buffer length: ${rawBuffer.length} bytes, first bytes: ${rawBuffer.subarray(0, 8).toString('hex')}`);

	if (shape === 'Q10-shaped' && rawBuffer.length >= 11) {
		const width = rawBuffer.readUInt16BE(7);
		const height = rawBuffer.readUInt16BE(9);
		output.log(`Inferred Q10 header dimensions: width=${width}, height=${height}`);
	}

	const parser = new B01MapParser();
	try {
		const b01Info = parser.parseRoomsFromEncryptedBinary(rawBuffer, modelShortCode, deviceSerial);

		output.log('\nParse result: SUCCESS');
		output.log(`mapId: ${b01Info.mapId ?? 'not found'}`);
		output.log(`Decoded room count: ${b01Info.rooms.length}`);
		output.log('\nRooms:');
		for (const room of b01Info.rooms) {
			const displayName = normalizeB01RoomName(room.roomName, room.roomTypeId, room.roomId);
			output.log(`  [${room.roomId}] ${displayName || '(unnamed)'}`);
		}
	} catch (err) {
		output.log('\nParse result: FAILURE');
		output.error('Error message (please share this back for a real hardware capture):');
		output.error(err instanceof Error ? err.message : String(err));
	}
}
