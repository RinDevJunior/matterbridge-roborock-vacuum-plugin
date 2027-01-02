import type { Device } from '../../roborockCommunication/models/index.js';
import { redactSecretText } from '../../share/logSafety.js';

const HIDDEN = '[HIDDEN]';
const MIN_SECRET_LENGTH = 6;
const PRIVATE_KEY =
	'[\\w-]{0,64}(?:password|passwd|pwd|psk|token|local_?key)[\\w-]{0,32}|sn|serial_?number|email|username|ssid|wifi_?name';
// The key is quoted (possibly escaped, when it is JSON inside a string) or a whole word of plain text
const PRIVATE_ASSIGNMENT = new RegExp(`(?:(\\\\*["'])|(?<![\\w-]))(?:${PRIVATE_KEY})\\1\\s*[:=]\\s*`, 'gi');
const QUOTE = /^\\*["']/;
const BARE_VALUE = /^(?!(?:null|undefined|true|false)\b)[^\s,&;{}[\]()<>'"\\]+/;
// The lengths are limited, so that a long answer cannot make the search slow
const EMAIL = /[\w.+-]{1,64}@[\w-]{1,63}(?:\.[\w-]{1,63})+/g;
const MAC_ADDRESS = /\b([0-9a-f]{2}([:-])[0-9a-f]{2}\2[0-9a-f]{2})(?:\2[0-9a-f]{2}){3}\b/gi;
// network-info prints the name without quotes, and it can hold spaces
const WIFI_NAME_LINE = /^([ \t]*ssid:[ \t]*)(?!undefined$)\S.*$/gim;
const OCTET = '(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)';
const IP_ADDRESS = new RegExp(`(?<![\\w.])((?:${OCTET}\\.){2})${OCTET}\\.${OCTET}(?!\\.?\\w)`, 'g');

function privateValues(device: Device): unknown[] {
	const userData = device.store?.userData;
	return [
		device.sn,
		device.serialNumber,
		device.specs?.serialNumber,
		device.localKey,
		userData?.username,
		userData?.token,
		userData?.rruid,
		userData?.rriot?.u,
		userData?.rriot?.s,
		userData?.rriot?.h,
		userData?.rriot?.k,
	];
}

/**
 * Length of a quoted value. A quote with n backslashes in front opens it; only a quote with the same level of
 * escaping closes it, so quotes and backslashes that belong to the value do not end it.
 */
function quotedLength(text: string, start: number, opening: string): number {
	const escapes = opening.length - 1;
	const quote = opening[escapes];
	for (let index = text.indexOf(quote, start); index !== -1; index = text.indexOf(quote, index + 1)) {
		let backslashes = 0;
		while (text[index - backslashes - 1] === '\\') backslashes++;
		if (backslashes % (2 * escapes + 2) === escapes) return index - escapes - start;
	}
	return text.length - start;
}

function hidePrivateKeys(text: string): string {
	let result = '';
	let cursor = 0;
	for (const match of text.matchAll(PRIVATE_ASSIGNMENT)) {
		let start = match.index + match[0].length;
		if (start < cursor) continue;
		const rest = text.slice(start);
		const opening = QUOTE.exec(rest)?.[0];
		if (opening) start += opening.length;
		const length = opening ? quotedLength(text, start, opening) : (BARE_VALUE.exec(rest)?.[0].length ?? 0);
		if (length === 0) continue;
		result += text.slice(cursor, start) + HIDDEN;
		cursor = start + length;
	}
	return result + text.slice(cursor);
}

/** Removes device ids, serial numbers, keys, emails, Wi-Fi names and the second half of network addresses from a command answer. */
export function hidePrivateValues(text: string, devices: readonly Device[]): string {
	let result = text;
	for (const { duid, name } of devices) {
		if (duid) result = result.replaceAll(duid, () => name);
	}
	for (const value of devices.flatMap(privateValues)) {
		if (typeof value === 'string' && value.length >= MIN_SECRET_LENGTH) result = result.replaceAll(value, HIDDEN);
	}
	result = hidePrivateKeys(result.replace(WIFI_NAME_LINE, `$1${HIDDEN}`))
		.replace(EMAIL, HIDDEN)
		.replace(MAC_ADDRESS, '$1:**:**:**')
		.replace(IP_ADDRESS, '$1*.*');
	return redactSecretText(result);
}
