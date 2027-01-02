import { beforeEach, describe, expect, it, vi } from 'vitest';

import { cmdB01PoseInfo } from '../../cli/commands/b01PoseInfo.js';
import type { AbstractMessageDispatcher } from '../../roborockCommunication/protocol/dispatcher/abstractMessageDispatcher.js';
import { makeCommandContext } from '../helpers/commandContext.js';
import { asType } from '../helpers/testUtils.js';

// Mock all module boundaries cmdB01PoseInfo touches, following this project's convention of
// vi.mock at module boundaries for CLI command isolation testing (see mapListHelpers.test.ts /
// broadcast client tests for the vi.mock pattern used elsewhere in this suite).
const mockWaitForPush = vi.fn();
const mockParseRoomsFromEncryptedBinary = vi.fn();
const mockResolveRoomFromPose = vi.fn();

vi.mock('../../cli/waitForPush.js', () => ({
	waitForPush: (...args: unknown[]) => mockWaitForPush(...args),
}));

vi.mock('../../roborockCommunication/map/b01/b01MapParser.js', () => ({
	B01MapParser: vi.fn().mockImplementation(function B01MapParser(this: {
		parseRoomsFromEncryptedBinary: (...args: unknown[]) => unknown;
	}) {
		this.parseRoomsFromEncryptedBinary = (...args: unknown[]) => mockParseRoomsFromEncryptedBinary(...args);
	}),
}));

vi.mock('../../roborockCommunication/map/b01/roomMatrixResolver.js', () => ({
	resolveRoomFromPose: (...args: unknown[]) => mockResolveRoomFromPose(...args),
}));

function createDispatcherStub() {
	return { getMapInfoV2: vi.fn().mockResolvedValue(undefined) };
}

const makePoseContext = () =>
	makeCommandContext({ dispatcher: asType<Partial<AbstractMessageDispatcher>>(createDispatcherStub()) });

describe('cmdB01PoseInfo', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it('should print a timeout message and return without throwing when no map buffer is received', async () => {
		const { context, output } = makePoseContext();
		mockWaitForPush.mockResolvedValue(undefined);

		await expect(cmdB01PoseInfo(context)).resolves.toBeUndefined();

		expect(output.log).toHaveBeenCalledWith('No map binary received within timeout.');
		expect(mockParseRoomsFromEncryptedBinary).not.toHaveBeenCalled();
	});

	it('should print "could not determine" messaging (not crash, not fabricate a room ID) when resolver returns undefined', async () => {
		const { context, output } = makePoseContext();
		mockWaitForPush.mockResolvedValue(Buffer.from([1, 2, 3]));
		mockParseRoomsFromEncryptedBinary.mockReturnValue({
			rooms: [{ roomId: 1, roomName: 'Kitchen' }],
			currentPose: { x: 1, y: 2 },
			roomMatrix: { data: Buffer.from([1, 2, 3]) },
		});
		mockResolveRoomFromPose.mockReturnValue(undefined);

		await expect(cmdB01PoseInfo(context)).resolves.toBeUndefined();

		expect(output.log).toHaveBeenCalledWith(
			'Resolved room:',
			'could not determine — roomMatrix decoding not yet implemented, pending real-device capture',
		);
	});

	it('should handle decode failure gracefully (no throw) via try/catch around parseRoomsFromEncryptedBinary', async () => {
		const { context, output } = makePoseContext();
		mockWaitForPush.mockResolvedValue(Buffer.from([1, 2, 3]));
		mockParseRoomsFromEncryptedBinary.mockImplementation(() => {
			throw new Error('corrupt buffer');
		});

		await expect(cmdB01PoseInfo(context)).resolves.toBeUndefined();

		expect(output.error).toHaveBeenCalledWith('Failed to decode B01 map binary:', 'corrupt buffer');
		expect(mockResolveRoomFromPose).not.toHaveBeenCalled();
	});
});
