import { describe, expect, it } from 'vitest';

import { ProtocolVersion } from '../../../../roborockCommunication/enums/index.js';
import { DeviceModel } from '../../../../roborockCommunication/models/deviceModel.js';
import {
	isQ10Device,
	isV1Device,
	MessageDispatcherFactory,
} from '../../../../roborockCommunication/protocol/dispatcher/dispatcherFactory.js';
import { asType, createMockLogger, makeMockClientRouter } from '../../../helpers/testUtils.js';

describe('MessageDispatcherFactory', () => {
	const logger = createMockLogger();
	const clientRouter = makeMockClientRouter();

	function createFactory() {
		return new MessageDispatcherFactory(clientRouter, logger);
	}

	describe('constructor', () => {
		it('should create dispatchers for all NewProtocolVersion values', () => {
			const factory = createFactory();
			expect(factory).toBeDefined();
		});
	});

	describe('getMessageDispatcher', () => {
		describe('V1 protocol', () => {
			it('should return V10MessageDispatcher for V1 protocol version', () => {
				const factory = createFactory();
				const dispatcher = factory.getMessageDispatcher(ProtocolVersion.V1, DeviceModel.S7);
				expect(dispatcher.dispatcherName).toBe('V10MessageDispatcher');
			});

			it('should return V10MessageDispatcher for L01 protocol version', () => {
				const factory = createFactory();
				const dispatcher = factory.getMessageDispatcher(ProtocolVersion.L01, DeviceModel.S7);
				expect(dispatcher.dispatcherName).toBe('V10MessageDispatcher');
			});
		});

		describe('B01 protocol with Q7 model (sc prefix)', () => {
			it('should return Q7MessageDispatcher for B01 protocol with sc model', () => {
				const factory = createFactory();
				const dispatcher = factory.getMessageDispatcher(
					ProtocolVersion.B01,
					asType<DeviceModel>('roborock.vacuum.sc01'),
				);
				expect(dispatcher.dispatcherName).toBe('Q7MessageDispatcher');
			});
		});

		describe('B01 protocol with Q10 model (ss prefix)', () => {
			it('should return Q10MessageDispatcher for B01 protocol with ss model', () => {
				const factory = createFactory();
				const dispatcher = factory.getMessageDispatcher(ProtocolVersion.B01, DeviceModel.Q10_S5_PLUS);
				expect(dispatcher.dispatcherName).toBe('Q10MessageDispatcher');
			});
		});

		describe('error handling', () => {
			it('should log error when version is undefined', () => {
				const factory = createFactory();
				expect(() => factory.getMessageDispatcher(undefined as unknown as string, DeviceModel.S7)).toThrow();
				expect(logger.error).toHaveBeenCalledWith('Unable to send message: no version included');
			});

			it('should throw for unsupported protocol version', () => {
				const factory = createFactory();
				expect(() => factory.getMessageDispatcher('X99', DeviceModel.S7)).toThrow('Unsupported protocol version: X99');
			});

			it('should throw for B01 protocol with unsupported model prefix', () => {
				const factory = createFactory();
				expect(() =>
					factory.getMessageDispatcher(ProtocolVersion.B01, asType<DeviceModel>('roborock.vacuum.zz01')),
				).toThrow(/Unsupported robot model.*for B01 protocol/);
			});

			it('should throw for B01 protocol when model is undefined', () => {
				const factory = createFactory();
				expect(() => factory.getMessageDispatcher(ProtocolVersion.B01, undefined as unknown as DeviceModel)).toThrow(
					'Missing robot model, required for B01 protocol',
				);
			});
		});

		describe('dispatcher reuse', () => {
			it('should return the same dispatcher instance for the same protocol', () => {
				const factory = createFactory();
				const dispatcher1 = factory.getMessageDispatcher(ProtocolVersion.V1, DeviceModel.S7);
				const dispatcher2 = factory.getMessageDispatcher(ProtocolVersion.V1, DeviceModel.S8);
				expect(dispatcher1).toBe(dispatcher2);
			});
		});

		describe('dispatcher for', () => {
			it('should return the same dispatcher instance for the same protocol', () => {
				const factory = createFactory();
				const dispatcher = factory.getMessageDispatcher(ProtocolVersion.B01, DeviceModel.Q10_S5_PLUS);
				expect(dispatcher.dispatcherName).toBe('Q10MessageDispatcher');
			});
		});

		describe('debug logging', () => {
			it('should log the dispatcher name and device info', () => {
				const factory = createFactory();
				factory.getMessageDispatcher(ProtocolVersion.V1, DeviceModel.S7);
				expect(logger.debug).toHaveBeenCalledWith(expect.stringContaining('V10MessageDispatcher'));
			});
		});
	});

	describe('isV1Device', () => {
		it('should return true for V1 protocol', () => {
			const result = isV1Device(ProtocolVersion.V1, DeviceModel.S7);
			expect(result).toBe(true);
		});

		it('should return true for L01 protocol', () => {
			const result = isV1Device(ProtocolVersion.L01, DeviceModel.S7);
			expect(result).toBe(true);
		});

		it('should return false for B01 protocol with Q10 (ss prefix)', () => {
			const result = isV1Device(ProtocolVersion.B01, DeviceModel.Q10_S5_PLUS);
			expect(result).toBe(false);
		});

		it('should return false for B01 protocol with Q7 (sc prefix)', () => {
			const result = isV1Device(ProtocolVersion.B01, asType<DeviceModel>('roborock.vacuum.sc01'));
			expect(result).toBe(false);
		});

		it('should return false for B01 protocol with unrecognized model (no throw)', () => {
			const result = isV1Device(ProtocolVersion.B01, asType<DeviceModel>('roborock.vacuum.zz01'));
			expect(result).toBe(false);
		});

		it('should return false for unsupported protocol string (no throw)', () => {
			const result = isV1Device('X99', DeviceModel.S7);
			expect(result).toBe(false);
		});

		it('should return false when protocol is undefined (no throw)', () => {
			const result = isV1Device(undefined as unknown as string, DeviceModel.S7);
			expect(result).toBe(false);
		});

		it('should return false when model is undefined for B01 (no throw)', () => {
			const result = isV1Device(ProtocolVersion.B01, undefined as unknown as DeviceModel);
			expect(result).toBe(false);
		});
	});

	describe('isQ10Device', () => {
		it('should return true for a B01 Q10 model (roborock.vacuum.ss07)', () => {
			// Arrange
			const pv = ProtocolVersion.B01;
			const model = DeviceModel.Q10_S5_PLUS;

			// Act
			const result = isQ10Device(pv, model);

			// Assert
			expect(result).toBe(true);
		});

		it('should return false for a B01 Q7 model (short code starts with sc)', () => {
			// Arrange
			const pv = ProtocolVersion.B01;
			const model = DeviceModel.Q7;

			// Act
			const result = isQ10Device(pv, model);

			// Assert
			expect(result).toBe(false);
		});

		it('should return false for a V1 device (pv 1.0, S8)', () => {
			// Arrange
			const pv = ProtocolVersion.V1;
			const model = DeviceModel.S8;

			// Act
			const result = isQ10Device(pv, model);

			// Assert
			expect(result).toBe(false);
		});

		it('should return false when the protocol is unsupported (no throw)', () => {
			// Arrange
			const pv = 'X99';

			// Act
			const result = isQ10Device(pv, DeviceModel.S7);

			// Assert
			expect(result).toBe(false);
		});

		it('should return false when the B01 model code is unknown (no throw)', () => {
			// Arrange
			const model = asType<DeviceModel>('roborock.vacuum.zz01');

			// Act
			const result = isQ10Device(ProtocolVersion.B01, model);

			// Assert
			expect(result).toBe(false);
		});
	});
});
