import type { AxiosInstance, AxiosStatic, CreateAxiosDefaults } from 'axios';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { RoborockAuthenticateApi } from '../../../roborockCommunication/api/authClient.js';
import type { UserData } from '../../../roborockCommunication/models/index.js';
import { asPartial, asType, createMockLogger } from '../../helpers/testUtils.js';

const EMAIL = 'user@example.com';
const LOOKUP = 'api/v1/getUrlByEmail';
const LOGIN = 'api/v1/login';
const CODE_LOGIN = 'api/v4/auth/email/login/code';
const US = 'https://usiot.roborock.com';
const EU = 'https://euiot.roborock.com';
const CN = 'https://cniot.roborock.com';
const RU = 'https://ruiot.roborock.com';
const LOOKUP_URLS = [US, EU, CN, RU];

/** What one server answers to the region lookup. An `Error` makes the request reject. */
type Answer = Record<string, unknown> | Error;

function known(url: string, country?: string, countrycode?: string): Answer {
	return { data: { url, country, countrycode } };
}

/** Axios stub keyed by `baseURL`, so each server can answer differently. */
function createServers(lookup: (baseURL: string) => Answer) {
	const post = vi.fn((_baseURL: string, _url: string, ..._rest: unknown[]) => undefined);
	const create = vi.fn((defaults?: CreateAxiosDefaults) => {
		const baseURL = defaults?.baseURL ?? '';
		return asType<AxiosInstance>({
			post: async (...args: [string, ...unknown[]]) => {
				post(baseURL, ...args);
				if (args[0] === LOOKUP) {
					const answer = lookup(baseURL);
					if (answer instanceof Error) throw answer;
					return { data: answer };
				}
				if (args[0] === 'api/v3/key/sign') return { data: { data: { k: 'signed' } } };
				return { data: { data: { token: 'tok' } } };
			},
			get: vi.fn().mockResolvedValue({ data: { data: { id: 1 } } }),
			interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } },
		});
	});
	const factory = asType<AxiosStatic>({ create });
	const lookups = () => post.mock.calls.filter(([, url]) => url === LOOKUP);
	const loginServer = () => post.mock.calls.find(([, url]) => url === LOGIN)?.[0];
	const authorizationFor = (server: string) =>
		create.mock.calls
			.filter(([defaults]) => defaults?.baseURL === server)
			.map(([defaults]) => asType<Record<string, unknown>>(defaults?.headers)['Authorization']);
	return { post, factory, lookups, loginServer, authorizationFor };
}

describe('RoborockAuthenticateApi region lookup', () => {
	let mockLogger: ReturnType<typeof createMockLogger>;

	beforeEach(() => {
		vi.clearAllMocks();
		mockLogger = createMockLogger();
	});

	function login(servers: ReturnType<typeof createServers>, lookupUrls?: readonly string[]) {
		const api = new RoborockAuthenticateApi(mockLogger, servers.factory, 'sess', US, lookupUrls);
		return api.loginWithPassword(EMAIL, 'pw');
	}

	it('should call the lookup once with two arguments when there is no lookup list', async () => {
		const servers = createServers(() => known(EU));

		await login(servers);

		expect(servers.lookups()).toHaveLength(1);
		// baseURL of the stub, then exactly the url and the body.
		expect(servers.lookups()[0]).toHaveLength(3);
	});

	it('should stop after the first server when it returns a country', async () => {
		const servers = createServers(() => known(US, 'United States'));

		await login(servers, LOOKUP_URLS);

		expect(servers.lookups()).toEqual([[US, LOOKUP, expect.any(String), { timeout: 5000 }]]);
	});

	it('should use the second url when the first server returns no country', async () => {
		const servers = createServers((url) => (url === US ? known(US) : known(EU, 'Germany', 'DE')));

		await login(servers, LOOKUP_URLS);

		expect(servers.lookups()).toHaveLength(2);
		expect(servers.loginServer()).toBe(EU);
	});

	it('should succeed when the first server fails and the second knows the account', async () => {
		const servers = createServers((url) => (url === US ? new Error('network') : known(EU, undefined, 'DE')));

		await expect(login(servers, LOOKUP_URLS)).resolves.toEqual({ token: 'tok' });
		expect(servers.loginServer()).toBe(EU);
	});

	it('should use the first returned url when no server returns a country', async () => {
		const servers = createServers((url) => (url === US ? new Error('network') : known(url)));

		await login(servers, LOOKUP_URLS);

		expect(servers.lookups()).toHaveLength(4);
		expect(servers.loginServer()).toBe(EU);
	});

	it('should reject with the last error when every server throws', async () => {
		const servers = createServers((url) => new Error(`down ${url}`));

		await expect(login(servers, LOOKUP_URLS)).rejects.toThrow(`down ${RU}`);
	});

	it('should reject with the server message when no server returns data', async () => {
		const servers = createServers(() => ({ msg: 'unknown account' }));

		await expect(login(servers, LOOKUP_URLS)).rejects.toThrow('Failed to retrieve base URL: unknown account');
	});

	it('should reject and ask no further server when rate limited', async () => {
		const servers = createServers(() => ({ code: 9002 }));

		await expect(login(servers, LOOKUP_URLS)).rejects.toThrow('Rate limited');
		expect(servers.lookups()).toHaveLength(1);
	});

	it('should send Germany and DE on code login when the found url is euiot without a country', async () => {
		const servers = createServers(() => known(EU));
		const api = new RoborockAuthenticateApi(mockLogger, servers.factory, 'sess', US, LOOKUP_URLS);

		await api.loginWithCodeV4(EMAIL, '123456');

		const call = servers.post.mock.calls.find(([, url]) => url === CODE_LOGIN);
		expect(call?.[3]).toEqual(
			expect.objectContaining({ params: expect.objectContaining({ country: 'Germany', countryCode: 'DE' }) }),
		);
		expect(call?.[0]).toBe(EU);
		expect(servers.lookups().map(([url]) => url)).toEqual([US, EU, CN, RU]);
	});

	it('should reject with the text when a lookup rejects with a plain string', async () => {
		const servers = createServers(() => {
			// oxlint-disable-next-line typescript/only-throw-error
			throw 'offline';
		});

		await expect(login(servers, LOOKUP_URLS)).rejects.toThrow('offline');
		expect(servers.lookups()).toHaveLength(4);
	});

	it('should reject with an empty server message when the answer has neither data nor message', async () => {
		const servers = createServers(() => ({}));

		await expect(login(servers, LOOKUP_URLS)).rejects.toThrow(/^Failed to retrieve base URL: $/);
	});

	it('should send an empty country on code login when the server is in no known region', async () => {
		const other = 'https://other.example.com';
		const servers = createServers(() => known(other));
		const api = new RoborockAuthenticateApi(mockLogger, servers.factory, 'sess', US, LOOKUP_URLS);

		await api.loginWithCodeV4(EMAIL, '123456');

		const call = servers.post.mock.calls.find(([, url]) => url === CODE_LOGIN);
		expect(call?.[3]).toEqual(
			expect.objectContaining({ params: expect.objectContaining({ country: '', countryCode: '' }) }),
		);
	});

	describe('with a saved login', () => {
		async function readHomeWithSavedLogin(
			servers: ReturnType<typeof createServers>,
			region: string | undefined,
			lookupUrls?: readonly string[],
		) {
			const api = new RoborockAuthenticateApi(mockLogger, servers.factory, 'sess', US, lookupUrls);
			await api.loginWithUserData(EMAIL, asPartial<UserData>({ token: 'saved-token', region }));
			return api.getBasicHomeInfo();
		}

		it.each(['EU', 'eu'])('should ask only the saved server when userData.region is %s', async (region) => {
			const servers = createServers((url) => known(url, 'Germany', 'DE'));

			await readHomeWithSavedLogin(servers, region, LOOKUP_URLS);

			expect(servers.lookups().map(([url]) => url)).toEqual([EU]);
		});

		it('should ask the saved server first and then each other server once when it does not answer', async () => {
			const servers = createServers(() => new Error('down'));

			await expect(readHomeWithSavedLogin(servers, 'cn', LOOKUP_URLS)).rejects.toThrow('down');

			expect(servers.lookups().map(([url]) => url)).toEqual([CN, US, EU, RU]);
		});

		it.each([undefined, 'xx'])('should keep the lookup order when userData.region is %s', async (region) => {
			const servers = createServers(() => new Error('down'));

			await expect(readHomeWithSavedLogin(servers, region, LOOKUP_URLS)).rejects.toThrow('down');

			expect(servers.lookups().map(([url]) => url)).toEqual(LOOKUP_URLS);
		});

		it('should send no token on lookup requests and send it on the account server', async () => {
			const servers = createServers((url) => (url === US ? known(US) : known(EU, 'Germany', 'DE')));

			await readHomeWithSavedLogin(servers, 'us', LOOKUP_URLS);

			expect(servers.authorizationFor(US)).toEqual([undefined]);
			// First the lookup at EU, then the home request to the account's server.
			expect(servers.authorizationFor(EU)).toEqual([undefined, 'saved-token']);
		});

		it('should keep the token on the lookup when a region is chosen', async () => {
			const servers = createServers(() => known(EU));

			await readHomeWithSavedLogin(servers, 'eu');

			expect(servers.lookups().map(([url]) => url)).toEqual([US]);
			expect(servers.authorizationFor(US)).toEqual(['saved-token']);
		});
	});
});
