import { LegacyMapParser } from '../../roborockCommunication/map/v1/mapParser.js';
import { decryptAndUnzipV1Map } from '../../roborockCommunication/map/v1/v1MapDecryptor.js';
import { Protocol } from '../../roborockCommunication/models/index.js';
import { classifyIslands, findConnectedIslands, IslandClassification } from '../legacyIslandDetection.js';
import { stampIslandLabels } from '../mapLabeling.js';
import {
	extractNamedRooms,
	parseDeviceStatusPush,
	parseMapInfoPush,
	resolveActiveMapId,
	roomDisplayName,
} from '../mapListHelpers.js';
import type { VacuumCommandContext } from '../vacuumCommands.js';
import { waitForPush } from '../waitForPush.js';

interface PixelBounds {
	minX: number;
	maxX: number;
	minY: number;
	maxY: number;
}

// Self-contained bounding-box computation, intentionally decoupled from the pending
// (unapproved) `bounds` field being considered for `LegacySegmentInfo` in
// workspace/roborock-s8-room-mismatch/ — kept local here to avoid coupling/merge conflicts.
function computeSegmentPixelBounds(packedSegments: number[], width: number): Map<number, PixelBounds> {
	const bounds = new Map<number, PixelBounds>();
	for (const packed of packedSegments) {
		const index = packed & 0x1fffff;
		const segmentId = packed >> 21;
		const x = index % width;
		const y = Math.floor(index / width);
		const existing = bounds.get(segmentId);
		if (!existing) {
			bounds.set(segmentId, { minX: x, maxX: x, minY: y, maxY: y });
		} else {
			existing.minX = Math.min(existing.minX, x);
			existing.maxX = Math.max(existing.maxX, x);
			existing.minY = Math.min(existing.minY, y);
			existing.maxY = Math.max(existing.maxY, y);
		}
	}
	return bounds;
}

// Golden-angle HSL hue distribution for maximally distinct per-segment colors regardless of count.
function hslToRgb(h: number, s: number, l: number): [number, number, number] {
	const c = (1 - Math.abs(2 * l - 1)) * s;
	const hp = h / 60;
	const x = c * (1 - Math.abs((hp % 2) - 1));
	let r1: number, g1: number, b1: number;
	if (hp >= 0 && hp < 1) [r1, g1, b1] = [c, x, 0];
	else if (hp >= 1 && hp < 2) [r1, g1, b1] = [x, c, 0];
	else if (hp >= 2 && hp < 3) [r1, g1, b1] = [0, c, x];
	else if (hp >= 3 && hp < 4) [r1, g1, b1] = [0, x, c];
	else if (hp >= 4 && hp < 5) [r1, g1, b1] = [x, 0, c];
	else [r1, g1, b1] = [c, 0, x];
	const m = l - c / 2;
	return [Math.round((r1 + m) * 255), Math.round((g1 + m) * 255), Math.round((b1 + m) * 255)];
}

function segmentColor(segmentId: number, cache: Map<number, [number, number, number]>): [number, number, number] {
	const cached = cache.get(segmentId);
	if (cached) return cached;
	const hue = (segmentId * 137.508) % 360;
	const rgb = hslToRgb(hue, 0.7, 0.5);
	cache.set(segmentId, rgb);
	return rgb;
}

export async function cmdLegacyMapInfoV2({ device, output, connect, saveFile }: VacuumCommandContext): Promise<void> {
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

	output.log('\nRobot position:  ', mapData.robotPosition ?? 'not found');
	output.log('Charger position:', mapData.chargerPosition ?? 'not found');

	const image = mapData.image;
	if (!image) {
		output.log('\nNo image block found in parsed map data.');
		return;
	}

	output.log('\nImage summary:', {
		dimensions: image.dimensions,
		position: image.position,
	});

	const width = image.dimensions.width;
	const height = image.dimensions.height;
	const pixelBounds = computeSegmentPixelBounds(image.pixels.segments, width);

	const pixelCounts = new Map<number, number>();
	for (const packed of image.pixels.segments) {
		const segmentId = packed >> 21;
		pixelCounts.set(segmentId, (pixelCounts.get(segmentId) ?? 0) + 1);
	}

	output.log('\nSegments:');
	output.log(
		saveFile
			? '(approxBounds is a rectangle approximation; the exact per-pixel shape for each room is in the .grid.txt/.ppm files below, keyed by gridChar)'
			: '(approxBounds is a rectangle approximation of each room)',
	);
	for (const seg of image.segments.list) {
		const name = roomDisplayName(seg.id, namedRooms);
		const bounds = pixelBounds.get(seg.id);
		const exactPixelCount = pixelCounts.get(seg.id) ?? 0;
		const gridChar = saveFile ? `  gridChar='${seg.id.toString(36)}'` : '';
		output.log(
			`  [${seg.id}] ${name || '(unnamed)'}  center=${JSON.stringify(seg.center)}  approxBounds=${bounds ? JSON.stringify(bounds) : 'n/a'}  exactPixelCount=${exactPixelCount}${gridChar}`,
		);
	}

	if (mapResult && namedRooms.length === 0) {
		output.log('(Room names unavailable — active map unknown or device returned no map list)');
	}

	const islands = findConnectedIslands(image.pixels.segments, width, height);
	const classifications: IslandClassification[] = classifyIslands(islands, mapData, image);

	output.log('\nIslands:');
	for (const classification of classifications) {
		const { displayIndex, island, excluded, reason } = classification;
		output.log(
			`  [${displayIndex}] segment=${island.segmentId} pixels=${island.pixelCount} bounds=${JSON.stringify(island.bounds)} excluded=${excluded} reason=${reason}`,
		);
	}

	const excludedByReason = new Map<string, number>();
	const excludedIndexSet = new Set<number>();
	for (const classification of classifications) {
		if (!classification.excluded) continue;
		excludedByReason.set(classification.reason, (excludedByReason.get(classification.reason) ?? 0) + 1);
		for (const index of classification.island.pixelIndices) {
			excludedIndexSet.add(index);
		}
	}
	const excludedIslandCount = classifications.filter((c) => c.excluded).length;
	const excludedSummary =
		[...excludedByReason.entries()].map(([reason, count]) => `${reason}=${count}`).join(', ') || 'none';
	const ending = saveFile ? ' — sanity-check against the .ppm before trusting this.' : '.';
	output.log(`\nAuto-exclusion summary: ${excludedIslandCount} island(s) excluded (${excludedSummary})${ending}`);

	if (!saveFile) {
		output.log('The map pictures are saved only by the command-line tool.');
		return;
	}

	// Build fast-lookup sets for the single combined pixel scan below.
	const floorSet = new Set(image.pixels.floor);
	const obstacleSet = new Set(image.pixels.obstacle);
	const segmentBySet = new Map<number, number>(); // index -> segmentId
	for (const packed of image.pixels.segments) {
		segmentBySet.set(packed & 0x1fffff, packed >> 21);
	}

	const gridLines: string[] = [];
	const cleanedGridLines: string[] = [];
	const colorCache = new Map<number, [number, number, number]>();
	const rgbBuffer = Buffer.alloc(width * height * 3);
	const cleanedRgbBuffer = Buffer.alloc(width * height * 3);
	let rgbOffset = 0;

	for (let row = 0; row < height; row++) {
		let line = '';
		let cleanedLine = '';
		for (let col = 0; col < width; col++) {
			const index = row * width + col;
			const isObstacle = obstacleSet.has(index);
			const segmentId = segmentBySet.get(index);

			let char: string;
			let rgb: [number, number, number];
			if (isObstacle) {
				char = '#';
				rgb = [0, 0, 0];
			} else if (segmentId !== undefined) {
				char = segmentId.toString(36);
				rgb = segmentId === 0 ? [200, 200, 200] : segmentColor(segmentId, colorCache);
			} else if (floorSet.has(index)) {
				char = '_';
				rgb = [200, 200, 200];
			} else {
				char = '.';
				rgb = [255, 255, 255];
			}

			let cleanedChar = char;
			let cleanedRgb = rgb;
			if (excludedIndexSet.has(index)) {
				cleanedChar = '_';
				cleanedRgb = [200, 200, 200];
			}

			line += char;
			cleanedLine += cleanedChar;
			rgbBuffer[rgbOffset] = rgb[0];
			rgbBuffer[rgbOffset + 1] = rgb[1];
			rgbBuffer[rgbOffset + 2] = rgb[2];
			cleanedRgbBuffer[rgbOffset] = cleanedRgb[0];
			cleanedRgbBuffer[rgbOffset + 1] = cleanedRgb[1];
			cleanedRgbBuffer[rgbOffset + 2] = cleanedRgb[2];
			rgbOffset += 3;
		}
		gridLines.push(line);
		cleanedGridLines.push(cleanedLine);
	}

	// Always-on index lookup image: every island (kept and excluded) gets its displayIndex
	// stamped directly on the map, built from the same base rgbBuffer used for the plain .ppm —
	// no flag needed, so users never have to cross-reference the console table by hand.
	const indexedRgbBuffer = Buffer.from(rgbBuffer);
	stampIslandLabels(indexedRgbBuffer, width, height, classifications);

	const epochMs = Date.now();
	const gridPath = `legacy-map-v2-${device.duid}-${epochMs}.grid.txt`;
	const ppmPath = `legacy-map-v2-${device.duid}-${epochMs}.ppm`;
	const cleanedGridPath = `legacy-map-v2-${device.duid}-${epochMs}.cleaned.grid.txt`;
	const cleanedPpmPath = `legacy-map-v2-${device.duid}-${epochMs}.cleaned.ppm`;
	const indexedPpmPath = `legacy-map-v2-${device.duid}-${epochMs}.indexed.ppm`;

	saveFile(gridPath, gridLines.join('\n') + '\n');

	const ppmHeader = Buffer.from(`P6\n${width} ${height}\n255\n`, 'ascii');
	saveFile(ppmPath, Buffer.concat([ppmHeader, rgbBuffer]));

	saveFile(cleanedGridPath, cleanedGridLines.join('\n') + '\n');
	saveFile(cleanedPpmPath, Buffer.concat([ppmHeader, cleanedRgbBuffer]));

	saveFile(indexedPpmPath, Buffer.concat([ppmHeader, indexedRgbBuffer]));

	output.log('\nWrote text grid to:', gridPath);
	output.log('Wrote PPM image to:', ppmPath);
	output.log('Wrote cleaned text grid to:', cleanedGridPath);
	output.log('Wrote cleaned PPM image to:', cleanedPpmPath);
	output.log('Wrote indexed PPM image to:', indexedPpmPath, '(every island labeled with its displayIndex number)');
	output.log(
		'(Note: image is written in raw buffer row order — row 0 is the first stored row, which may appear',
		'vertically flipped or rotated compared to the phone app orientation; expected for this first version.)',
	);
}
