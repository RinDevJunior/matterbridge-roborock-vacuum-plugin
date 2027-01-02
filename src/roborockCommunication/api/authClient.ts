import crypto from 'node:crypto';
import { URLSearchParams } from 'node:url';

import axios, { AxiosInstance, AxiosResponse, AxiosStatic } from 'axios';
import * as AxiosLogger from 'axios-logger';
import { AnsiLogger } from 'matterbridge/logger';

import { toRegionCode } from '../../initialData/regionChoice.js';
import { REGION_URLS } from '../../initialData/regionUrls.js';
import { AuthenticateResponseCode } from '../enums/index.js';
import { AuthenticateResponse, BaseUrl, HomeInfo, UserData } from '../models/index.js';

const DEFAULT_AGREEMENT_MAJOR_VERSION = 14;
const DEFAULT_AGREEMENT_MINOR_VERSION = 0;
const AGREEMENT_LOOKUP_TIMEOUT_MS = 5000;
const REGION_LOOKUP_TIMEOUT_MS = 5000;

interface AgreementVersion {
	majorVersion?: number;
	minorVersion?: number;
}

export class RoborockAuthenticateApi {
	private sessionId: string;
	private username?: string;
	private authToken?: string;
	private cachedBaseUrl?: string;
	private cachedCountry?: string;
	private cachedCountryCode?: string;
	/** Server of the saved login's region, asked first when the region is looked up. */
	private savedRegionUrl?: string;

	constructor(
		private readonly logger: AnsiLogger,
		private readonly axiosFactory: Pick<AxiosStatic, 'create'> = axios,
		sessionId?: string,
		private readonly baseUrl = 'https://usiot.roborock.com',
		private readonly lookupUrls?: readonly string[],
	) {
		this.sessionId = sessionId ?? crypto.randomUUID();
	}

	public async loginWithUserData(username: string, userData: UserData): Promise<UserData> {
		this.loginWithAuthToken(username, userData.token);
		const regionCode = toRegionCode(userData.region);
		this.savedRegionUrl = regionCode ? REGION_URLS[regionCode] : undefined;
		return userData;
	}

	public async loginWithPassword(username: string, password: string): Promise<UserData> {
		const api = await this.getAPIFor(username);
		const response = await api.post(
			'api/v1/login',
			new URLSearchParams({
				username: username,
				password: password,
				needtwostepauth: 'false',
			}).toString(),
		);
		return this.auth(username, response.data);
	}

	/**
	 * Request a verification code to be sent to the user's email
	 * @param email - The user's email address
	 * @throws Error if the account is not found, rate limited, or other API error
	 */
	public async requestCodeV4(email: string): Promise<void> {
		const api = await this.getAPIFor(email);
		const response = await api.post(
			'api/v4/email/code/send',
			new URLSearchParams({
				email: email,
				type: 'login',
				platform: '',
			}),
			{
				headers: {
					'Content-Type': 'application/x-www-form-urlencoded',
				},
			},
		);

		const apiResponse: AuthenticateResponse<unknown> = response.data;

		if (apiResponse.code === AuthenticateResponseCode.AccountNotFound) {
			throw new Error(`Account not found for email: ${email}`);
		}
		if (apiResponse.code === AuthenticateResponseCode.RateLimited) {
			throw new Error('Rate limited. Please wait before requesting another code.');
		}
		if (apiResponse.code !== AuthenticateResponseCode.Success && apiResponse.code !== undefined) {
			throw new Error(`Failed to send verification code: ${apiResponse.msg} (code: ${apiResponse.code})`);
		}

		this.logger.debug('Verification code requested successfully');
	}

	/**
	 * Login with a verification code received via email
	 * @param email - The user's email address
	 * @param code - The 6-digit verification code
	 * @returns UserData on successful authentication
	 * @throws Error if the code is invalid, rate limited, or other API error
	 */
	public async loginWithCodeV4(email: string, code: string): Promise<UserData> {
		const api = await this.getAPIFor(email);

		// Generate x_mercy_ks (random 16-char alphanumeric string)
		const xMercyKs = this.generateRandomString(16);

		// Get signed key from API
		const xMercyK = await this.signKeyV3(api, xMercyKs);

		// Fallback for missing country info to avoid 1002 parameter error
		let country = this.cachedCountry;
		let countryCode = this.cachedCountryCode;
		const fallbackUrl = this.lookupUrls ? (this.cachedBaseUrl ?? this.baseUrl) : this.baseUrl;
		if (!country || !countryCode) {
			if (fallbackUrl.includes('euiot')) {
				country ??= 'Germany';
				countryCode ??= 'DE';
			} else if (fallbackUrl.includes('usiot')) {
				country ??= 'United States';
				countryCode ??= 'US';
			} else if (fallbackUrl.includes('cniot')) {
				country ??= 'China';
				countryCode ??= 'CN';
			} else if (fallbackUrl.includes('ruiot')) {
				country ??= 'Russia';
				countryCode ??= 'RU';
			}
		}

		const { majorVersion, minorVersion } = await this.getAgreementVersion(api, country ?? '');

		const response = await api.post('api/v4/auth/email/login/code', null, {
			params: {
				email: email,
				code: code,
				country: country ?? '',
				countryCode: countryCode ?? '',
				majorVersion,
				minorVersion,
			},
			headers: {
				'Content-Type': 'application/x-www-form-urlencoded',
				'x-mercy-ks': xMercyKs,
				'x-mercy-k': xMercyK,
				header_appversion: '4.54.02',
				header_phonesystem: 'iOS',
				header_phonemodel: 'iPhone16,1',
			},
		});

		return this.authV4(email, response.data);
	}

	public async getBasicHomeInfo(): Promise<HomeInfo | undefined> {
		if (!this.username || !this.authToken) {
			this.logger.error(
				`Cannot get home details: not authenticated, 
        username is ${this.username} 
        authToken is ${this.authToken ? 'set' : 'not set'}`,
			);
			return undefined;
		}

		const api = await this.getAPIFor(this.username);
		const response = await api.get('api/v1/getHomeDetail');

		const apiResponse: AuthenticateResponse<HomeInfo> = response.data;
		if (!apiResponse.data) {
			throw new Error('Failed to retrieve the home details');
		}
		return apiResponse.data;
	}

	/**
	 * Get cached country info from the last base URL lookup
	 */
	public getCachedCountryInfo(): { country?: string; countryCode?: string } {
		return {
			country: this.cachedCountry,
			countryCode: this.cachedCountryCode,
		};
	}

	private async getAPIFor(username: string): Promise<AxiosInstance> {
		const baseUrl = await this.getBaseUrl(username);
		return this.apiForUser(username, baseUrl);
	}

	private async getBaseUrl(username: string): Promise<string> {
		if (this.cachedBaseUrl && this.username === username) {
			return this.cachedBaseUrl;
		}

		const account = this.lookupUrls
			? await this.findAccountServer(username, this.lookupUrls)
			: await this.askBaseUrl(username);

		this.cachedBaseUrl = account.url;
		this.cachedCountry = account.country;
		this.cachedCountryCode = account.countrycode;
		this.username = username;

		return account.url;
	}

	private async askBaseUrl(username: string): Promise<BaseUrl> {
		const api = await this.apiForUser(username);
		const apiResponse = await this.requestBaseUrl(api, username);
		if (!apiResponse.data) {
			throw new Error(`Failed to retrieve base URL: ${apiResponse.msg ?? ''}`);
		}
		return apiResponse.data;
	}

	/**
	 * Asks each server in turn, the saved login's region first. A server that knows the account also returns its country.
	 * These requests carry no token, so it is not sent to other regions' servers.
	 */
	private async findAccountServer(username: string, lookupUrls: readonly string[]): Promise<BaseUrl> {
		let fallback: BaseUrl | undefined;
		let failure = new Error('Failed to retrieve base URL: ');
		const saved = this.savedRegionUrl;
		const orderedUrls = saved ? [saved, ...lookupUrls.filter((url) => url !== saved)] : lookupUrls;

		for (const lookupUrl of orderedUrls) {
			let apiResponse: AuthenticateResponse<BaseUrl>;
			try {
				const api = await this.apiForUser(username, lookupUrl, false);
				apiResponse = await this.requestBaseUrl(api, username, REGION_LOOKUP_TIMEOUT_MS);
			} catch (error) {
				failure = error instanceof Error ? error : new Error(String(error));
				this.logger.debug(`Region lookup at ${lookupUrl} failed: ${failure.message}`);
				continue;
			}

			if (apiResponse.code === AuthenticateResponseCode.RateLimited) {
				throw new Error('Rate limited. Please wait before trying again.');
			}

			const account = apiResponse.data;
			if (!account?.url) {
				failure = new Error(`Failed to retrieve base URL: ${apiResponse.msg ?? ''}`);
				continue;
			}
			if (account.country || account.countrycode) {
				return account;
			}
			fallback ??= account;
		}

		if (fallback) {
			return fallback;
		}
		throw failure;
	}

	private async requestBaseUrl(
		api: AxiosInstance,
		username: string,
		timeout?: number,
	): Promise<AuthenticateResponse<BaseUrl>> {
		const body = new URLSearchParams({ email: username, needtwostepauth: 'false' }).toString();
		const response =
			timeout === undefined
				? await api.post('api/v1/getUrlByEmail', body)
				: await api.post('api/v1/getUrlByEmail', body, { timeout });
		return response.data;
	}

	private async apiForUser(username: string, baseUrl = this.baseUrl, withToken = true): Promise<AxiosInstance> {
		const instance = this.axiosFactory.create({
			baseURL: baseUrl,
			headers: {
				header_clientid: crypto.createHash('md5').update(username).update(this.sessionId).digest('base64'),
				Authorization: withToken ? this.authToken : undefined,
				header_clientlang: 'en',
			},
		});

		instance.interceptors.request.use(
			(request) => {
				return AxiosLogger.requestLogger(request, {
					prefixText: 'Roborock Authenticate API',
					dateFormat: 'HH:MM:ss',
					headers: false,
					data: false,
					method: true,
					url: true,
					params: false,
					logger: this.logger.debug.bind(this.logger),
				});
			},
			(error: unknown) => AxiosLogger.errorLogger(error as never, { data: false }),
		);

		instance.interceptors.response.use(
			(response) => {
				AxiosLogger.responseLogger(response, {
					prefixText: 'Roborock Authenticate API',
					dateFormat: 'HH:MM:ss',
					headers: false,
					data: false,
					status: true,
					statusText: true,
					params: false,
					logger: this.logger.debug.bind(this.logger),
				});
				return response;
			},
			(error: unknown) => AxiosLogger.errorLogger(error as never, { data: false }),
		);
		return instance;
	}

	private auth(username: string, response: AuthenticateResponse<UserData>): UserData {
		const userdata = response.data;
		if (!userdata?.token) {
			throw new Error(`Authentication failed: ${response.msg ?? ''} code: ${response.code}`);
		}

		this.loginWithAuthToken(username, userdata.token);
		return userdata;
	}

	/**
	 * Handle v4 authentication response with specific error code handling
	 */
	private authV4(email: string, response: AuthenticateResponse<UserData>): UserData {
		if (response.code === AuthenticateResponseCode.InvalidCode) {
			throw new Error('Invalid verification code. Please check and try again.');
		}
		if (response.code === AuthenticateResponseCode.RateLimited) {
			throw new Error('Rate limited. Please wait before trying again.');
		}
		if (response.code === AuthenticateResponseCode.NoUserAgreement) {
			throw new Error('You must accept the user agreement in the Roborock app to continue.');
		}
		if (response.code === AuthenticateResponseCode.InvalidUserAgreement) {
			throw new Error('User agreement must be accepted again - or you are attempting to use the Mi Home app account.');
		}

		const userdata = response.data;
		if (!userdata?.token) {
			throw new Error(`Authentication failed: ${response.msg ?? ''} code: ${response.code}`);
		}

		this.loginWithAuthToken(email, userdata.token);
		return userdata;
	}

	private loginWithAuthToken(username: string, token: string): void {
		this.logger.notice(`Login using auth token for user: ${username} successfully`);
		this.username = username;
		this.authToken = token;
	}

	/**
	 * Generate a random alphanumeric string of specified length
	 */
	private generateRandomString(length: number): string {
		const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
		let result = '';
		const randomBytes = crypto.randomBytes(length);
		for (let i = 0; i < length; i++) {
			result += chars[randomBytes[i] % chars.length];
		}
		return result;
	}

	/**
	 * Sign a key using the v3 API endpoint
	 */
	private async signKeyV3(api: AxiosInstance, s: string): Promise<string> {
		const response = await api.post('api/v3/key/sign', null, {
			params: { s },
		});

		const apiResponse: AuthenticateResponse<{ k: string }> = response.data;
		if (!apiResponse.data?.k) {
			throw new Error(`Failed to sign key: ${apiResponse.msg ?? ''}`);
		}

		return apiResponse.data.k;
	}

	/**
	 * Look up the latest user agreement version. Never throws: any failure falls back to the
	 * hardcoded defaults so that this lookup can never block login.
	 */
	private async getAgreementVersion(
		api: AxiosInstance,
		country: string,
	): Promise<{ majorVersion: string; minorVersion: string }> {
		const defaults = {
			majorVersion: String(DEFAULT_AGREEMENT_MAJOR_VERSION),
			minorVersion: String(DEFAULT_AGREEMENT_MINOR_VERSION),
		};
		if (!country) {
			this.logger.debug('No country available, using default user agreement version');
			return defaults;
		}

		try {
			const response: AxiosResponse<AuthenticateResponse<AgreementVersion>> | undefined = await api.get(
				'api/v3/app/agreement/latest',
				{
					params: { country },
					timeout: AGREEMENT_LOOKUP_TIMEOUT_MS,
				},
			);

			const apiResponse = response?.data;
			const major = apiResponse?.data?.majorVersion;
			const minor = apiResponse?.data?.minorVersion;
			if (
				apiResponse?.code === AuthenticateResponseCode.Success &&
				major !== undefined &&
				minor !== undefined &&
				Number.isSafeInteger(major) &&
				Number.isSafeInteger(minor) &&
				major >= 0 &&
				minor >= 0
			) {
				this.logger.debug(`Using user agreement version ${major}.${minor} for ${country}`);
				return { majorVersion: String(major), minorVersion: String(minor) };
			}
			this.logger.debug('Unexpected user agreement version response, using default version');
		} catch {
			this.logger.debug('Could not fetch latest user agreement version, using default version');
		}
		return defaults;
	}
}
