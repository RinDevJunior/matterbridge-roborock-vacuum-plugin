import { LegacyMapParser } from '../../roborockCommunication/map/v1/mapParser.js';
import { decryptAndUnzipV1Map } from '../../roborockCommunication/map/v1/v1MapDecryptor.js';
import { Protocol } from '../../roborockCommunication/models/index.js';
import {
	extractNamedRooms,
	parseDeviceStatusPush,
	parseMapInfoPush,
	resolveActiveMapId,
	roomDisplayName,
} from '../mapListHelpers.js';
import type { VacuumCommandContext } from '../vacuumCommands.js';
import { waitForPush } from '../waitForPush.js';

export async function cmdLegacyMapInfo({ device, output, connect }: VacuumCommandContext): Promise<void> {
	const { clientRouter, dispatcher } = await connect();
	if (!dispatcher.requestHomeMapPush) {
		output.log('This command works only with V1 vacuums.');
		return;
	}

	const mapBinaryPromise = waitForPush(clientRouter, device.duid, (msg) => {
		const buf = msg.body?.get(Protocol.map_response);
		return Buffer.isBuffer(buf) ? buf : undefined;
	});
	const mapInfoPromise = waitForPush(clientRouter, device.duid, parseMapInfoPush);
	const statusPromise = waitForPush(clientRouter, device.duid, parseDeviceStatusPush);

	await Promise.all([
		dispatcher.requestHomeMapPush(device.duid),
		dispatcher.getMapInfoV2(device.duid),
		dispatcher.getDeviceStatus(device.duid),
	]);
	output.log('Waiting for V1 map binary and room metadata...');

	const [rawBuffer, mapResult, statusResult] = await Promise.all([mapBinaryPromise, mapInfoPromise, statusPromise]);

	if (!rawBuffer) {
		output.log('No map binary received within timeout.');
		return;
	}

	const sessionNonce = clientRouter.getSerializeNonce();
	let mapBuffer: Buffer;
	try {
		mapBuffer = decryptAndUnzipV1Map(rawBuffer, sessionNonce);
	} catch (err) {
		output.error('Failed to decrypt V1 map binary:', err instanceof Error ? err.message : String(err));
		return;
	}

	const activeMapId = resolveActiveMapId(statusResult);
	const namedRooms = extractNamedRooms(mapResult, activeMapId);

	const parser = new LegacyMapParser();
	const mapData = parser.parse(mapBuffer);
	const currentRoom = parser.resolveCurrentRoom(mapData, namedRooms);

	output.log('\nRobot position:', mapData.robotPosition ?? 'not found');
	output.log('Current room:  ', currentRoom ?? 'could not determine');

	if (mapData.currentlyCleanedBlocks?.length) {
		output.log('Currently cleaned segments (task signal):', mapData.currentlyCleanedBlocks);
	}

	if (mapResult && namedRooms.length === 0) {
		output.log('(Room names unavailable — active map unknown or device returned no map list)');
	}

	output.log('\nSegments:');
	for (const seg of mapData.image?.segments.list ?? []) {
		const name = roomDisplayName(seg.id, namedRooms);
		output.log(`  [${seg.id}] ${name || '(unnamed)'}  center=${JSON.stringify(seg.center)}`);
	}

	output.log('\nSummary:', {
		imageSize: mapData.image?.dimensions,
		imagePosition: mapData.image?.position,
		floorPixelCount: mapData.image?.pixels.floor.length ?? 0,
		segmentPixelCount: mapData.image?.pixels.segments.length ?? 0,
		rawBufferBytes: mapBuffer.length,
	});
}
