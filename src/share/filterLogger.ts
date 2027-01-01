import { AnsiLogger, LogLevel } from 'matterbridge/logger';

import { sensitiveDataRegexReplacements } from '../constants/sensitiveDataRegexReplacements.js';
import { redactSecrets } from './logSafety.js';

const SENSITIVE_PATTERNS = Object.entries(sensitiveDataRegexReplacements).map(
	([pattern, replacement]) => [new RegExp(pattern, 'g'), replacement] as const,
);
const LEVEL_ORDER: string[] = [
	LogLevel.DEBUG,
	LogLevel.INFO,
	LogLevel.NOTICE,
	LogLevel.WARN,
	LogLevel.ERROR,
	LogLevel.FATAL,
];

function passes(level: LogLevel, threshold: LogLevel | undefined): boolean {
	const required = LEVEL_ORDER.indexOf(threshold ?? '');
	return required >= 0 && LEVEL_ORDER.indexOf(level) >= required;
}

export class FilterLogger extends AnsiLogger {
	constructor(
		readonly delegate: AnsiLogger,
		readonly sanitizeSensitiveLogs = true,
	) {
		super({
			extLog: delegate,
			logTimestampFormat: delegate.logTimestampFormat,
			logCustomTimestampFormat: delegate.logCustomTimestampFormat,
		});
	}

	public override get logLevel(): LogLevel {
		return this.delegate.logLevel;
	}
	public override set logLevel(logLevel: LogLevel) {
		this.delegate.logLevel = logLevel;
	}

	public override get logName(): string {
		return this.delegate.logName;
	}
	public override set logName(logName: string) {
		this.delegate.logName = logName;
	}

	public isLevelEnabled(level: LogLevel): boolean {
		const configured = this.delegate.logLevel;
		// Matterbridge's web log and log file listen at their own level; the plugin logger has no `extLog`.
		return (
			configured === undefined ||
			passes(level, configured) ||
			(AnsiLogger.getGlobalCallback() !== undefined && passes(level, AnsiLogger.getGlobalCallbackLevel())) ||
			(AnsiLogger.getGlobalLogfile() !== undefined && passes(level, AnsiLogger.getGlobalLogfileLevel()))
		);
	}

	public override log(level: LogLevel, message: string, ...parameters: unknown[]): void {
		if (!this.isLevelEnabled(level)) return;

		const safeMessage = redactSecrets(message) as string;
		const safeParameters = parameters.map((p) => redactSecrets(p));
		if (!this.sanitizeSensitiveLogs) {
			this.delegate.log(level, safeMessage, ...safeParameters);
			return;
		}

		// Filter the log message and parameters
		const filteredMessage = this.filterSensitive(safeMessage);
		const filteredParameters = safeParameters.map((p) => this.filterSensitive(p));

		// Call the delegate directly (not super.log) to avoid double-logging
		this.delegate.log(level, filteredMessage, ...filteredParameters);
	}

	private filterSensitive<T>(value: T): string | T {
		const str = String(value);
		const filtered = this.filterString(str);
		let jsonFiltered = str;
		try {
			jsonFiltered = this.filterString(JSON.stringify(value));
		} catch {
			/* empty */
		}
		const redacted = filtered !== str || jsonFiltered !== JSON.stringify(value);
		return redacted ? filtered : value;
	}

	private filterString(value: string): string {
		let filtered = value;
		for (const [regex, replacement] of SENSITIVE_PATTERNS) {
			filtered = filtered.replace(regex, replacement);
		}
		return filtered;
	}
}

export function isLogEnabled(logger: AnsiLogger, level: LogLevel): boolean {
	return !(logger instanceof FilterLogger) || logger.isLevelEnabled(level);
}
