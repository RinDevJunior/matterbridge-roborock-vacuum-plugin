import { B01MapParser } from '../../roborockCommunication/map/b01/b01MapParser.js';
import { resolveRoomFromPose } from '../../roborockCommunication/map/b01/roomMatrixResolver.js';
import { Protocol } from '../../roborockCommunication/models/index.js';
import type { VacuumCommandContext } from '../vacuumCommands.js';
import { waitForPush } from '../waitForPush.js';

export async function cmdB01PoseInfo({ device, output, connect }: VacuumCommandContext): Promise<void> {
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

	const mapBinaryPromise = waitForPush(clientRouter, device.duid, (msg) => {
		const buf = msg.body?.get(Protocol.map_response);
		return Buffer.isBuffer(buf) ? buf : undefined;
	});

	await dispatcher.getMapInfoV2(device.duid);
	output.log('Waiting for B01 map binary...');

	const rawBuffer = await mapBinaryPromise;
	if (!rawBuffer) {
		output.log('No map binary received within timeout.');
		return;
	}

	const parser = new B01MapParser();
	let b01Info: ReturnType<B01MapParser['parseRoomsFromEncryptedBinary']>;
	try {
		b01Info = parser.parseRoomsFromEncryptedBinary(rawBuffer, modelShortCode, deviceSerial);
	} catch (err) {
		output.error('Failed to decode B01 map binary:', err instanceof Error ? err.message : String(err));
		return;
	}

	const resolvedRoom = resolveRoomFromPose(b01Info.currentPose, b01Info.roomMatrix);

	output.log('\nRobot pose:', b01Info.currentPose ?? 'not found');
	output.log(
		'Resolved room:',
		resolvedRoom ?? 'could not determine — roomMatrix decoding not yet implemented, pending real-device capture',
	);

	output.log('\nRaw rooms (roomDataInfo):');
	for (const room of b01Info.rooms) {
		output.log(`  [${room.roomId}] ${room.roomName || '(unnamed)'}  labelPos=${JSON.stringify(room.labelPos)}`);
	}

	output.log(
		'\nRaw roomMatrix byte length (diagnostic only, not decoded):',
		b01Info.roomMatrix?.data.length ?? 'not found',
	);
}
