import { stripVTControlCharacters } from 'node:util';

import type { Device } from '../roborockCommunication/models/index.js';

const SECRET_KEYS =
	'localKey|local_key|authToken|token|rriot|authorization|mqttPassword|password|verificationCode|x-mercy-ks|x-mercy-k';
const SECRET_KEY_NAME = new RegExp(`^(?:${SECRET_KEYS})$`, 'i');
const SECRET_HINT = new RegExp(`${SECRET_KEYS}|Hawk id=|rr/m/`, 'i');
const SECRET_ASSIGNMENT = new RegExp(`(?<![\\w-])(["']?)(${SECRET_KEYS})\\1\\s*[:=]\\s*`, 'gi');
const REDACTION_LABEL = /^\[[A-Z_]*REDACTED\]/;
const HAWK_HEADER = /Hawk id="[^\r\n]*/g;
const MQTT_TOPIC = /\brr\/m\/([io])\/[^/\s'"]+\/[^/\s'"]+/g;

interface HttpError extends Error {
	code?: string | number;
	config?: { method?: string; url?: string };
	request?: unknown;
	response?: { status?: number };
}

interface Redaction {
	length: number;
	replacement: string;
}

function labelFor(key: string): string {
	const lower = key.toLowerCase();
	if (lower === 'token' || lower === 'authtoken') return '[TOKEN_REDACTED]';
	if (lower === 'password' || lower === 'mqttpassword') return '[PASSWORD_REDACTED]';
	if (lower === 'verificationcode') return '[VERIFICATION_CODE_REDACTED]';
	return '[REDACTED]';
}

function bracketEnd(text: string): number {
	const open = text[0];
	const close = open === '{' ? '}' : ']';
	let depth = 0;
	let quote: string | undefined;
	for (let index = 0; index < text.length; index++) {
		const char = text[index];
		if (quote) {
			if (char === '\\') index++;
			else if (char === quote) quote = undefined;
		} else if (char === '"' || char === "'") {
			quote = char;
		} else if (char === open) {
			depth++;
		} else if (char === close) {
			depth--;
			if (depth === 0) return index + 1;
		}
	}
	return text.length;
}

function quotedEnd(text: string, quote: string): number {
	for (let index = 1; index < text.length; index++) {
		if (text[index] === '\\') index++;
		else if (text[index] === quote) return index + 1;
	}
	return text.length;
}

function redactValue(rest: string, key: string): Redaction | undefined {
	if (
		rest === '' ||
		rest.startsWith('<') ||
		rest.startsWith('undefined') ||
		rest.startsWith('null') ||
		REDACTION_LABEL.test(rest)
	) {
		return undefined;
	}
	const label = labelFor(key);
	if (rest[0] === '{' || rest[0] === '[') {
		return { length: bracketEnd(rest), replacement: label };
	}
	if (rest[0] === '"' || rest[0] === "'") {
		if (rest[1] === rest[0]) return undefined;
		return { length: quotedEnd(rest, rest[0]), replacement: `${rest[0]}${label}${rest[0]}` };
	}
	const pattern = key.toLowerCase() === 'authorization' ? /^[^\r\n]+/ : /^[^\s,&;}\])'"]+/;
	const match = pattern.exec(rest);
	return match ? { length: match[0].length, replacement: label } : undefined;
}

export function redactSecretText(text: string): string {
	if (!SECRET_HINT.test(text)) return text;

	const plain = stripVTControlCharacters(text);
	let result = '';
	let cursor = 0;
	SECRET_ASSIGNMENT.lastIndex = 0;
	for (let match = SECRET_ASSIGNMENT.exec(plain); match; match = SECRET_ASSIGNMENT.exec(plain)) {
		const start = SECRET_ASSIGNMENT.lastIndex;
		const redaction = redactValue(plain.slice(start), match[2]);
		if (!redaction) continue;
		const end = start + redaction.length;
		result += plain.slice(cursor, start) + redaction.replacement;
		cursor = end;
		SECRET_ASSIGNMENT.lastIndex = end;
	}
	result += plain.slice(cursor);

	const redacted = result.replace(HAWK_HEADER, 'Hawk [REDACTED]').replace(MQTT_TOPIC, 'rr/m/$1/[REDACTED]/[REDACTED]');
	return redacted !== plain ? redacted : text;
}

export function redactSecrets(value: unknown, ancestors = new Set<object>()): unknown {
	if (typeof value === 'string') return redactSecretText(value);
	if (typeof value !== 'object' || value === null || ArrayBuffer.isView(value)) return value;
	if (value instanceof Error) return safeError(value);
	if (ancestors.has(value)) return '[Circular]';

	ancestors.add(value);
	const entries: [string, unknown][] = [];
	let changed = false;
	for (const [key, item] of Object.entries(value)) {
		const isSecret = SECRET_KEY_NAME.test(key) && item !== undefined && item !== null && item !== '';
		const next = isSecret ? labelFor(key) : redactSecrets(item, ancestors);
		if (next !== item) changed = true;
		entries.push([key, next]);
	}
	ancestors.delete(value);

	if (!changed) return value;
	return Array.isArray(value) ? entries.map(([, item]) => item) : Object.fromEntries(entries);
}

function safeError(error: Error): Error {
	const { config, request, response } = error as HttpError;
	if (
		config === undefined &&
		request === undefined &&
		response === undefined &&
		redactSecretText(error.message) === error.message
	) {
		return error;
	}

	const safe = new Error(describeError(error));
	safe.name = error.name;
	const stackLines = (error.stack ?? '').split('\n').filter((line) => line.trim().startsWith('at '));
	safe.stack = [`${safe.name}: ${safe.message}`, ...stackLines].join('\n');
	return safe;
}

export function describeError(error: unknown): string {
	if (!(error instanceof Error)) return redactSecretText(String(error));

	const httpError = error as HttpError;
	const parts = [
		error.message,
		httpError.code !== undefined ? `code=${String(httpError.code)}` : '',
		httpError.response?.status !== undefined ? `status=${String(httpError.response.status)}` : '',
		httpError.config?.url ? `url=${(httpError.config.method ?? 'GET').toUpperCase()} ${httpError.config.url}` : '',
	];
	return redactSecretText(parts.filter(Boolean).join(' '));
}

export function summarizeDevice(device: Device): string {
	return `${device.name} (model: ${device.specs.model}, protocol: ${device.pv}, firmware: ${device.fv})`;
}
