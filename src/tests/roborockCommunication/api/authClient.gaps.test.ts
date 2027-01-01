import type { AxiosInstance, AxiosResponse, AxiosStatic, InternalAxiosRequestConfig } from 'axios';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { RoborockAuthenticateApi } from '../../../roborockCommunication/api/authClient.js';
import { asType, createMockLogger } from '../../helpers/testUtils.js';

const EMAIL = 'user@example.com';
const LOGIN_CODE_URL = 'api/v4/auth/email/login/code';

/**
 * Axios stub: `post` answers by URL with the given payload as `response.data`.
 * Shape of each payload mirrors the Roborock API envelope (`{ data: ... }` or `{ code, msg }`).
 * Interceptors are captured so tests can run the HTTP logger directly.
 */
function createAxiosStub(postResponses: Record<string, unknown>) {
	const post = vi.fn(async (url: string, _data?: unknown, _config?: unknown) => ({ data: postResponses[url] }));
	const requestInterceptors: ((config: InternalAxiosRequestConfig) => InternalAxiosRequestConfig)[] = [];
	const responseInterceptors: ((response: AxiosResponse) => AxiosResponse)[] = [];
	const instance = asType<AxiosInstance>({
		post,
		get: vi.fn(),
		interceptors: {
			request: {
				use: vi.fn((fn: (config: InternalAxiosRequestConfig) => InternalAxiosRequestConfig) => {
					requestInterceptors.push(fn);
					return requestInterceptors.length - 1;
				}),
			},
			response: {
				use: vi.fn((fn: (response: AxiosResponse) => AxiosResponse) => {
					responseInterceptors.push(fn);
					return responseInterceptors.length - 1;
				}),
			},
		},
	});
	return { instance, post, requestInterceptors, responseInterceptors };
}

function createFactory(instance: AxiosInstance): AxiosStatic {
	return asType<AxiosStatic>({ create: vi.fn(() => instance) });
}

function baseUrlResponse(url: string, country?: string, countrycode?: string) {
	return { data: { url, country, countrycode } };
}

function getLoginCodeParams(post: ReturnType<typeof createAxiosStub>['post']): Record<string, unknown> | undefined {
	const loginCall = post.mock.calls.find(([url]) => url === LOGIN_CODE_URL);
	const config = loginCall?.[2];
	return asType<{ params?: Record<string, unknown> } | undefined>(config)?.params;
}

describe('RoborockAuthenticateApi request error handler (gaps)', () => {
	it('should reject with the original error when the request error handler runs', async () => {
		// Arrange
		const mockLogger = createMockLogger();
		const stub = createAxiosStub({});
		const api = new RoborockAuthenticateApi(mockLogger, createFactory(stub.instance));
		await api['apiForUser'](EMAIL);
		const onRejected = vi.mocked(stub.instance.interceptors.request.use).mock.calls.find(([, handler]) => handler)?.[1];
		if (typeof onRejected !== 'function') {
			throw new Error('request error handler was not registered');
		}
		const error = new Error('boom');

		// Act & Assert
		await expect(onRejected(error)).rejects.toBe(error);
	});
});

describe('RoborockAuthenticateApi (gap coverage)', () => {
	let mockLogger: ReturnType<typeof createMockLogger>;

	beforeEach(() => {
		vi.clearAllMocks();
		mockLogger = createMockLogger();
	});

	describe('loginWithCodeV4 country fallback', () => {
		it('should send Russia and RU when base URL is a ruiot host and no country is cached', async () => {
			// Arrange
			const { instance, post } = createAxiosStub({
				'api/v1/getUrlByEmail': baseUrlResponse('https://ruiot.example'),
				'api/v3/key/sign': { data: { k: 'signed' } },
				[LOGIN_CODE_URL]: { data: { token: 'tok' } },
			});
			const api = new RoborockAuthenticateApi(
				mockLogger,
				createFactory(instance),
				'session-1',
				'https://ruiot.example',
			);

			// Act
			await api.loginWithCodeV4(EMAIL, '123456');

			// Assert
			expect(getLoginCodeParams(post)).toEqual(expect.objectContaining({ country: 'Russia', countryCode: 'RU' }));
		});

		it('should send empty country and country code when base URL matches no known host', async () => {
			// Arrange
			const { instance, post } = createAxiosStub({
				'api/v1/getUrlByEmail': baseUrlResponse('https://example.com'),
				'api/v3/key/sign': { data: { k: 'signed' } },
				[LOGIN_CODE_URL]: { data: { token: 'tok' } },
			});
			const api = new RoborockAuthenticateApi(mockLogger, createFactory(instance), 'session-1', 'https://example.com');

			// Act
			await api.loginWithCodeV4(EMAIL, '123456');

			// Assert
			expect(getLoginCodeParams(post)).toEqual(expect.objectContaining({ country: '', countryCode: '' }));
		});

		it('should keep the cached country and fill only the missing country code', async () => {
			// Arrange: country cached from base URL lookup, country code absent
			const { instance, post } = createAxiosStub({
				'api/v1/getUrlByEmail': baseUrlResponse('https://euiot.example', 'Austria', undefined),
				'api/v3/key/sign': { data: { k: 'signed' } },
				[LOGIN_CODE_URL]: { data: { token: 'tok' } },
			});
			const api = new RoborockAuthenticateApi(
				mockLogger,
				createFactory(instance),
				'session-1',
				'https://euiot.example',
			);

			// Act
			await api.loginWithCodeV4(EMAIL, '123456');

			// Assert
			expect(getLoginCodeParams(post)).toEqual(expect.objectContaining({ country: 'Austria', countryCode: 'DE' }));
		});
	});

	describe('error envelopes without msg', () => {
		it('should reject with an empty message when base URL lookup returns no data', async () => {
			// Arrange
			const { instance } = createAxiosStub({ 'api/v1/getUrlByEmail': { code: 500 } });
			const api = new RoborockAuthenticateApi(mockLogger, createFactory(instance), 'session-1');

			// Act & Assert
			await expect(api.loginWithPassword(EMAIL, 'pw')).rejects.toThrow('Failed to retrieve base URL: ');
		});

		it('should reject with the code when password login returns no user data', async () => {
			// Arrange
			const { instance } = createAxiosStub({
				'api/v1/getUrlByEmail': baseUrlResponse('https://usiot.example'),
				'api/v1/login': { code: 500 },
			});
			const api = new RoborockAuthenticateApi(mockLogger, createFactory(instance), 'session-1');

			// Act & Assert
			await expect(api.loginWithPassword(EMAIL, 'pw')).rejects.toThrow('Authentication failed:  code: 500');
		});

		it('should reject with the code when code login returns no user data', async () => {
			// Arrange
			const { instance } = createAxiosStub({
				'api/v1/getUrlByEmail': baseUrlResponse('https://usiot.example'),
				'api/v3/key/sign': { data: { k: 'signed' } },
				[LOGIN_CODE_URL]: { code: 500 },
			});
			const api = new RoborockAuthenticateApi(mockLogger, createFactory(instance), 'session-1');

			// Act & Assert
			await expect(api.loginWithCodeV4(EMAIL, '123456')).rejects.toThrow('Authentication failed:  code: 500');
		});

		it('should reject with an empty message when key signing returns no key', async () => {
			// Arrange
			const { instance } = createAxiosStub({
				'api/v1/getUrlByEmail': baseUrlResponse('https://usiot.example'),
				'api/v3/key/sign': { code: 500 },
			});
			const api = new RoborockAuthenticateApi(mockLogger, createFactory(instance), 'session-1');

			// Act & Assert
			await expect(api.loginWithCodeV4(EMAIL, '123456')).rejects.toThrow('Failed to sign key: ');
		});
	});

	describe('log safety', () => {
		function debugText(): string {
			return vi
				.mocked(mockLogger.debug)
				.mock.calls.map((call) => call.join(' '))
				.join('\n');
		}

		it('should log no password, login code or header value from the HTTP logger', async () => {
			// Arrange
			const { instance, requestInterceptors, responseInterceptors } = createAxiosStub({});
			const api = new RoborockAuthenticateApi(mockLogger, createFactory(instance), 'session-1', 'https://base.example');
			await api['apiForUser'](EMAIL);
			const request = asType<InternalAxiosRequestConfig>({
				method: 'post',
				url: LOGIN_CODE_URL,
				headers: { Authorization: 'FAKE-AUTH-HEADER' },
				data: { password: 'FAKE-PASSWORD', code: 'FAKE-LOGIN-CODE' },
				params: { code: 'FAKE-LOGIN-CODE' },
			});
			const response = asType<AxiosResponse>({
				status: 200,
				statusText: 'OK',
				headers: { Authorization: 'FAKE-AUTH-HEADER' },
				config: request,
				data: { token: 'FAKE-TOKEN', rriot: { u: 'FAKE-U' } },
			});

			// Act
			const sentRequest = requestInterceptors[0](request);
			const receivedResponse = responseInterceptors[0](response);

			// Assert
			expect(sentRequest).toBe(request);
			expect(receivedResponse).toBe(response);
			expect(mockLogger.debug).toHaveBeenCalled();
			const text = debugText();
			for (const secret of ['FAKE-PASSWORD', 'FAKE-LOGIN-CODE', 'FAKE-AUTH-HEADER', 'FAKE-TOKEN', 'FAKE-U']) {
				expect(text).not.toContain(secret);
			}
		});

		it('should log that the token is set and not its value when the username is missing', async () => {
			// Arrange
			const { instance } = createAxiosStub({});
			const api = new RoborockAuthenticateApi(mockLogger, createFactory(instance));
			api['loginWithAuthToken']('', 'FAKE-TOKEN');

			// Act
			const result = await api.getBasicHomeInfo();

			// Assert
			expect(result).toBeUndefined();
			const errorText = vi
				.mocked(mockLogger.error)
				.mock.calls.map((call) => call.join(' '))
				.join('\n');
			expect(errorText).toContain('authToken is set');
			expect(errorText).not.toContain('FAKE-TOKEN');
		});
	});

	describe('apiForUser default base URL', () => {
		it('should create the API instance with the constructor base URL when none is passed', async () => {
			// Arrange
			const { instance } = createAxiosStub({
				'api/v1/getUrlByEmail': baseUrlResponse('https://other.example'),
				'api/v1/login': { data: { token: 'tok' } },
			});
			const factory = createFactory(instance);
			const api = new RoborockAuthenticateApi(mockLogger, factory, 'session-1', 'https://custom.example');

			// Act
			await api.loginWithPassword(EMAIL, 'pw');

			// Assert
			expect(factory.create).toHaveBeenCalledWith(expect.objectContaining({ baseURL: 'https://custom.example' }));
		});
	});
});
