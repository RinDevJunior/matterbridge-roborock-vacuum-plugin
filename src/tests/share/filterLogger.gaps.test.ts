import { AnsiLogger, LogLevel } from 'matterbridge/logger';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FilterLogger, isLogEnabled } from '../../share/filterLogger.js';
import { asType, createMockLogger } from '../helpers/testUtils.js';

describe('FilterLogger threshold without a configured level (gaps)', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('should drop a debug message when the delegate is at ERROR and the global callback has no level', () => {
		// Arrange
		const delegate = createMockLogger();
		delegate.logLevel = LogLevel.ERROR;
		const filterLogger = new FilterLogger(delegate);
		vi.spyOn(AnsiLogger, 'getGlobalCallback').mockReturnValue(vi.fn());
		vi.spyOn(AnsiLogger, 'getGlobalCallbackLevel').mockReturnValue(asType<LogLevel>(undefined));
		vi.spyOn(AnsiLogger, 'getGlobalLogfile').mockReturnValue(undefined);

		// Act
		const enabled = filterLogger.isLevelEnabled(LogLevel.DEBUG);

		// Assert
		expect(enabled).toBe(false);
	});
});

describe('FilterLogger (gaps)', () => {
	let delegate: AnsiLogger;
	let filterLogger: FilterLogger;

	beforeEach(() => {
		vi.clearAllMocks();
		delegate = createMockLogger();
		delegate.logName = 'delegate-name';
		filterLogger = new FilterLogger(delegate);
	});

	it('should return the delegate logName when logName is read', () => {
		// Arrange
		delegate.logName = 'a';
		// Act
		const name = filterLogger.logName;
		// Assert
		expect(name).toBe('a');
	});

	it('should write the logName through to the delegate when logName is set', () => {
		// Arrange
		// Act
		filterLogger.logName = 'b';
		// Assert
		expect(delegate.logName).toBe('b');
	});

	describe('level gate', () => {
		beforeEach(() => {
			vi.spyOn(AnsiLogger, 'getGlobalCallback').mockReturnValue(undefined);
			vi.spyOn(AnsiLogger, 'getGlobalCallbackLevel').mockReturnValue(undefined);
			vi.spyOn(AnsiLogger, 'getGlobalLogfile').mockReturnValue(undefined);
			vi.spyOn(AnsiLogger, 'getGlobalLogfileLevel').mockReturnValue(undefined);
			delegate.logLevel = LogLevel.INFO;
		});

		afterEach(() => {
			vi.restoreAllMocks();
		});

		it('should not forward a debug message when the delegate level is INFO', () => {
			// Arrange
			// Act
			filterLogger.log(LogLevel.DEBUG, 'debug line');
			// Assert
			expect(delegate.log).not.toHaveBeenCalled();
		});

		it.each([LogLevel.INFO, LogLevel.NOTICE, LogLevel.WARN, LogLevel.ERROR])(
			'should forward a %s message when the delegate level is INFO',
			(level) => {
				// Arrange
				// Act
				filterLogger.log(level, 'line');
				// Assert
				expect(delegate.log).toHaveBeenCalledWith(level, 'line');
			},
		);

		it('should not forward any message when the delegate level is NONE', () => {
			// Arrange
			delegate.logLevel = LogLevel.NONE;
			// Act
			filterLogger.log(LogLevel.FATAL, 'fatal line');
			filterLogger.log(LogLevel.ERROR, 'error line');
			// Assert
			expect(delegate.log).not.toHaveBeenCalled();
		});

		it('should forward a debug message when the delegate level is undefined', () => {
			// Arrange
			delegate.logLevel = asType<LogLevel>(undefined);
			// Act
			filterLogger.log(LogLevel.DEBUG, 'debug line');
			// Assert
			expect(delegate.log).toHaveBeenCalledWith(LogLevel.DEBUG, 'debug line');
		});

		it('should forward a debug message when the global callback is set at DEBUG', () => {
			// Arrange
			vi.spyOn(AnsiLogger, 'getGlobalCallback').mockReturnValue(vi.fn());
			vi.spyOn(AnsiLogger, 'getGlobalCallbackLevel').mockReturnValue(LogLevel.DEBUG);
			// Act
			filterLogger.log(LogLevel.DEBUG, 'debug line');
			// Assert
			expect(delegate.log).toHaveBeenCalledWith(LogLevel.DEBUG, 'debug line');
		});

		it('should forward a debug message when the global log file is set at DEBUG', () => {
			// Arrange
			vi.spyOn(AnsiLogger, 'getGlobalLogfile').mockReturnValue('fake-log-file.log');
			vi.spyOn(AnsiLogger, 'getGlobalLogfileLevel').mockReturnValue(LogLevel.DEBUG);
			// Act
			filterLogger.log(LogLevel.DEBUG, 'debug line');
			// Assert
			expect(delegate.log).toHaveBeenCalledWith(LogLevel.DEBUG, 'debug line');
		});

		it('should not forward a debug message when the global callback is set at ERROR', () => {
			// Arrange
			vi.spyOn(AnsiLogger, 'getGlobalCallback').mockReturnValue(vi.fn());
			vi.spyOn(AnsiLogger, 'getGlobalCallbackLevel').mockReturnValue(LogLevel.ERROR);
			// Act
			filterLogger.log(LogLevel.DEBUG, 'debug line');
			// Assert
			expect(delegate.log).not.toHaveBeenCalled();
		});

		it('should not forward an info message when the global log file is set at ERROR', () => {
			// Arrange
			delegate.logLevel = LogLevel.ERROR;
			vi.spyOn(AnsiLogger, 'getGlobalLogfile').mockReturnValue('fake-log-file.log');
			vi.spyOn(AnsiLogger, 'getGlobalLogfileLevel').mockReturnValue(LogLevel.ERROR);
			// Act
			filterLogger.log(LogLevel.INFO, 'info line');
			// Assert
			expect(delegate.log).not.toHaveBeenCalled();
		});

		it('should not touch parameters when the message level is off', () => {
			// Arrange
			const trap: Record<string, unknown> = {};
			Object.defineProperty(trap, 'value', {
				enumerable: true,
				get: () => {
					throw new Error('parameter was processed');
				},
			});
			// Act
			filterLogger.log(LogLevel.DEBUG, 'debug line', trap);
			// Assert
			expect(delegate.log).not.toHaveBeenCalled();
		});

		it('should keep secrets redacted and the email visible when sanitizeSensitiveLogs is false', () => {
			// Arrange
			const unsanitized = new FilterLogger(delegate, false);
			// Act
			unsanitized.log(LogLevel.INFO, 'token: FAKE-TOKEN email fake@example.com');
			// Assert
			expect(delegate.log).toHaveBeenCalledWith(LogLevel.INFO, 'token: [TOKEN_REDACTED] email fake@example.com');
		});

		it('should redact secrets and the email when sanitizeSensitiveLogs is true', () => {
			// Arrange
			const sanitized = new FilterLogger(delegate, true);
			// Act
			sanitized.log(LogLevel.INFO, 'token: FAKE-TOKEN email fake@example.com');
			// Assert
			expect(delegate.log).toHaveBeenCalledWith(LogLevel.INFO, 'token: [TOKEN_REDACTED] email [EMAIL_REDACTED]');
		});

		it('should not forward an email inside a parameter object when sanitizeSensitiveLogs is true', () => {
			// Arrange
			// Known gap: filterSensitive returns String(object) ('[object Object]') when it redacts an object,
			// so the email is gone but the object content is lost too. Only the email absence is asserted here.
			const sanitized = new FilterLogger(delegate, true);
			// Act
			sanitized.log(LogLevel.INFO, 'account', { email: 'fake@example.com' });
			// Assert
			expect(JSON.stringify(vi.mocked(delegate.log).mock.calls)).not.toContain('fake@example.com');
		});

		it('should redact a secret key inside a parameter object even when sanitizeSensitiveLogs is false', () => {
			// Arrange
			const unsanitized = new FilterLogger(delegate, false);
			// Act
			unsanitized.log(LogLevel.INFO, 'device', { localKey: 'FAKE-LOCAL-KEY' });
			// Assert
			expect(delegate.log).toHaveBeenCalledWith(LogLevel.INFO, 'device', { localKey: '[REDACTED]' });
		});

		it('should redact the same way on two logs in a row', () => {
			// Arrange
			const sanitized = new FilterLogger(delegate, true);
			// Act
			sanitized.log(LogLevel.INFO, 'token: FAKE-TOKEN');
			sanitized.log(LogLevel.INFO, 'token: FAKE-TOKEN');
			// Assert
			const calls = vi.mocked(delegate.log).mock.calls;
			expect(calls).toHaveLength(2);
			expect(calls[0]).toEqual(calls[1]);
			expect(calls[1][1]).toBe('token: [TOKEN_REDACTED]');
		});

		it('should report a plain logger as enabled for any level', () => {
			// Arrange
			// Act
			const enabled = isLogEnabled(delegate, LogLevel.DEBUG);
			// Assert
			expect(enabled).toBe(true);
		});

		it('should follow the level gate when the logger is a FilterLogger', () => {
			// Arrange
			// Act
			const debugEnabled = isLogEnabled(filterLogger, LogLevel.DEBUG);
			const infoEnabled = isLogEnabled(filterLogger, LogLevel.INFO);
			// Assert
			expect(debugEnabled).toBe(false);
			expect(infoEnabled).toBe(true);
		});
	});
});
