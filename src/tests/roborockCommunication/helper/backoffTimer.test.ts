import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from 'vitest';

import { LOCAL_RECONNECT_MAX_DELAY_MS, LOCAL_RECONNECT_MIN_DELAY_MS } from '../../../constants/timeouts.js';
import { BackoffTimer } from '../../../roborockCommunication/helper/backoffTimer.js';

describe('BackoffTimer', () => {
	let timer: BackoffTimer;
	let task: Mock<() => void>;

	beforeEach(() => {
		vi.useFakeTimers();
		timer = new BackoffTimer(LOCAL_RECONNECT_MIN_DELAY_MS, LOCAL_RECONNECT_MAX_DELAY_MS);
		task = vi.fn<() => void>();
	});

	afterEach(() => {
		vi.clearAllTimers();
		vi.useRealTimers();
	});

	describe('schedule', () => {
		it('should double the delay from 5 s and stop growing at 5 min', () => {
			// Arrange
			const expectedDelays = [5000, 10000, 20000, 40000, 80000, 160000, 300000, 300000];

			for (const [index, delayMs] of expectedDelays.entries()) {
				// Act
				timer.schedule(task);
				vi.advanceTimersByTime(delayMs - 1);
				// Assert
				expect(task).toHaveBeenCalledTimes(index);
				vi.advanceTimersByTime(1);
				expect(task).toHaveBeenCalledTimes(index + 1);
			}
		});

		it('should run the task once when scheduled again while a retry is pending', () => {
			// Arrange
			timer.schedule(task);
			// Act
			timer.schedule(task);
			vi.advanceTimersByTime(LOCAL_RECONNECT_MIN_DELAY_MS);
			// Assert
			expect(task).toHaveBeenCalledOnce();
			expect(timer.attempts).toBe(1);
		});
	});

	describe('cancel', () => {
		it('should stop the pending task and keep the attempt count when cancelled', () => {
			// Arrange
			timer.schedule(task);
			// Act
			timer.cancel();
			vi.advanceTimersByTime(10 * 60 * 1000);
			// Assert
			expect(task).not.toHaveBeenCalled();
			expect(timer.attempts).toBe(1);
		});

		it('should do nothing when no task is pending', () => {
			// Act & Assert
			expect(() => timer.cancel()).not.toThrow();
			expect(timer.attempts).toBe(0);
		});
	});

	describe('reset', () => {
		it('should stop the pending task and restart the delay at 5 s when reset', () => {
			// Arrange
			timer.schedule(task);
			timer.schedule(task);
			vi.advanceTimersByTime(LOCAL_RECONNECT_MIN_DELAY_MS);
			expect(task).toHaveBeenCalledOnce();
			timer.schedule(task);
			// Act
			timer.reset();
			timer.schedule(task);
			vi.advanceTimersByTime(LOCAL_RECONNECT_MIN_DELAY_MS - 1);
			// Assert
			expect(timer.attempts).toBe(1);
			expect(task).toHaveBeenCalledOnce();
			vi.advanceTimersByTime(1);
			expect(task).toHaveBeenCalledTimes(2);
		});
	});
});
