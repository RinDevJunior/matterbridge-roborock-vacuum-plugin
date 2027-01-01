import crypto from 'node:crypto';

import axios, { AxiosInstance, AxiosResponse, AxiosStatic, InternalAxiosRequestConfig } from 'axios';
import axiosRetry, { IAxiosRetryConfig } from 'axios-retry';
import { AnsiLogger, LogLevel } from 'matterbridge/logger';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RoborockIoTApi } from '../../../roborockCommunication/api/iotClient.js';
import { UserData } from '../../../roborockCommunication/models/index.js';
import { FilterLogger } from '../../../share/filterLogger.js';
import { asType, createMockLogger, setReadOnlyProperty } from '../../helpers/testUtils.js';

vi.mock('axios-retry', () => {
	const axiosRetryMock = Object.assign(vi.fn(), {
		exponentialDelay: vi.fn(),
		isNetworkOrIdempotentRequestError: vi.fn(() => false),
	});
	return { default: axiosRetryMock };
});

type RequestInterceptor = (config: InternalAxiosRequestConfig) => InternalAxiosRequestConfig;

type ResponseInterceptor = (response: AxiosResponse) => AxiosResponse;

function createAxiosStub(url = 'https://api.example/user/homes/1') {
	const requestInterceptors: RequestInterceptor[] = [];
	const responseInterceptors: ResponseInterceptor[] = [];
	const get = vi.fn();
	const post = vi.fn();
	const getUri = vi.fn(() => url);
	const instance = asType<AxiosInstance>({
		get,
		post,
		getUri,
		interceptors: {
			request: {
				use: vi.fn((fn: RequestInterceptor) => {
					requestInterceptors.push(fn);
					return requestInterceptors.length - 1;
				}),
			},
			response: {
				use: vi.fn((fn: ResponseInterceptor) => {
					responseInterceptors.push(fn);
					return responseInterceptors.length - 1;
				}),
			},
		},
	});
	return { instance, get, post, getUri, requestInterceptors, responseInterceptors };
}

function createUserData(): UserData {
	return asType<UserData>({
		rriot: { r: { a: 'https://api.example' }, u: 'uid', s: 'sec', h: 'hmac-key', k: 'k' },
	});
}

function getRetryConfig(): IAxiosRetryConfig {
	const config = vi.mocked(axiosRetry).mock.calls[0]?.[1];
	if (!config) {
		throw new Error('axiosRetry was not configured');
	}
	return config;
}

describe('RoborockIoTApi request handlers (gaps)', () => {
	let mockLogger: ReturnType<typeof createMockLogger>;

	beforeEach(() => {
		vi.clearAllMocks();
		mockLogger = createMockLogger();
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('should still sign the request when the api reference is missing', () => {
		// Arrange
		const stub = createAxiosStub();
		const factory = asType<AxiosStatic>({ create: vi.fn(() => stub.instance) });
		const client = new RoborockIoTApi(createUserData(), mockLogger, factory);
		setReadOnlyProperty(client, 'api', undefined);
		const interceptor = stub.requestInterceptors[0];
		if (!interceptor) {
			throw new Error('request interceptor was not registered');
		}
		const config = asType<InternalAxiosRequestConfig>({ headers: {}, url: '/user/homes/1' });

		// Act
		interceptor(config);

		// Assert
		expect(config.headers.Authorization).toEqual(expect.stringContaining('Hawk'));
	});

	it('should reject with the original error when the request error handler runs', async () => {
		// Arrange
		const stub = createAxiosStub();
		const factory = asType<AxiosStatic>({ create: vi.fn(() => stub.instance) });
		new RoborockIoTApi(createUserData(), mockLogger, factory);
		const onRejected = vi.mocked(stub.instance.interceptors.request.use).mock.calls.find(([, handler]) => handler)?.[1];
		if (typeof onRejected !== 'function') {
			throw new Error('request error handler was not registered');
		}
		const error = new Error('boom');

		// Act & Assert
		await expect(onRejected(error)).rejects.toBe(error);
	});
});

describe('RoborockIoTApi (gap coverage)', () => {
	let mockLogger: ReturnType<typeof createMockLogger>;
	let stub: ReturnType<typeof createAxiosStub>;
	let factory: AxiosStatic;

	beforeEach(() => {
		vi.clearAllMocks();
		mockLogger = createMockLogger();
		stub = createAxiosStub();
		factory = asType<AxiosStatic>({ create: vi.fn(() => stub.instance) });
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	describe('constructor', () => {
		it('should create the axios instance from the default axios factory when none is provided', () => {
			// Arrange
			const createSpy = vi.spyOn(axios, 'create').mockReturnValue(stub.instance);

			// Act
			new RoborockIoTApi(createUserData(), mockLogger);

			// Assert
			expect(createSpy).toHaveBeenCalledWith(expect.objectContaining({ baseURL: 'https://api.example' }));
		});

		it('should log an error with the thrown Error when axios-retry configuration throws', () => {
			// Arrange
			vi.mocked(axiosRetry).mockImplementationOnce(() => {
				throw new Error('retry-boom');
			});

			// Act
			new RoborockIoTApi(createUserData(), mockLogger, factory);

			// Assert
			expect(mockLogger.error).toHaveBeenCalledWith(expect.stringContaining('Failed to configure axios-retry'));
			expect(mockLogger.error).not.toHaveBeenCalledWith(expect.stringContaining('unknown'));
		});

		it('should log unknown when axios-retry configuration throws a falsy value', () => {
			// Arrange
			vi.mocked(axiosRetry).mockImplementationOnce(() => {
				throw asType<Error>(undefined);
			});

			// Act
			new RoborockIoTApi(createUserData(), mockLogger, factory);

			// Assert
			expect(mockLogger.error).toHaveBeenCalledWith('Failed to configure axios-retry: unknown');
		});
	});

	describe('retry condition', () => {
		beforeEach(() => {
			new RoborockIoTApi(createUserData(), mockLogger, factory);
		});

		it.each([
			{ name: 'ETIMEDOUT code', error: { code: 'ETIMEDOUT' }, expected: true },
			{ name: 'ECONNABORTED code', error: { code: 'ECONNABORTED' }, expected: true },
			{ name: 'ECONNRESET code', error: { code: 'ECONNRESET' }, expected: true },
			{ name: 'timeout message', error: { message: 'request timeout' }, expected: true },
			{ name: 'plain non-network error', error: {}, expected: false },
			{ name: 'undefined error', error: undefined, expected: false },
		])('should return $expected for $name', ({ error, expected }) => {
			// Arrange
			const retryCondition = asType<(err: unknown) => boolean>(getRetryConfig().retryCondition);

			// Act
			const result = retryCondition(error);

			// Assert
			expect(result).toBe(expected);
		});
	});

	describe('onRetry callback', () => {
		beforeEach(() => {
			new RoborockIoTApi(createUserData(), mockLogger, factory);
		});

		it('should log unknown when retry happens without an error', () => {
			// Arrange
			const onRetry = asType<(count: number, err: unknown, cfg: unknown) => void>(getRetryConfig().onRetry);

			// Act
			onRetry(1, undefined, {});

			// Assert
			expect(mockLogger.warn).toHaveBeenCalledWith('Retrying request, attempt #1 due to error: unknown');
		});

		it('should log the debug representation of the error instead of unknown when retry happens with an error', () => {
			// Arrange
			const onRetry = asType<(count: number, err: unknown, cfg: unknown) => void>(getRetryConfig().onRetry);

			// Act
			onRetry(2, new Error('socket hang up'), {});

			// Assert
			expect(mockLogger.warn).toHaveBeenCalledWith(expect.stringContaining('attempt #2'));
			expect(mockLogger.warn).not.toHaveBeenCalledWith(expect.stringContaining('unknown'));
		});
	});

	describe('request interceptor', () => {
		it('should set a Hawk Authorization header when the request URL is valid', () => {
			// Arrange
			new RoborockIoTApi(createUserData(), mockLogger, factory);
			const interceptor = stub.requestInterceptors[0];
			const config = asType<InternalAxiosRequestConfig>({ headers: {} });

			// Act
			const result = interceptor(config);

			// Assert
			expect(result.headers.Authorization).toEqual(expect.stringContaining('Hawk id="uid"'));
		});

		it('should log an error when the request URL cannot be parsed', () => {
			// Arrange
			stub.getUri.mockReturnValue('not a url');
			new RoborockIoTApi(createUserData(), mockLogger, factory);
			const interceptor = stub.requestInterceptors[0];

			// Act
			interceptor(asType<InternalAxiosRequestConfig>({ headers: {} }));

			// Assert
			expect(mockLogger.error).toHaveBeenCalledWith(expect.stringContaining('Failed to initialize RESTAPI'));
		});

		it('should log undefined when the URL lookup throws a falsy value', () => {
			// Arrange
			stub.getUri.mockImplementation(() => {
				throw asType<Error>(undefined);
			});
			new RoborockIoTApi(createUserData(), mockLogger, factory);
			const interceptor = stub.requestInterceptors[0];

			// Act
			interceptor(asType<InternalAxiosRequestConfig>({ headers: {} }));

			// Assert
			expect(mockLogger.error).toHaveBeenCalledWith('Failed to initialize RESTAPI undefined');
		});
	});

	describe('API methods with falsy rejection', () => {
		it.each([
			{ name: 'getHome', call: (api: RoborockIoTApi) => api.getHome(1) },
			{ name: 'getHomev2', call: (api: RoborockIoTApi) => api.getHomev2(1) },
			{ name: 'getHomev3', call: (api: RoborockIoTApi) => api.getHomev3(1) },
			{ name: 'getScenes', call: (api: RoborockIoTApi) => api.getScenes(1) },
			{ name: 'startScene', call: (api: RoborockIoTApi) => api.startScene(1) },
			{ name: 'getCustom', call: (api: RoborockIoTApi) => api.getCustom('user/custom') },
		])('should log Failed: unknown and return undefined when $name rejects with a falsy value', async ({ call }) => {
			// Arrange
			stub.get.mockRejectedValue(undefined);
			stub.post.mockRejectedValue(undefined);
			const api = new RoborockIoTApi(createUserData(), mockLogger, factory);

			// Act
			const result = await call(api);

			// Assert
			expect(result).toBeUndefined();
			expect(mockLogger.error).toHaveBeenCalledWith(expect.stringContaining('Failed: unknown'));
		});
	});

	describe('log safety', () => {
		function debugText(logger: AnsiLogger): string {
			return vi
				.mocked(logger.debug)
				.mock.calls.map((call) => call.join(' '))
				.join('\n');
		}

		it('should log no secret from the request body, params and headers when debug is on', () => {
			// Arrange
			const data = { password: 'FAKE-PW', token: 'FAKE-TOKEN' };
			const params = { localKey: 'FAKE-LOCAL-KEY' };
			const config = asType<InternalAxiosRequestConfig>({
				method: 'post',
				url: 'user/login',
				headers: {},
				data,
				params,
			});
			new RoborockIoTApi(createUserData(), mockLogger, factory);

			// Act
			const result = stub.requestInterceptors[1](config);

			// Assert
			expect(result).toBe(config);
			expect(data.password).toBe('FAKE-PW');
			expect(mockLogger.debug).toHaveBeenCalled();
			const text = debugText(mockLogger);
			expect(text).not.toContain('FAKE-PW');
			expect(text).not.toContain('FAKE-TOKEN');
			expect(text).not.toContain('FAKE-LOCAL-KEY');
		});

		it('should return the original response and log a redacted localKey when debug is on', () => {
			// Arrange
			const payload = { result: { localKey: 'FAKE-LOCAL-KEY', name: 'kept' } };
			const response = asType<AxiosResponse>({
				status: 200,
				statusText: 'OK',
				headers: {},
				config: asType<InternalAxiosRequestConfig>({ method: 'get', url: 'user/homes/1', headers: {} }),
				data: payload,
			});
			new RoborockIoTApi(createUserData(), mockLogger, factory);

			// Act
			const result = stub.responseInterceptors[0](response);

			// Assert
			expect(result).toBe(response);
			expect(payload.result.localKey).toBe('FAKE-LOCAL-KEY');
			const text = debugText(mockLogger);
			expect(text).not.toContain('FAKE-LOCAL-KEY');
			expect(text).toContain('[REDACTED]');
		});

		it('should not call the HTTP logger when the delegate level is INFO', () => {
			// Arrange
			mockLogger.logLevel = LogLevel.INFO;
			const filtered = new FilterLogger(mockLogger);
			const config = asType<InternalAxiosRequestConfig>({ method: 'get', url: 'user/homes/1', headers: {} });
			new RoborockIoTApi(createUserData(), filtered, factory);

			// Act
			stub.requestInterceptors[1](config);
			stub.responseInterceptors[0](asType<AxiosResponse>({ data: {}, config, headers: {} }));

			// Assert
			expect(mockLogger.log).not.toHaveBeenCalled();
			expect(mockLogger.debug).not.toHaveBeenCalled();
		});

		it('should log the error without the Authorization header when getHome rejects with an HTTP error', async () => {
			// Arrange
			const error = Object.assign(new Error('Request failed with status code 500'), {
				code: 'ERR_BAD_RESPONSE',
				config: { method: 'get', url: 'user/homes/1', headers: { Authorization: 'Hawk id="FAKE-U",s="FAKE-S"' } },
				response: { status: 500 },
			});
			stub.get.mockRejectedValue(error);
			const api = new RoborockIoTApi(createUserData(), mockLogger, factory);

			// Act
			const result = await api.getHome(1);

			// Assert
			expect(result).toBeUndefined();
			expect(mockLogger.error).toHaveBeenCalledWith(
				'[getHome] Failed: Request failed with status code 500 code=ERR_BAD_RESPONSE status=500 url=GET user/homes/1',
			);
			expect(JSON.stringify(vi.mocked(mockLogger.error).mock.calls)).not.toContain('FAKE-U');
		});
	});

	describe('processExtraHawkValues', () => {
		it('should return the md5 of sorted key=value pairs when values are provided', () => {
			// Arrange
			const api = new RoborockIoTApi(createUserData(), mockLogger, factory);
			const expected = crypto.createHash('md5').update('a=1&b=2').digest('hex');

			// Act
			const result = api['processExtraHawkValues']({ b: 2, a: 1 });

			// Assert
			expect(result).toBe(expected);
		});

		it('should return an empty string when no values are provided', () => {
			// Arrange
			const api = new RoborockIoTApi(createUserData(), mockLogger, factory);

			// Act
			const result = api['processExtraHawkValues'](undefined);

			// Assert
			expect(result).toBe('');
		});
	});
});
