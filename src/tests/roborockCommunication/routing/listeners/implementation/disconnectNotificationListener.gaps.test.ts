import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { OUTAGE_EMAIL_QUIET_PERIOD_MS } from '../../../../../constants/timeouts.js';
import { DisconnectNotificationListener } from '../../../../../roborockCommunication/routing/listeners/implementation/disconnectNotificationListener.js';
import type { EmailNotificationService } from '../../../../../services/emailNotificationService.js';
import { asPartial, createMockLogger } from '../../../../helpers/testUtils.js';

const DUID = 'duid-1';

function createMockEmailService(): EmailNotificationService {
	return asPartial<EmailNotificationService>({
		send: vi.fn().mockResolvedValue(undefined),
	});
}

describe('DisconnectNotificationListener (gap coverage)', () => {
	let mockLogger: ReturnType<typeof createMockLogger>;
	let emailService: EmailNotificationService;
	let listener: DisconnectNotificationListener;

	beforeEach(() => {
		vi.clearAllMocks();
		mockLogger = createMockLogger();
		emailService = createMockEmailService();
		listener = new DisconnectNotificationListener(emailService, mockLogger, 'MQTT');
	});

	afterEach(() => {
		vi.clearAllMocks();
	});

	describe('onOffline', () => {
		it('should log a warning and send an offline email containing the duid', async () => {
			// Arrange
			// Act
			await listener.onOffline(DUID);
			// Assert
			expect(mockLogger.warn).toHaveBeenCalledWith(expect.stringContaining('went offline'));
			expect(emailService.send).toHaveBeenCalledTimes(1);
			expect(vi.mocked(emailService.send).mock.calls[0][0]).toBe(`[Roborock] MQTT connection offline: ${DUID}`);
			expect(vi.mocked(emailService.send).mock.calls[0][1]).toContain(
				`Device ${DUID} lost network connectivity on MQTT.`,
			);
		});
	});

	describe('onClose', () => {
		it('should log a warning and send a closed email containing the duid', async () => {
			// Arrange
			const localListener = new DisconnectNotificationListener(emailService, mockLogger, 'Local');
			// Act
			await localListener.onClose(DUID);
			// Assert
			expect(mockLogger.warn).toHaveBeenCalledWith(expect.stringContaining('Local connection closed'));
			expect(emailService.send).toHaveBeenCalledTimes(1);
			expect(vi.mocked(emailService.send).mock.calls[0][0]).toBe(`[Roborock] Local connection closed: ${DUID}`);
			expect(vi.mocked(emailService.send).mock.calls[0][1]).toContain(`Device ${DUID} Local connection was closed.`);
		});
	});

	describe('one email per outage', () => {
		beforeEach(() => {
			vi.useFakeTimers();
		});

		afterEach(() => {
			vi.useRealTimers();
		});

		it('should send only the first email when closed, offline and error follow each other', async () => {
			await listener.onClose(DUID);
			await listener.onOffline(DUID);
			await listener.onError(DUID, 'refused');
			await listener.onDisconnected(DUID, 'gone');

			expect(emailService.send).toHaveBeenCalledTimes(1);
			expect(vi.mocked(emailService.send).mock.calls[0][0]).toBe(`[Roborock] MQTT connection closed: ${DUID}`);
		});

		it('should stay silent while failures keep arriving within the quiet period', async () => {
			await listener.onOffline(DUID);
			for (let attempt = 0; attempt < 5; attempt++) {
				vi.advanceTimersByTime(OUTAGE_EMAIL_QUIET_PERIOD_MS - 1);
				await listener.onError(DUID, 'still down');
			}

			expect(emailService.send).toHaveBeenCalledTimes(1);
		});

		it('should email again after a quiet period', async () => {
			await listener.onOffline(DUID);
			vi.advanceTimersByTime(OUTAGE_EMAIL_QUIET_PERIOD_MS);
			await listener.onClose(DUID);

			expect(emailService.send).toHaveBeenCalledTimes(2);
		});

		it('should email again when the connection recovered in between', async () => {
			await listener.onOffline(DUID);
			await listener.onConnected(DUID);
			await listener.onOffline(DUID);

			expect(emailService.send).toHaveBeenCalledTimes(3);
		});

		it('should send no second email when the connection closes again within the quiet period', async () => {
			// Arrange
			await listener.onOffline(DUID);
			// Act
			await listener.onClose(DUID);
			// Assert
			expect(emailService.send).toHaveBeenCalledTimes(1);
			expect(mockLogger.debug).toHaveBeenCalledWith(expect.stringContaining('connection closed — same outage'));
		});

		it('should send an error email when the error is the first failure of an outage', async () => {
			// Arrange
			// Act
			await listener.onError(DUID, 'refused');
			// Assert
			expect(emailService.send).toHaveBeenCalledTimes(1);
			expect(vi.mocked(emailService.send).mock.calls[0][0]).toBe(`[Roborock] MQTT connection error: ${DUID}`);
			expect(vi.mocked(emailService.send).mock.calls[0][1]).toContain('Error: refused');
		});

		it('should email each duid separately', async () => {
			await listener.onDisconnected(DUID, 'gone');
			await listener.onDisconnected('duid-2', 'gone');

			expect(emailService.send).toHaveBeenCalledTimes(2);
		});
	});
});
