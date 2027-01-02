import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ProtocolVersion } from '../../roborockCommunication/enums/protocolVersion.js';
import { type Device, type DeviceSpecs } from '../../roborockCommunication/models/index.js';
import type { ClientRouter } from '../../roborockCommunication/routing/clientRouter.js';
import type ClientManager from '../../services/clientManager.js';
import { ConnectionService } from '../../services/connectionService.js';
import type { MessageRoutingService } from '../../services/messageRoutingService.js';
import {
	asPartial,
	createMockLocalStorage,
	createMockLogger,
	makeMockClientRouter,
	mkUser,
} from '../helpers/testUtils.js';

const DUID = 'device-001';
const STORAGE_KEY = `localProtocol-${DUID}`;

function createMockClientManager(clientRouter: ClientRouter): ClientManager {
	return asPartial<ClientManager>({ get: vi.fn().mockReturnValue(clientRouter) });
}

function createDevice(): Device {
	return asPartial<Device>({
		duid: DUID,
		localKey: 'local-key',
		pv: ProtocolVersion.V1,
		specs: asPartial<DeviceSpecs>({ protocol: ProtocolVersion.V1 }),
	});
}

describe('ConnectionService protocol hint', () => {
	let mockLogger: ReturnType<typeof createMockLogger>;
	let mockClientRouter: ClientRouter;
	let mockPersist: ReturnType<typeof createMockLocalStorage>;
	let service: ConnectionService;

	function createService(persist?: ReturnType<typeof createMockLocalStorage>): ConnectionService {
		return new ConnectionService(
			createMockClientManager(mockClientRouter),
			mockLogger,
			asPartial<MessageRoutingService>({ registerMessageDispatcher: vi.fn() }),
			undefined,
			undefined,
			undefined,
			persist,
		);
	}

	beforeEach(() => {
		vi.clearAllMocks();
		mockLogger = createMockLogger();
		mockClientRouter = makeMockClientRouter({ setLocalProtocolHint: vi.fn() });
		mockPersist = createMockLocalStorage({
			getItem: vi.fn().mockResolvedValue(undefined),
			setItem: vi.fn().mockResolvedValue({}),
		});
		service = createService(mockPersist);
	});

	afterEach(() => {
		vi.clearAllMocks();
	});

	describe('loading the stored hint', () => {
		it('should pass a hint with the stored L01 version before connect() when a value is stored', async () => {
			// Arrange
			vi.mocked(mockPersist.getItem).mockResolvedValue('L01');
			// Act
			await service.initializeMessageClient(createDevice(), mkUser());
			// Assert
			expect(mockPersist.getItem).toHaveBeenCalledWith(STORAGE_KEY);
			expect(mockClientRouter.setLocalProtocolHint).toHaveBeenCalledWith(
				DUID,
				expect.objectContaining({ version: 'L01' }),
			);
			const hintOrder = vi.mocked(mockClientRouter.setLocalProtocolHint).mock.invocationCallOrder[0];
			const connectOrder = vi.mocked(mockClientRouter.connect).mock.invocationCallOrder[0];
			expect(hintOrder).toBeLessThan(connectOrder);
		});

		it('should pass a hint with an undefined version when nothing is stored', async () => {
			// Arrange
			vi.mocked(mockPersist.getItem).mockResolvedValue(undefined);
			// Act
			await service.initializeMessageClient(createDevice(), mkUser());
			// Assert
			const [, hint] = vi.mocked(mockClientRouter.setLocalProtocolHint).mock.calls[0];
			expect(hint.version).toBeUndefined();
		});

		it('should still initialize the client with an undefined version and log when reading the store rejects', async () => {
			// Arrange
			vi.mocked(mockPersist.getItem).mockRejectedValue(new Error('disk read failed'));
			// Act
			await service.initializeMessageClient(createDevice(), mkUser());
			// Assert
			const [, hint] = vi.mocked(mockClientRouter.setLocalProtocolHint).mock.calls[0];
			expect(hint.version).toBeUndefined();
			expect(mockClientRouter.connect).toHaveBeenCalled();
			expect(mockLogger.debug).toHaveBeenCalledWith(
				expect.stringContaining(`Could not read the local protocol for ${DUID}: disk read failed`),
			);
		});

		it('should not read the store or set a hint when the service has no persist', async () => {
			// Arrange
			const serviceWithoutPersist = createService(undefined);
			// Act
			await serviceWithoutPersist.initializeMessageClient(createDevice(), mkUser());
			// Assert
			expect(mockPersist.getItem).not.toHaveBeenCalled();
			expect(mockClientRouter.setLocalProtocolHint).not.toHaveBeenCalled();
			expect(mockClientRouter.connect).toHaveBeenCalled();
		});
	});

	describe('saving the hint', () => {
		it('should write the L01 version to the device key when the hint saves it', async () => {
			// Arrange
			await service.initializeMessageClient(createDevice(), mkUser());
			const [, hint] = vi.mocked(mockClientRouter.setLocalProtocolHint).mock.calls[0];
			// Act
			hint.save('L01');
			// Assert
			expect(mockPersist.setItem).toHaveBeenCalledWith(STORAGE_KEY, 'L01');
		});

		it('should log a debug message and not reject when writing the store fails', async () => {
			// Arrange
			vi.mocked(mockPersist.setItem).mockRejectedValue(new Error('disk write failed'));
			await service.initializeMessageClient(createDevice(), mkUser());
			const [, hint] = vi.mocked(mockClientRouter.setLocalProtocolHint).mock.calls[0];
			// Act
			hint.save('L01');
			// Assert
			await vi.waitFor(() => {
				expect(mockLogger.debug).toHaveBeenCalledWith(
					expect.stringContaining(`Could not save the local protocol for ${DUID}: disk write failed`),
				);
			});
		});
	});

	describe('non-Error store failures', () => {
		it('should log the raw value when reading the store rejects with a string', async () => {
			// Arrange
			vi.mocked(mockPersist.getItem).mockRejectedValue('disk gone');
			// Act
			await service.initializeMessageClient(createDevice(), mkUser());
			// Assert
			expect(mockLogger.debug).toHaveBeenCalledWith(
				expect.stringContaining(`Could not read the local protocol for ${DUID}: disk gone`),
			);
		});
	});
});
