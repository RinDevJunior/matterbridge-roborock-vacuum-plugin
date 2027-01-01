import { inspect } from 'node:util';

import { debugStringify } from 'matterbridge/logger';
import { describe, expect, it } from 'vitest';

import { DeviceModel } from '../../roborockCommunication/models/deviceModel.js';
import type { Device, UserData } from '../../roborockCommunication/models/index.js';
import { describeError, redactSecrets, redactSecretText, summarizeDevice } from '../../share/logSafety.js';
import { asPartial, asType } from '../helpers/testUtils.js';

const ESC = '\u001b';
const colorRed = (text: string): string => `${ESC}[31m${text}${ESC}[0m`;

describe('logSafety edge cases (gaps)', () => {
	it('should redact a brace-delimited value up to its matching closing brace', () => {
		// Arrange
		const text = 'token={"a":{"b":1}} tail';

		// Act
		const result = redactSecretText(text);

		// Assert
		expect(result).toBe('token=[TOKEN_REDACTED] tail');
	});

	it('should skip an escaped quote inside a quoted bracket value when finding the end', () => {
		// Arrange
		const text = 'localKey=["a\\"b"] after';

		// Act
		const result = redactSecretText(text);

		// Assert
		expect(result).toBe('localKey=[REDACTED] after');
	});

	it('should leave the text unchanged when the secret assignment has no redactable value', () => {
		// Arrange
		const text = 'token=,abc';

		// Act
		const result = redactSecretText(text);

		// Assert
		expect(result).toBe('token=,abc');
	});

	it('should rebuild an HTTP error with only its message when the source error has no stack', () => {
		// Arrange
		const error = Object.assign(new Error('request failed'), {
			config: { method: 'get', url: 'https://api.example/x' },
		});
		error.stack = undefined;

		// Act
		const safe = asType<Error>(redactSecrets(error));

		// Assert
		expect(safe).toBeInstanceOf(Error);
		expect(safe.stack).toBe(`Error: ${safe.message}`);
	});
});
const colorGreen = (text: string): string => `${ESC}[32m${text}${ESC}[0m`;

function makeAxiosError(): Error {
	return Object.assign(new Error('Request failed with status code 401'), {
		name: 'AxiosError',
		code: 'ERR_BAD_REQUEST',
		config: {
			method: 'get',
			url: '/v1/user',
			headers: { Authorization: 'Hawk id="FAKE-U",s="FAKE-S"' },
			data: { password: 'FAKE-PW' },
		},
		request: { _header: 'Authorization: Hawk id="FAKE-U"' },
		response: { status: 401, data: { token: 'FAKE-TOKEN' } },
	});
}

describe('logSafety', () => {
	describe('redactSecretText', () => {
		describe('key and value forms', () => {
			it.each([
				{
					label: 'JSON localKey',
					input: '{"localKey":"FAKE-LOCAL-KEY"}',
					secret: 'FAKE-LOCAL-KEY',
					expected: '{"localKey":"[REDACTED]"}',
				},
				{
					label: 'inspect localKey',
					input: "{ localKey: 'FAKE-LOCAL-KEY' }",
					secret: 'FAKE-LOCAL-KEY',
					expected: "{ localKey: '[REDACTED]' }",
				},
				{
					label: 'password key=value keeps the rest',
					input: 'password=FAKE-PW&x=1',
					secret: 'FAKE-PW',
					expected: 'password=[PASSWORD_REDACTED]&x=1',
				},
				{
					label: 'verificationCode',
					input: 'verificationCode=FAKE-CODE',
					secret: 'FAKE-CODE',
					expected: 'verificationCode=[VERIFICATION_CODE_REDACTED]',
				},
				{
					label: 'authToken',
					input: 'authToken=FAKE-TOKEN',
					secret: 'FAKE-TOKEN',
					expected: 'authToken=[TOKEN_REDACTED]',
				},
				{ label: 'x-mercy-k', input: 'x-mercy-k: FAKE-K', secret: 'FAKE-K', expected: 'x-mercy-k: [REDACTED]' },
				{
					label: 'local_key',
					input: 'local_key=FAKE-LOCAL-KEY',
					secret: 'FAKE-LOCAL-KEY',
					expected: 'local_key=[REDACTED]',
				},
				{ label: 'token', input: 'token: FAKE-TOKEN', secret: 'FAKE-TOKEN', expected: 'token: [TOKEN_REDACTED]' },
			])('should redact $label value when the key is present', ({ input, secret, expected }) => {
				// Arrange
				// Act
				const result = redactSecretText(input);
				// Assert
				expect(result).toBe(expected);
				expect(result).not.toContain(secret);
			});
		});

		describe('colored output', () => {
			it('should redact a debugStringify object with secrets and remove the colors from the redacted output', () => {
				// Arrange
				const colored = debugStringify({
					localKey: 'FAKE-LOCAL-KEY',
					token: 'FAKE-TOKEN',
					rriot: { u: 'FAKE-U', s: 'FAKE-S', h: 'FAKE-H', k: 'FAKE-K', r: { a: 'https://api.example.invalid' } },
				});
				// Act
				const result = redactSecretText(colored);
				// Assert
				for (const secret of ['FAKE-LOCAL-KEY', 'FAKE-TOKEN', 'FAKE-U', 'FAKE-S', 'FAKE-H', 'FAKE-K']) {
					expect(result).not.toContain(secret);
				}
				expect(result).toContain('[REDACTED]');
				expect(result).toContain('[TOKEN_REDACTED]');
			});

			it('should redact a hand-colored key and value and drop the escape codes', () => {
				// Arrange
				const colored = `${colorRed('localKey')}: ${colorGreen("'FAKE-LOCAL-KEY'")}`;
				// Act
				const result = redactSecretText(colored);
				// Assert
				expect(result).toBe("localKey: '[REDACTED]'");
			});
		});

		describe('nested values', () => {
			it('should keep braces inside quoted strings from ending the rriot value early', () => {
				// Arrange
				const input = '{"rriot":{"u":"FAKE-U","note":"a}b{c","h":"FAKE-H"},"after":"kept"}';
				// Act
				const result = redactSecretText(input);
				// Assert
				expect(result).toBe('{"rriot":[REDACTED],"after":"kept"}');
				expect(result).not.toContain('FAKE-U');
				expect(result).not.toContain('FAKE-H');
			});

			it('should redact to the end of the text when the braces are unbalanced', () => {
				// Arrange
				const input = '{"rriot":{"u":"FAKE-U","s":"FAKE-S"';
				// Act
				const result = redactSecretText(input);
				// Assert
				expect(result).toBe('{"rriot":[REDACTED]');
				expect(result).not.toContain('FAKE-S');
			});
		});

		describe('Hawk and MQTT', () => {
			it('should redact the whole Authorization Hawk header line and keep the next line', () => {
				// Arrange
				const input = 'Authorization: Hawk id="FAKE-U",s="FAKE-S",ts="1",nonce="n",mac="m"\nnext line kept';
				// Act
				const result = redactSecretText(input);
				// Assert
				expect(result).toBe('Authorization: [REDACTED]\nnext line kept');
				expect(result).not.toContain('FAKE-U');
				expect(result).not.toContain('FAKE-S');
			});

			it('should redact a bare Hawk id value without a key', () => {
				// Arrange
				const input = 'Hawk id="FAKE-U",s="FAKE-S"';
				// Act
				const result = redactSecretText(input);
				// Assert
				expect(result).toBe('Hawk [REDACTED]');
			});

			it.each([
				{
					label: 'inbound topic',
					input: 'rr/m/i/FAKE-U/FAKE-USER/duid1',
					expected: 'rr/m/i/[REDACTED]/[REDACTED]/duid1',
				},
				{
					label: 'outbound wildcard topic',
					input: 'rr/m/o/FAKE-U/FAKE-USER/#',
					expected: 'rr/m/o/[REDACTED]/[REDACTED]/#',
				},
			])('should redact the user and user-name segments of an MQTT $label', ({ input, expected }) => {
				// Arrange
				// Act
				const result = redactSecretText(input);
				// Assert
				expect(result).toBe(expected);
				expect(result).not.toContain('FAKE-U/');
				expect(result).not.toContain('FAKE-USER');
			});
		});

		describe('no value to redact', () => {
			it('should return the same string with colors kept when no secret is present', () => {
				// Arrange
				const input = colorGreen('plain message');
				// Act
				const result = redactSecretText(input);
				// Assert
				expect(result).toBe(input);
			});

			it.each([
				{ label: 'a hint followed by nothing', input: 'Failed to authenticate with cached token:' },
				{ label: 'a hint word without a separator', input: 'cached token invalid' },
				{ label: 'a longer key that only starts with a hint', input: "tokentype: 'x'" },
			])('should return the text unchanged when it has $label', ({ input }) => {
				// Arrange
				// Act
				const result = redactSecretText(input);
				// Assert
				expect(result).toBe(input);
			});

			it.each([
				{ label: 'an empty quoted value', input: '"localKey":""' },
				{ label: 'undefined', input: 'localKey: undefined' },
				{ label: 'null', input: 'localKey: null' },
				{ label: 'a placeholder in angle brackets', input: 'password: <not provided>' },
			])('should leave the value unchanged when it is $label', ({ input }) => {
				// Arrange
				// Act
				const result = redactSecretText(input);
				// Assert
				expect(result).toBe(input);
			});

			it('should redact an unterminated quoted value to the end of the text', () => {
				// Arrange
				const input = "localKey: 'FAKE-LOCAL-KEY";
				// Act
				const result = redactSecretText(input);
				// Assert
				expect(result).toBe("localKey: '[REDACTED]'");
				expect(result).not.toContain('FAKE-LOCAL-KEY');
			});

			it('should redact an escaped quote inside a quoted value', () => {
				// Arrange
				const input = '"token":"FAKE-ESC\\"TAIL"';
				// Act
				const result = redactSecretText(input);
				// Assert
				expect(result).toBe('"token":"[TOKEN_REDACTED]"');
				expect(result).not.toContain('TAIL');
			});

			it('should return an empty string unchanged', () => {
				// Arrange
				// Act
				const result = redactSecretText('');
				// Assert
				expect(result).toBe('');
			});
		});

		it('should give the same result when redacting an already redacted text again', () => {
			// Arrange
			const input = '{"localKey":"FAKE-LOCAL-KEY","password":"FAKE-PW"}';
			const once = redactSecretText(input);
			// Act
			const twice = redactSecretText(once);
			// Assert
			expect(twice).toBe(once);
			expect(twice).toBe('{"localKey":"[REDACTED]","password":"[PASSWORD_REDACTED]"}');
		});
	});

	describe('redactSecrets', () => {
		it('should replace secret keys in nested objects and arrays and keep other values', () => {
			// Arrange
			const input = {
				user: { name: 'kept', token: 'FAKE-TOKEN', devices: [{ localKey: 'FAKE-LOCAL-KEY', id: 'd1' }] },
				note: 'fine',
			};
			// Act
			const result = redactSecrets(input);
			// Assert
			expect(result).toEqual({
				user: { name: 'kept', token: '[TOKEN_REDACTED]', devices: [{ localKey: '[REDACTED]', id: 'd1' }] },
				note: 'fine',
			});
		});

		it('should redact secrets in a top-level array', () => {
			// Arrange
			const input = [{ password: 'FAKE-PW' }, 'plain'];
			// Act
			const result = redactSecrets(input);
			// Assert
			expect(result).toEqual([{ password: '[PASSWORD_REDACTED]' }, 'plain']);
		});

		it('should not mutate the input object', () => {
			// Arrange
			const input = { user: { token: 'FAKE-TOKEN' } };
			// Act
			redactSecrets(input);
			// Assert
			expect(input.user.token).toBe('FAKE-TOKEN');
		});

		it('should return the same reference when no secret is present', () => {
			// Arrange
			const input = { a: 1, b: { c: 'x' } };
			// Act
			const result = redactSecrets(input);
			// Assert
			expect(result).toBe(input);
		});

		it('should return a marker instead of recursing forever when the object is circular', () => {
			// Arrange
			const circular: Record<string, unknown> = { name: 'a' };
			circular['self'] = circular;
			// Act
			const result = redactSecrets(circular);
			// Assert
			expect(result).toEqual({ name: 'a', self: '[Circular]' });
		});

		it('should return a Buffer unchanged by reference', () => {
			// Arrange
			const buffer = Buffer.from('abc');
			// Act
			const result = redactSecrets(buffer);
			// Assert
			expect(result).toBe(buffer);
		});

		it.each([
			{ label: 'a number', input: 42 },
			{ label: 'a boolean', input: true },
			{ label: 'null', input: null },
			{ label: 'undefined', input: undefined },
		])('should return $label unchanged', ({ input }) => {
			// Arrange
			// Act
			const result = redactSecrets(input);
			// Assert
			expect(result).toBe(input);
		});

		it('should keep empty, null and undefined secret values as they are', () => {
			// Arrange
			const input = { token: '', password: null, localKey: undefined };
			// Act
			const result = redactSecrets(input);
			// Assert
			expect(result).toBe(input);
			expect(result).toEqual({ token: '', password: null, localKey: undefined });
		});

		it('should return the same error instance when it has no request data and no secret in its message', () => {
			// Arrange
			const error = new Error('plain failure');
			// Act
			const result = redactSecrets(error);
			// Assert
			expect(result).toBe(error);
		});

		it('should strip the request, response and config data from an HTTP error', () => {
			// Arrange
			const error = makeAxiosError();
			// Act
			const result = redactSecrets(error);
			// Assert
			expect(result).not.toBe(error);
			const dumped = inspect(result, { depth: 10 });
			expect(dumped).not.toContain('FAKE-U');
			expect(dumped).not.toContain('FAKE-S');
			expect(dumped).not.toContain('FAKE-PW');
			expect(dumped).not.toContain('FAKE-TOKEN');
			expect(dumped).toContain('Request failed with status code 401');
		});

		it('should keep the error name and the stack frames of an HTTP error', () => {
			// Arrange
			const error = makeAxiosError();
			const originalFrames = (error.stack ?? '').split('\n').filter((line) => line.trim().startsWith('at '));
			// Act
			const result = asType<Error>(redactSecrets(error));
			// Assert
			expect(result.name).toBe('AxiosError');
			const resultFrames = (result.stack ?? '').split('\n').filter((line) => line.trim().startsWith('at '));
			expect(resultFrames).toEqual(originalFrames);
		});

		it('should redact a secret in the message of an error', () => {
			// Arrange
			const error = new Error('login failed password=FAKE-PW');
			// Act
			const result = asType<Error>(redactSecrets(error));
			// Assert
			expect(result.message).toBe('login failed password=[PASSWORD_REDACTED]');
			expect(result.message).not.toContain('FAKE-PW');
		});
	});

	describe('describeError', () => {
		it('should describe an HTTP error with message, code, status and method and url but no headers or data', () => {
			// Arrange
			const error = makeAxiosError();
			// Act
			const result = describeError(error);
			// Assert
			expect(result).toBe('Request failed with status code 401 code=ERR_BAD_REQUEST status=401 url=GET /v1/user');
			expect(result).not.toContain('FAKE-');
		});

		it('should default the method to GET when the config has a url but no method', () => {
			// Arrange
			const error = Object.assign(new Error('timeout'), { config: { url: '/v1/home' } });
			// Act
			const result = describeError(error);
			// Assert
			expect(result).toBe('timeout url=GET /v1/home');
		});

		it('should return the message only when the error has no extra fields', () => {
			// Arrange
			const error = new Error('plain failure');
			// Act
			const result = describeError(error);
			// Assert
			expect(result).toBe('plain failure');
		});

		it('should return the text of a non-Error value with secrets redacted', () => {
			// Arrange
			// Act
			const result = describeError('token: FAKE-TOKEN');
			// Assert
			expect(result).toBe('token: [TOKEN_REDACTED]');
		});

		it('should return the string form of undefined', () => {
			// Arrange
			// Act
			const result = describeError(undefined);
			// Assert
			expect(result).toBe('undefined');
		});
	});

	describe('summarizeDevice', () => {
		it('should summarize name, model, protocol and firmware without any secret', () => {
			// Arrange
			const device = asPartial<Device>({
				name: 'Fake Vacuum',
				pv: '1.0',
				fv: '02.00.00',
				localKey: 'FAKE-LOCAL-KEY',
				specs: asPartial<Device['specs']>({ model: DeviceModel.S5 }),
				store: asPartial<Device['store']>({ userData: asPartial<UserData>({ token: 'FAKE-TOKEN' }) }),
			});
			// Act
			const result = summarizeDevice(device);
			// Assert
			expect(result).toBe(`Fake Vacuum (model: ${DeviceModel.S5}, protocol: 1.0, firmware: 02.00.00)`);
			expect(result).not.toContain('FAKE-LOCAL-KEY');
			expect(result).not.toContain('FAKE-TOKEN');
		});
	});
});
