import { format } from 'node:util';

import { describe, expect, it } from 'vitest';

import { hidePrivateValues } from '../../../platform/pluginCommands/answerPrivacy.js';
import type { Device } from '../../../roborockCommunication/models/index.js';
import { asPartial, asType } from '../../helpers/testUtils.js';

const DUID = '3dRPxKq7bNvT0mWcYhLa9E';
const SERIAL = 'R50BRD23401234';
const PRIVATE_VALUES = [
	SERIAL,
	'ABC99887766',
	'SPEC55443322',
	'x8Kd02LmQpZr7TnA',
	'jane.doe@example.org',
	'rr0196a1:Zm9vYmFyYmF6cXV4:0123456789abcdef',
	'rr650e8400e29b',
	'6Bq1uNkXe2Fh',
	'pQ9sWm3z',
	'Vt4rYc8n',
	'Lg7dJa2b',
];
const [sn, serialNumber, specSerial, localKey, username, token, rruid, u, s, h, k] = PRIVATE_VALUES;

const DEVICE = asType<Device>({
	duid: DUID,
	name: 'Robby',
	sn,
	serialNumber,
	localKey,
	specs: { serialNumber: specSerial },
	store: { userData: { username, token, rruid, rriot: { u, s, h, k } } },
});

const hide = (text: string): string => hidePrivateValues(text, [DEVICE]);

describe('hidePrivateValues', () => {
	it('should replace the device id with the vacuum name wherever it is', () => {
		expect(hide(`Clean mode for device ${DUID}:\nlegacy-map-v2-${DUID}.ppm`)).toBe(
			'Clean mode for device Robby:\nlegacy-map-v2-Robby.ppm',
		);
	});

	it('should keep a vacuum name with replacement characters as it is', () => {
		expect(hidePrivateValues(`id ${DUID}`, [{ ...DEVICE, name: "Robby $& $'" }])).toBe("id Robby $& $'");
	});

	it('should hide every known value in a status or custom answer', () => {
		const answer = `Response: ${JSON.stringify({ values: PRIVATE_VALUES, note: `id=${SERIAL};` }, null, 2)}`;

		const result = hide(answer);

		for (const value of PRIVATE_VALUES) expect(result).not.toContain(value);
		expect(result).toContain('[HIDDEN]');
	});

	it('should hide the Wi-Fi name and half of each address in a network answer', () => {
		const answer = [
			'  ssid:  Home WiFi 5G',
			'  ip:    192.168.1.23',
			'  mac:   b0:4a:39:1c:2d:3e',
			'  bssid: B0:4A:39:AA:BB:CC',
			'  rssi:  -52 dBm',
		].join('\n');

		expect(hide(answer)).toBe(
			[
				'  ssid:  [HIDDEN]',
				'  ip:    192.168.*.*',
				'  mac:   b0:4a:39:**:**:**',
				'  bssid: B0:4A:39:**:**:**',
				'  rssi:  -52 dBm',
			].join('\n'),
		);
	});

	it.each([0, 1, 2])('should hide the network values of a custom answer at escaping depth %s', (depth) => {
		let answer = JSON.stringify({
			ssid: 'My "Home" WiFi',
			wifiName: 'Second Net',
			ip: '192.168.1.23',
			bssid: 'b0:4a:39:aa:bb:cc',
			rssi: -50,
		});
		for (let level = 0; level < depth; level++) answer = JSON.stringify({ extra: answer });

		const result = hide(answer);

		for (const value of ['Home', 'Second Net', '1.23', 'aa:bb:cc']) expect(result).not.toContain(value);
		expect(result).toContain('192.168.*.*');
		expect(result).toContain('-50');
	});

	it('should hide a printed Wi-Fi name that has quotes and spaces', () => {
		expect(hide('  ssid:  Bob\'s "own" net')).toBe('  ssid:  [HIDDEN]');
	});

	it.each([
		'02.29.02',
		'02.04.01.12',
		'3.11.9',
		'192.168.1.256',
		'1.2.3.4.5',
		'the bssid of the router',
		'  ssid:  undefined',
	])('should leave "%s" as it is', (text) => {
		expect(hide(text)).toBe(text);
	});

	it.each([
		['http://192.168.1.23:80/x', 'http://192.168.*.*:80/x'],
		['The vacuum is at 10.0.12.254.', 'The vacuum is at 10.0.*.*.'],
	])('should mask the address in "%s"', (text, expected) => {
		expect(hide(text)).toBe(expected);
	});

	it('should hide the second half of an address written with dashes', () => {
		const result = hide('mac: B0-4A-39-AA-BB-CC');

		expect(result).toMatch(/^mac: B0-4A-39/);
		expect(result).not.toContain('AA-BB-CC');
	});

	it('should keep a room map and a status answer as they are', () => {
		const answer = JSON.stringify(
			{ rooms: [[16, '12345678', 12]], name: 'Kitchen', msg_seq: 458, clean_time: 1893, at: '12:34:56' },
			null,
			2,
		);

		expect(hide(answer)).toBe(answer);
	});

	it.each(['sn', 'serial_number', 'serialNumber', 'pwd', 'passwd', 'psk', 'email', 'username', 'PSK'])(
		'should hide the value of an unknown "%s" key',
		(key) => {
			const result = hide(JSON.stringify({ [key]: 'Unknown-Value-1', room: 'Kitchen' }));

			expect(result).not.toContain('Unknown-Value-1');
			expect(result).toContain('Kitchen');
		},
	);

	it.each(['token', 'password', 'local_key', 'localKey'])('should hide the value of a "%s" key', (key) => {
		const result = hide(JSON.stringify({ [key]: 'Unknown-Value-1', state: 8 }, null, 2));

		expect(result).not.toContain('Unknown-Value-1');
		expect(result).toContain('"state": 8');
	});

	it('should hide secrets inside a string field that holds JSON', () => {
		const inner = JSON.stringify({ sn: 'OtherSerial01', psk: 'wifi-secret-1', owner: username, id: DUID, fan: 102 });
		const answer = JSON.stringify({ extra: inner }, null, 2);

		const result = hide(answer);

		for (const value of ['OtherSerial01', 'wifi-secret-1', username, DUID]) expect(result).not.toContain(value);
		expect(result).toContain('fan\\":102');
	});

	it('should hide secrets of an object printed like the console does', () => {
		const result = hide(format('Summary:', { password: 'wifi-secret-1', sn, mac: 'b0:4a:39:1c:2d:3e' }));

		for (const value of ['wifi-secret-1', sn, '1c:2d:3e']) expect(result).not.toContain(value);
	});

	it('should hide an email address that is not the account', () => {
		expect(hide('shared with some.one+tag@mail.example.co.uk today')).toBe('shared with [HIDDEN] today');
	});

	it.each([
		['empty', ''],
		['short', '12'],
		['missing', undefined],
		['not a text', 123456789],
	])('should not damage the text when a value is %s', (_case, value) => {
		const device = asPartial<Device>({ duid: '', name: 'Robby', sn: asType<string>(value) });

		expect(hidePrivateValues('Battery 12%, id 123456789', [device])).toBe('Battery 12%, id 123456789');
	});

	it('should keep the text when there are no devices', () => {
		expect(hidePrivateValues('Start cleaning sent.', [])).toBe('Start cleaning sent.');
	});

	const nest = (value: unknown, depth: number): string => {
		let text = JSON.stringify(value);
		for (let level = 0; level < depth; level++) text = JSON.stringify({ extra: text });
		return text;
	};

	const PASSWORD_KEYS = ['password', 'passwd', 'pwd', 'psk', 'token', 'localKey', 'local_key', 'wifi_password'];

	it.each(PASSWORD_KEYS.flatMap((key) => [0, 1, 2, 3].map((depth) => ({ key, depth }))))(
		'should hide the whole "$key" value at escaping depth $depth',
		({ key, depth }) => {
			const result = hide(nest({ [key]: 'Head9"Mid9\\Tail9', state: 8 }, depth));

			for (const part of ['Head9', 'Mid9', 'Tail9']) expect(result).not.toContain(part);
			expect(result).toContain('state');
		},
	);

	it.each(['ends-with-backslash\\', 'ends-with-quote"', '"'])(
		'should keep the next field when a password is %s',
		(password) => {
			for (const depth of [0, 1, 2]) {
				const result = hide(nest({ password, room: 'Kitchen' }, depth));

				expect(result).not.toContain('ends-with');
				expect(result).toContain('Kitchen');
			}
		},
	);

	it('should hide a bare value in plain text and a number', () => {
		expect(hide('psk=wifiPass99&ssid=Home')).not.toContain('wifiPass99');
		expect(hide('{"pwd": 12345678}')).not.toContain('12345678');
	});

	it('should hide a value only once when it holds another private key', () => {
		expect(hide('password="abc token=xyz789"; state=1')).toBe('password="[PASSWORD_REDACTED]"; state=1');
	});

	it.each(['{"password": null}', '{"token": ""}', 'psk: undefined', '{"pwd": false}'])(
		'should leave %s as it is',
		(text) => {
			expect(hide(text)).toBe(text);
		},
	);

	it('should hide the rest of the answer when a quoted value is never closed', () => {
		for (const opening of ['"', "'"]) {
			expect(hide(`psk=${opening}cut-off secret, more`)).not.toContain('secret, more');
		}
		expect(hide("ssid='cut-off and more")).toBe("ssid='[HIDDEN]");
	});
});
