import * as axios from 'axios';
import type { PlatformConfig } from 'matterbridge';
import type { AnsiLogger } from 'matterbridge/logger';
import type NodePersist from 'node-persist';

import { AuthenticationError, InvalidCredentialsError } from '../errors/AuthenticationError.js';
import { getLookupUrls, toRegionCode } from '../initialData/regionChoice.js';
import { getBaseUrl } from '../initialData/regionUrls.js';
import type {
	AuthenticationConfiguration,
	RoborockPluginPlatformConfig,
} from '../model/RoborockPluginPlatformConfig.js';
import { RoborockAuthGateway } from '../roborockCommunication/adapters/RoborockAuthGateway.js';
import { RoborockAuthenticateApi } from '../roborockCommunication/api/authClient.js';
import type { UserData } from '../roborockCommunication/models/index.js';
import { AuthenticationStateRepository } from '../services/authentication/AuthenticationStateRepository.js';
import { UserDataRepository } from '../services/authentication/UserDataRepository.js';
import { VerificationCodeService } from '../services/authentication/VerificationCodeService.js';
import { AuthenticationService } from '../services/authenticationService.js';
import type { WssSendSnackbarMessage } from '../types/WssSendSnackbarMessage.js';
import { PlatformConfigManager } from './platformConfigManager.js';
import { getOrCreateSessionId } from './sessionIdStore.js';

export const SEND_VERIFICATION_CODE_ACTION = 'sendVerificationCode';
export const VERIFY_CODE_ACTION = 'verifyCode';
export const PASSWORD_LOGIN_ACTION = 'passwordLogin';

const VERIFICATION_CODE_PATTERN = /^\d{6}$/;
const SERVER_REJECTION_PREFIX = 'Authentication failed: ';

/** The account details saved to the plugin config after a successful login. */
export type LoginSettings = Pick<
	AuthenticationConfiguration,
	'username' | 'region' | 'authenticationMethod' | 'password'
>;

function describePasswordFailure(error: unknown): string {
	if (error instanceof InvalidCredentialsError) return 'Wrong email or password.';
	const original = error instanceof AuthenticationError ? error.metadata?.originalError : undefined;
	const detail = typeof original === 'string' ? original : error instanceof Error ? error.message : String(error);
	if (detail.includes('code: 9002')) return 'Too many tries. Wait a while, then try again.';
	if (detail.startsWith(SERVER_REJECTION_PREFIX)) {
		const reply = detail.slice(SERVER_REJECTION_PREFIX.length);
		return `Login failed. Check your email and password, or use Email code. Roborock said: ${reply}`;
	}
	return `Login failed: ${detail}`;
}

/**
 * Handles the SEND CODE / VERIFY / LOG IN frontend buttons. Builds a short-lived auth pipeline per action
 * from the existing auth classes; never throws.
 */
export class AuthActionHandler {
	public constructor(
		private readonly configManager: PlatformConfigManager,
		private readonly getPersistanceStorage: () => NodePersist.LocalStorage,
		private readonly toastMessage: WssSendSnackbarMessage,
		private readonly requestRestart: () => void,
		private readonly saveLoginSettings: (login: LoginSettings) => void,
		private readonly log: AnsiLogger,
		private readonly onLoggedIn: () => Promise<void> = () => Promise.resolve(),
	) {}

	/** Returns true when `action` was one of the auth actions (handled), false otherwise (caller logs). Never throws. */
	public async handle(
		action: string,
		value: string | undefined,
		formData: PlatformConfig | undefined,
	): Promise<boolean> {
		if (action === SEND_VERIFICATION_CODE_ACTION) {
			await this.runSafely(action, () => this.sendVerificationCode(formData));
			return true;
		}
		if (action === VERIFY_CODE_ACTION) {
			await this.runSafely(action, () => this.verifyCode(value, formData));
			return true;
		}
		if (action === PASSWORD_LOGIN_ACTION) {
			await this.runSafely(action, () => this.passwordLogin(formData));
			return true;
		}
		return false;
	}

	private async runSafely(action: string, run: () => Promise<void>): Promise<void> {
		try {
			await run();
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			this.log.error(`Auth action "${action}" failed: ${message}`);
			this.toastMessage(`Unexpected error: ${message}`, 10, 'error');
		}
	}

	private async sendVerificationCode(formData: PlatformConfig | undefined): Promise<void> {
		const { username, region } = this.resolveAuth(formData);
		if (username === '') {
			this.toastMessage('Enter your Roborock email address / phone number first.', 8, 'error');
			return;
		}

		const { verificationCodeService } = await this.createPipeline(region);
		if (await verificationCodeService.isRateLimited()) {
			const wait = await verificationCodeService.getRemainingWaitTime();
			this.toastMessage(`Please wait ${wait} seconds before requesting another code.`, 8, 'warning');
			return;
		}

		try {
			await verificationCodeService.requestVerificationCode(username);
			await verificationCodeService.recordCodeRequest(username);
			this.toastMessage(
				`Verification code sent to ${username}. Enter it in the code field and press VERIFY.`,
				10,
				'success',
			);
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			this.log.error(`Sending verification code to ${username} (region ${region}) failed: ${message}`);
			this.toastMessage(`Failed to send verification code: ${message}`, 10, 'error');
		}
	}

	private async verifyCode(value: string | undefined, formData: PlatformConfig | undefined): Promise<void> {
		const { username, region } = this.resolveAuth(formData);
		if (username === '') {
			this.toastMessage('Enter your Roborock email address / phone number first.', 8, 'error');
			return;
		}

		const code = (value ?? '').trim();
		if (!VERIFICATION_CODE_PATTERN.test(code)) {
			this.toastMessage('Enter the 6-digit verification code.', 8, 'error');
			return;
		}

		const { verificationCodeService, authenticationService, userDataRepository } = await this.createPipeline(region);

		let accountRegion: LoginSettings['region'];
		try {
			const userData: UserData = await authenticationService.loginWithVerificationCode(username, code);
			userData.username = username;
			userData.selectedRegion = region;
			accountRegion = toRegionCode(userData.region) ?? (region as LoginSettings['region']);
			await userDataRepository.saveUserData(userData);
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			this.log.error(`Verification code login for ${username} (region ${region}) failed: ${message}`);
			this.toastMessage(`Login failed: ${message}`, 10, 'error');
			return;
		}

		try {
			await verificationCodeService.clearCodeRequestState();
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			this.log.warn(`Clearing verification code request state failed: ${message}`);
		}

		await this.finishLogin({ username, region: accountRegion, authenticationMethod: 'VerificationCode' });
	}

	private async passwordLogin(formData: PlatformConfig | undefined): Promise<void> {
		const { username, region } = this.resolveAuth(formData);
		if (username === '') {
			this.toastMessage('Enter your Roborock email address / phone number first.', 8, 'error');
			return;
		}
		const auth = (formData as Partial<RoborockPluginPlatformConfig> | undefined)?.authentication;
		// The form drops an emptied field, so the saved password only counts when there is no form.
		const password = formData ? auth?.password : this.configManager.password;
		if (!password) {
			this.toastMessage('Enter your password first.', 8, 'error');
			return;
		}

		const { authenticationService, userDataRepository } = await this.createPipeline(region);
		let accountRegion: LoginSettings['region'];
		try {
			const userData: UserData = await authenticationService.loginWithPassword(username, password);
			userData.username = username;
			userData.selectedRegion = region;
			accountRegion = toRegionCode(userData.region) ?? (region as LoginSettings['region']);
			await userDataRepository.saveUserData(userData);
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			this.log.error(`Password login for ${username} (region ${region}) failed: ${message}`);
			this.toastMessage(describePasswordFailure(error), 10, 'error');
			return;
		}
		await this.finishLogin({ username, region: accountRegion, authenticationMethod: 'Password', password });
	}

	private async finishLogin(login: LoginSettings): Promise<void> {
		try {
			this.saveLoginSettings(login);
			this.toastMessage(
				'Login successful and account saved. Click Confirm, then restart Matterbridge to load your devices.',
				10,
				'success',
			);
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			this.log.warn(`Saving the account settings failed: ${message}`);
			this.toastMessage(
				'Login successful, but the account settings were not saved. Click Confirm, then restart Matterbridge.',
				10,
				'warning',
			);
		}
		await this.onLoggedIn();
		this.requestRestart();
	}

	private resolveAuth(formData: PlatformConfig | undefined): {
		username: string;
		region: string;
	} {
		const auth = (formData as Partial<RoborockPluginPlatformConfig> | undefined)?.authentication;
		return {
			username: auth?.username?.trim() || this.configManager.username?.trim() || '',
			region: (auth?.region ?? this.configManager.region).toUpperCase(),
		};
	}

	private async createPipeline(region: string): Promise<{
		verificationCodeService: VerificationCodeService;
		authenticationService: AuthenticationService;
		userDataRepository: UserDataRepository;
	}> {
		const persist = this.getPersistanceStorage();
		const sessionId = await getOrCreateSessionId(persist, this.log);
		const axiosInstance: Pick<axios.AxiosStatic, 'create'> = axios.default ?? axios;
		const authApi = new RoborockAuthenticateApi(
			this.log,
			axiosInstance,
			sessionId,
			getBaseUrl(region),
			getLookupUrls(region),
		);
		const gateway = new RoborockAuthGateway(authApi, this.log);
		return {
			verificationCodeService: new VerificationCodeService(
				gateway,
				new AuthenticationStateRepository(persist),
				this.log,
			),
			authenticationService: new AuthenticationService(gateway, this.log),
			userDataRepository: new UserDataRepository(persist, this.configManager, this.log),
		};
	}
}
