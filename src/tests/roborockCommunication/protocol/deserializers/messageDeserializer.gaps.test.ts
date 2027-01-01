import CRC32 from 'crc-32';
import { LogLevel } from 'matterbridge/logger';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ProtocolVersion } from '../../../../roborockCommunication/enums/index.js';
import { MessageContext, Protocol, ResponseMessage } from '../../../../roborockCommunication/models/index.js';
import { MessageDeserializer } from '../../../../roborockCommunication/protocol/deserializers/messageDeserializer.js';
import { MessageSerializerFactory } from '../../../../roborockCommunication/protocol/serializers/messageSerializerFactory.js';
import { FilterLogger } from '../../../../share/filterLogger.js';
import { asType, createMockLogger, setReadOnlyProperty } from '../../../helpers/testUtils.js';

const DUID = 'duid-1';
const HEADER_LENGTH = 17;
const UNKNOWN_PROTOCOL = 9999;
const EMPTY_RPC_PAYLOAD = Buffer.from('{"dps":{}}');

/** Builds a wire frame: 17-byte header, u16 payload length, payload, u32 CRC32 (big endian). */
function buildFrame(version: string, protocol: number, payload: Buffer): Buffer {
	const header = Buffer.alloc(HEADER_LENGTH);
	header.write(version, 0, 3, 'ascii');
	header.writeUInt32BE(1, 3); // seq
	header.writeUInt32BE(2, 7); // nonce
	header.writeUInt32BE(3, 11); // timestamp
	header.writeUInt16BE(protocol, 15);

	const lengthBuffer = Buffer.alloc(2);
	lengthBuffer.writeUInt16BE(payload.length, 0);

	const body = Buffer.concat([header, lengthBuffer, payload]);
	const crcBuffer = Buffer.alloc(4);
	crcBuffer.writeUInt32BE(CRC32.buf(body) >>> 0, 0);
	return Buffer.concat([body, crcBuffer]);
}

function createMockContext(): MessageContext {
	return asType<MessageContext>({
		nonce: 1,
		getLocalKey: vi.fn(() => 'local-key'),
		getDeviceNonce: vi.fn(() => 2),
	});
}

describe('MessageDeserializer (gap coverage)', () => {
	let mockLogger: ReturnType<typeof createMockLogger>;
	let mockContext: MessageContext;
	let deserializer: MessageDeserializer;

	beforeEach(() => {
		vi.clearAllMocks();
		mockLogger = createMockLogger();
		mockContext = createMockContext();
		deserializer = new MessageDeserializer(mockContext, mockLogger);
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	describe('debug logging guard', () => {
		beforeEach(() => {
			vi.spyOn(MessageSerializerFactory.prototype, 'getMessageSerializer').mockReturnValue(
				asType<ReturnType<MessageSerializerFactory['getMessageSerializer']>>({
					decode: (payload: Buffer) => payload,
				}),
			);
		});

		it('should build no debug output and return the same map response when the level is INFO', () => {
			// Arrange
			mockLogger.logLevel = LogLevel.INFO;
			const filtered = new FilterLogger(mockLogger);
			deserializer = new MessageDeserializer(mockContext, filtered);
			const payload = Buffer.from([1, 2, 3]);
			const frame = buildFrame(ProtocolVersion.A01, Protocol.map_response, payload);

			// Act
			const response = deserializer.deserialize(DUID, frame, 'Test');

			// Assert
			expect(response.get(Protocol.map_response)).toEqual(payload);
			expect(mockLogger.debug).not.toHaveBeenCalled();
			expect(mockLogger.log).not.toHaveBeenCalled();
		});

		it('should log the map response when the debug level is on', () => {
			// Arrange
			mockLogger.logLevel = LogLevel.DEBUG;
			const frame = buildFrame(ProtocolVersion.A01, Protocol.map_response, Buffer.from([1, 2, 3]));

			// Act
			deserializer.deserialize(DUID, frame, 'Test');

			// Assert
			expect(mockLogger.debug).toHaveBeenCalledWith(expect.stringContaining('deserialized message for map_response'));
		});
	});

	describe('debug body logging and missing body', () => {
		beforeEach(() => {
			vi.spyOn(MessageSerializerFactory.prototype, 'getMessageSerializer').mockReturnValue(
				asType<ReturnType<MessageSerializerFactory['getMessageSerializer']>>({
					decode: (payload: Buffer) => payload,
				}),
			);
		});

		it('should skip the rpc body debug line when the level is INFO', () => {
			// Arrange
			mockLogger.logLevel = LogLevel.INFO;
			deserializer = new MessageDeserializer(mockContext, new FilterLogger(mockLogger));
			const frame = buildFrame(ProtocolVersion.A01, Protocol.rpc_response, EMPTY_RPC_PAYLOAD);

			// Act
			const response = deserializer.deserialize(DUID, frame, 'Test');

			// Assert
			expect(response.body).toBeDefined();
			expect(mockLogger.debug).not.toHaveBeenCalled();
		});

		it('should log the rpc body when the debug level is on', () => {
			// Arrange
			mockLogger.logLevel = LogLevel.DEBUG;
			const frame = buildFrame(ProtocolVersion.A01, Protocol.rpc_response, EMPTY_RPC_PAYLOAD);

			// Act
			deserializer.deserialize(DUID, frame, 'Test');

			// Assert
			expect(mockLogger.debug).toHaveBeenCalledWith(expect.stringContaining('deserialized body'));
		});

		it('should log an empty body when the rpc response carries no body', () => {
			// Arrange
			mockLogger.logLevel = LogLevel.DEBUG;
			deserializer['deserializeRpcResponse'] = vi.fn(() => asType<ResponseMessage>({ body: undefined }));
			const frame = buildFrame(ProtocolVersion.A01, Protocol.rpc_response, EMPTY_RPC_PAYLOAD);

			// Act
			deserializer.deserialize(DUID, frame, 'Test');

			// Assert
			expect(mockLogger.debug).toHaveBeenCalledWith(expect.stringContaining('deserialized body'));
		});

		it('should skip the unknown protocol body debug line when the level is INFO', () => {
			// Arrange
			mockLogger.logLevel = LogLevel.INFO;
			deserializer = new MessageDeserializer(mockContext, new FilterLogger(mockLogger));
			const frame = buildFrame(ProtocolVersion.A01, UNKNOWN_PROTOCOL, EMPTY_RPC_PAYLOAD);

			// Act
			const response = deserializer.deserialize(DUID, frame, 'Test');

			// Assert
			expect(response.body).toBeUndefined();
			expect(mockLogger.debug).not.toHaveBeenCalled();
		});

		it('should log an empty body when the unknown protocol payload carries no body', () => {
			// Arrange
			mockLogger.logLevel = LogLevel.DEBUG;
			deserializer['deserializeUnknownProtocolPayload'] = vi.fn(() => asType<ResponseMessage>({ body: undefined }));
			const frame = buildFrame(ProtocolVersion.A01, UNKNOWN_PROTOCOL, EMPTY_RPC_PAYLOAD);

			// Act
			deserializer.deserialize(DUID, frame, 'Test');

			// Assert
			expect(mockLogger.debug).toHaveBeenCalledWith(expect.stringContaining('deserialized body'));
		});

		it('should throw an unknown protocol error with an empty version when the parsed header has no version', () => {
			// Arrange
			setReadOnlyProperty(deserializer, 'headerMessageParser', {
				parse: vi.fn(() => ({ version: undefined, seq: 1, nonce: 2, timestamp: 3, protocol: Protocol.rpc_response })),
			});

			// Act & Assert
			expect(() => deserializer.deserialize(DUID, Buffer.alloc(HEADER_LENGTH), 'Test')).toThrow(
				'[Test][MessageDeserializer] unknown protocol: ',
			);
		});
	});

	describe('deserialize unknown protocol version', () => {
		it('should throw an unknown protocol error when the header version is not supported', () => {
			// Arrange
			const frame = buildFrame('XYZ', Protocol.rpc_response, Buffer.alloc(0));

			// Act & Assert
			expect(() => deserializer.deserialize(DUID, frame, 'Test')).toThrow('unknown protocol: XYZ');
		});
	});

	describe('deserialize device_status_ota payload', () => {
		beforeEach(() => {
			vi.spyOn(MessageSerializerFactory.prototype, 'getMessageSerializer').mockReturnValue(
				asType<ReturnType<MessageSerializerFactory['getMessageSerializer']>>({
					decode: (payload: Buffer) => payload,
				}),
			);
		});

		it('should return a response without body and log a warning when the OTA payload is not valid JSON', () => {
			// Arrange
			const frame = buildFrame(ProtocolVersion.A01, Protocol.device_status_ota, Buffer.from('not json'));

			// Act
			const response = deserializer.deserialize(DUID, frame, 'Test');

			// Assert
			expect(response.get(Protocol.device_status_ota)).toBeUndefined();
			expect(mockLogger.warn).toHaveBeenCalledWith(expect.stringContaining('device_status_ota parse error'));
		});

		it('should include a non-Error thrown during OTA parsing in the warning', () => {
			// Arrange
			vi.spyOn(JSON, 'parse').mockImplementationOnce(() => {
				throw asType<Error>('boom');
			});
			const frame = buildFrame(ProtocolVersion.A01, Protocol.device_status_ota, Buffer.from('{"a":1}'));

			// Act
			const response = deserializer.deserialize(DUID, frame, 'Test');

			// Assert
			expect(response.get(Protocol.device_status_ota)).toBeUndefined();
			expect(mockLogger.warn).toHaveBeenCalledWith(expect.stringContaining('boom'));
		});
	});
});
