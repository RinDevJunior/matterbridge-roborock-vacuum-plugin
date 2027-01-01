import * as dgram from 'node:dgram';

import { describe, expect, it, vi } from 'vitest';

import { LocalNetworkUDPClient } from '../../../roborockCommunication/local/udpClient.js';
import { createMockLogger } from '../../helpers/testUtils.js';

vi.mock('node:dgram', () => ({ createSocket: vi.fn() }));

describe('LocalNetworkUDPClient.onError', () => {
	it('should log the socket error and resolve without throwing when no server socket exists', async () => {
		// Arrange
		const logger = createMockLogger();
		const client = new LocalNetworkUDPClient(logger);
		// Act
		const result = await client['onError'](new Error('boom'));
		// Assert
		expect(result).toBeUndefined();
		expect(logger.error).toHaveBeenCalledWith(expect.stringContaining('UDP socket error'));
	});
});

describe('LocalNetworkUDPClient failure callback', () => {
	it('should call onFailure when the socket reports an error', async () => {
		// Arrange
		const onFailure = vi.fn();
		const client = new LocalNetworkUDPClient(createMockLogger(), onFailure);
		// Act
		await client['onError'](new Error('boom'));
		// Assert
		expect(onFailure).toHaveBeenCalledTimes(1);
	});

	it('should call onFailure when creating the socket throws', () => {
		// Arrange
		vi.mocked(dgram.createSocket).mockImplementationOnce(() => {
			throw new Error('no socket');
		});
		const onFailure = vi.fn();
		const client = new LocalNetworkUDPClient(createMockLogger(), onFailure);
		// Act
		client.connect();
		// Assert
		expect(onFailure).toHaveBeenCalledTimes(1);
	});
});
