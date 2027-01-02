import type { PlatformConfig } from 'matterbridge';
import type { AnsiLogger } from 'matterbridge/logger';
import type NodePersist from 'node-persist';
import { beforeEach, describe, expect, it, type Mock, vi } from 'vitest';

import { AuthenticationError, InvalidCredentialsError } from '../../errors/AuthenticationError.js';
import type { LoginSettings } from '../../platform/authActionHandler.js';
import { AuthActionHandler } from '../../platform/authActionHandler.js';
import type { PlatformConfigManager } from '../../platform/platformConfigManager.js';
import { RoborockAuthGateway } from '../../roborockCommunication/adapters/RoborockAuthGateway.js';
import { RoborockAuthenticateApi } from '../../roborockCommunication/api/authClient.js';
import { AuthenticationStateRepository } from '../../services/authentication/AuthenticationStateRepository.js';
import { UserDataRepository } from '../../services/authentication/UserDataRepository.js';
import { VerificationCodeService } from '../../services/authentication/VerificationCodeService.js';
import { AuthenticationService } from '../../services/authenticationService.js';
import type { WssSendSnackbarMessage } from '../../types/WssSendSnackbarMessage.js';
import { asPartial, createMockConfigManager, createMockLocalStorage, createMockLogger } from '../helpers/testUtils.js';

const verificationCodeService = vi.hoisted(() => ({
	isRateLimited: vi.fn(),
	getRemainingWaitTime: vi.fn(),
	requestVerificationCode: vi.fn(),
	recordCodeRequest: vi.fn(),
	clearCodeRequestState: vi.fn(),
}));
const authenticationService = vi.hoisted(() => ({ loginWithVerificationCode: vi.fn(), loginWithPassword: vi.fn() }));
const userDataRepository = vi.hoisted(() => ({ saveUserData: vi.fn() }));
const mockGetOrCreateSessionId = vi.hoisted(() => vi.fn());

vi.mock('../../roborockCommunication/api/authClient.js', () => ({
	RoborockAuthenticateApi: vi.fn(function () {
		return {};
	}),
}));

vi.mock('../../roborockCommunication/adapters/RoborockAuthGateway.js', () => ({
	RoborockAuthGateway: vi.fn(function () {
		return {};
	}),
}));

vi.mock('../../services/authentication/VerificationCodeService.js', () => ({
	VerificationCodeService: vi.fn(function () {
		return verificationCodeService;
	}),
}));

vi.mock('../../services/authentication/AuthenticationStateRepository.js', () => ({
	AuthenticationStateRepository: vi.fn(function () {
		return {};
	}),
}));

vi.mock('../../services/authenticationService.js', () => ({
	AuthenticationService: vi.fn(function () {
		return authenticationService;
	}),
}));

vi.mock('../../services/authentication/UserDataRepository.js', () => ({
	UserDataRepository: vi.fn(function () {
		return userDataRepository;
	}),
}));

vi.mock('../../initialData/regionUrls.js', () => ({
	REGION_URLS: { US: 'https://US', EU: 'https://EU', CN: 'https://CN', RU: 'https://RU' },
	getBaseUrl: vi.fn((region: string) => `https://${region}`),
}));

vi.mock('axios', () => ({
	default: {},
}));

vi.mock('../../platform/sessionIdStore.js', () => ({
	getOrCreateSessionId: mockGetOrCreateSessionId,
}));

function makeFormData(authentication: Record<string, unknown> = { username: 'a@b.c', region: 'US' }): PlatformConfig {
	return asPartial<PlatformConfig>({ authentication });
}

function createMockAuthConfigManager(username = 'a@b.c', region = 'US', password = ''): PlatformConfigManager {
	const configManager = createMockConfigManager();
	Object.defineProperty(configManager, 'username', { get: () => username, configurable: true });
	Object.defineProperty(configManager, 'region', { get: () => region, configurable: true });
	Object.defineProperty(configManager, 'password', { get: () => password, configurable: true });
	return configManager;
}

describe('AuthActionHandler', () => {
	let log: AnsiLogger;
	let persist: NodePersist.LocalStorage;
	let configManager: PlatformConfigManager;
	let toast: Mock<WssSendSnackbarMessage>;
	let requestRestart: Mock<() => void>;
	let saveLoginSettings: Mock<(login: LoginSettings) => void>;
	let handler: AuthActionHandler;

	beforeEach(() => {
		vi.clearAllMocks();

		log = createMockLogger();
		persist = createMockLocalStorage();
		configManager = createMockAuthConfigManager();
		toast = vi.fn<WssSendSnackbarMessage>();
		requestRestart = vi.fn<() => void>();
		saveLoginSettings = vi.fn<(login: LoginSettings) => void>();

		mockGetOrCreateSessionId.mockResolvedValue('sess-1');
		verificationCodeService.isRateLimited.mockResolvedValue(false);
		verificationCodeService.getRemainingWaitTime.mockResolvedValue(0);
		verificationCodeService.requestVerificationCode.mockResolvedValue(undefined);
		verificationCodeService.recordCodeRequest.mockResolvedValue(undefined);
		verificationCodeService.clearCodeRequestState.mockResolvedValue(undefined);
		authenticationService.loginWithVerificationCode.mockResolvedValue({ token: 't', region: 'us' });
		userDataRepository.saveUserData.mockResolvedValue(undefined);

		handler = new AuthActionHandler(configManager, () => persist, toast, requestRestart, saveLoginSettings, log);
	});

	describe('handle', () => {
		it('should return true when action is sendVerificationCode', async () => {
			// Arrange
			const formData = makeFormData();
			// Act
			const result = await handler.handle('sendVerificationCode', undefined, formData);
			// Assert
			expect(result).toBe(true);
		});

		it('should return true when action is verifyCode', async () => {
			// Arrange
			const formData = makeFormData();
			// Act
			const result = await handler.handle('verifyCode', '123456', formData);
			// Assert
			expect(result).toBe(true);
		});

		it('should return false without toast or network calls when action is unknown', async () => {
			// Arrange
			const formData = makeFormData();
			// Act
			const result = await handler.handle('somethingElse', '123456', formData);
			// Assert
			expect(result).toBe(false);
			expect(toast).not.toHaveBeenCalled();
			expect(RoborockAuthenticateApi).not.toHaveBeenCalled();
		});
	});

	describe('sendVerificationCode', () => {
		it('should request then record the code and show a success toast when not rate limited', async () => {
			// Arrange
			const formData = makeFormData();
			// Act
			await handler.handle('sendVerificationCode', undefined, formData);
			// Assert
			expect(verificationCodeService.requestVerificationCode).toHaveBeenCalledWith('a@b.c');
			expect(verificationCodeService.recordCodeRequest).toHaveBeenCalledWith('a@b.c');
			expect(verificationCodeService.requestVerificationCode.mock.invocationCallOrder[0]).toBeLessThan(
				verificationCodeService.recordCodeRequest.mock.invocationCallOrder[0],
			);
			expect(toast).toHaveBeenCalledWith(expect.stringContaining('Verification code sent'), 10, 'success');
		});

		it('should not save the login settings when the code is sent', async () => {
			// Arrange
			const formData = makeFormData();
			// Act
			await handler.handle('sendVerificationCode', undefined, formData);
			// Assert
			expect(saveLoginSettings).not.toHaveBeenCalled();
		});

		it('should show a warning with the remaining wait time and not request a code when rate limited', async () => {
			// Arrange
			verificationCodeService.isRateLimited.mockResolvedValue(true);
			verificationCodeService.getRemainingWaitTime.mockResolvedValue(123);
			const formData = makeFormData();
			// Act
			await handler.handle('sendVerificationCode', undefined, formData);
			// Assert
			expect(toast).toHaveBeenCalledWith('Please wait 123 seconds before requesting another code.', 8, 'warning');
			expect(verificationCodeService.requestVerificationCode).not.toHaveBeenCalled();
			expect(verificationCodeService.recordCodeRequest).not.toHaveBeenCalled();
		});

		it('should show an error toast and not record the request when sending fails', async () => {
			// Arrange
			verificationCodeService.requestVerificationCode.mockRejectedValue(new Error('boom'));
			const formData = makeFormData();
			// Act
			const result = await handler.handle('sendVerificationCode', undefined, formData);
			// Assert
			expect(result).toBe(true);
			expect(toast).toHaveBeenCalledWith('Failed to send verification code: boom', 10, 'error');
			expect(verificationCodeService.recordCodeRequest).not.toHaveBeenCalled();
		});

		it('should show an error toast and not build a pipeline when username is missing everywhere', async () => {
			// Arrange
			configManager = createMockAuthConfigManager('', 'US');
			handler = new AuthActionHandler(configManager, () => persist, toast, requestRestart, saveLoginSettings, log);
			const formData = makeFormData({ username: '', region: 'US' });
			// Act
			await handler.handle('sendVerificationCode', undefined, formData);
			// Assert
			expect(toast).toHaveBeenCalledWith('Enter your Roborock email address / phone number first.', 8, 'error');
			expect(RoborockAuthenticateApi).not.toHaveBeenCalled();
		});
	});

	describe('verifyCode', () => {
		it.each<[string | undefined]>([[undefined], [''], ['12345'], ['1234567'], ['12a456'], ['12 456']])(
			'should show a format error and not log in when code is %s',
			async (code) => {
				// Arrange
				const formData = makeFormData();
				// Act
				await handler.handle('verifyCode', code, formData);
				// Assert
				expect(toast).toHaveBeenCalledWith('Enter the 6-digit verification code.', 8, 'error');
				expect(authenticationService.loginWithVerificationCode).not.toHaveBeenCalled();
				expect(saveLoginSettings).not.toHaveBeenCalled();
				expect(requestRestart).not.toHaveBeenCalled();
			},
		);

		it('should accept a code with surrounding whitespace after trimming', async () => {
			// Arrange
			const formData = makeFormData();
			// Act
			await handler.handle('verifyCode', '  123456  ', formData);
			// Assert
			expect(authenticationService.loginWithVerificationCode).toHaveBeenCalledWith('a@b.c', '123456');
		});

		it('should show an error toast and not log in when username is missing everywhere', async () => {
			// Arrange
			configManager = createMockAuthConfigManager('', 'US');
			handler = new AuthActionHandler(configManager, () => persist, toast, requestRestart, saveLoginSettings, log);
			const formData = makeFormData({ username: '', region: 'US' });
			// Act
			await handler.handle('verifyCode', '123456', formData);
			// Assert
			expect(toast).toHaveBeenCalledWith('Enter your Roborock email address / phone number first.', 8, 'error');
			expect(authenticationService.loginWithVerificationCode).not.toHaveBeenCalled();
			expect(saveLoginSettings).not.toHaveBeenCalled();
		});

		it('should save user data, clear code state, show success toast and restart once when login succeeds', async () => {
			// Arrange
			authenticationService.loginWithVerificationCode.mockResolvedValue({ token: 't', region: 'us' });
			const formData = makeFormData();
			// Act
			await handler.handle('verifyCode', '123456', formData);
			// Assert
			expect(userDataRepository.saveUserData).toHaveBeenCalledWith(expect.objectContaining({ username: 'a@b.c' }));
			expect(verificationCodeService.clearCodeRequestState.mock.invocationCallOrder[0]).toBeGreaterThan(
				userDataRepository.saveUserData.mock.invocationCallOrder[0],
			);
			expect(toast).toHaveBeenCalledWith(
				'Login successful and account saved. Click Confirm, then restart Matterbridge to load your devices.',
				10,
				'success',
			);
			expect(requestRestart).toHaveBeenCalledTimes(1);
			expect(toast.mock.invocationCallOrder[0]).toBeLessThan(requestRestart.mock.invocationCallOrder[0]);
		});

		it('should show an error toast and not save or restart when login fails', async () => {
			// Arrange
			authenticationService.loginWithVerificationCode.mockRejectedValue(new Error('bad code'));
			const formData = makeFormData();
			// Act
			await handler.handle('verifyCode', '123456', formData);
			// Assert
			expect(toast).toHaveBeenCalledWith('Login failed: bad code', 10, 'error');
			expect(userDataRepository.saveUserData).not.toHaveBeenCalled();
			expect(verificationCodeService.clearCodeRequestState).not.toHaveBeenCalled();
			expect(saveLoginSettings).not.toHaveBeenCalled();
			expect(requestRestart).not.toHaveBeenCalled();
		});

		it('should show an error toast and not restart when saving user data fails', async () => {
			// Arrange
			userDataRepository.saveUserData.mockRejectedValue(new Error('disk full'));
			const formData = makeFormData();
			// Act
			await handler.handle('verifyCode', '123456', formData);
			// Assert
			expect(toast).toHaveBeenCalledWith('Login failed: disk full', 10, 'error');
			expect(saveLoginSettings).not.toHaveBeenCalled();
			expect(requestRestart).not.toHaveBeenCalled();
		});

		it('should log a warning but still show success and restart when clearing code state fails', async () => {
			// Arrange
			verificationCodeService.clearCodeRequestState.mockRejectedValue(new Error('clear failed'));
			const formData = makeFormData();
			// Act
			await handler.handle('verifyCode', '123456', formData);
			// Assert
			expect(log.warn).toHaveBeenCalledWith(expect.stringContaining('clear failed'));
			expect(toast).toHaveBeenCalledWith(expect.stringContaining('Login successful'), 10, 'success');
			expect(requestRestart).toHaveBeenCalledTimes(1);
		});

		it('should show exactly one success toast and no warning toast when login succeeds', async () => {
			// Arrange
			authenticationService.loginWithVerificationCode.mockResolvedValue({ token: 't', region: 'us' });
			const formData = makeFormData({ username: 'a@b.c', region: 'US' });
			// Act
			await handler.handle('verifyCode', '123456', formData);
			// Assert
			expect(toast).toHaveBeenCalledTimes(1);
			expect(toast).toHaveBeenCalledWith(expect.stringContaining('Login successful'), 10, 'success');
			expect(toast.mock.calls.some(([, , severity]) => severity === 'warning')).toBe(false);
		});
	});

	describe('saveLoginSettings', () => {
		it('should save the username, region and verification code method when login succeeds', async () => {
			// Arrange
			authenticationService.loginWithVerificationCode.mockResolvedValue({ token: 't', region: 'eu' });
			const formData = makeFormData({ username: '  a@b.c ', region: 'eu' });
			// Act
			await handler.handle('verifyCode', '123456', formData);
			// Assert
			expect(saveLoginSettings).toHaveBeenCalledTimes(1);
			expect(saveLoginSettings).toHaveBeenCalledWith({
				username: 'a@b.c',
				region: 'EU',
				authenticationMethod: 'VerificationCode',
			});
			expect(requestRestart).toHaveBeenCalledTimes(1);
		});

		it('should save the config manager username and region when formData has no authentication', async () => {
			// Arrange
			configManager = createMockAuthConfigManager('cfg@x.y', 'EU');
			handler = new AuthActionHandler(configManager, () => persist, toast, requestRestart, saveLoginSettings, log);
			authenticationService.loginWithVerificationCode.mockResolvedValue({ token: 't', region: 'eu' });
			const formData = asPartial<PlatformConfig>({});
			// Act
			await handler.handle('verifyCode', '123456', formData);
			// Assert
			expect(saveLoginSettings).toHaveBeenCalledWith({
				username: 'cfg@x.y',
				region: 'EU',
				authenticationMethod: 'VerificationCode',
			});
		});

		it('should show a warning toast, log a warning and still restart when saving the login settings throws', async () => {
			// Arrange
			saveLoginSettings.mockImplementation(() => {
				throw new Error('config locked');
			});
			const formData = makeFormData();
			// Act
			const result = await handler.handle('verifyCode', '123456', formData);
			// Assert
			expect(result).toBe(true);
			expect(log.warn).toHaveBeenCalledWith(expect.stringContaining('config locked'));
			expect(toast).toHaveBeenCalledWith(expect.stringContaining('were not saved'), 10, 'warning');
			expect(toast.mock.calls.some(([, , severity]) => severity === 'success')).toBe(false);
			expect(requestRestart).toHaveBeenCalledTimes(1);
		});
	});

	describe('verifyCode region', () => {
		it('should save the returned region and keep the form region as selectedRegion when they differ', async () => {
			// Arrange
			authenticationService.loginWithVerificationCode.mockResolvedValue({ token: 't', region: 'eu' });
			// Act
			await handler.handle('verifyCode', '123456', makeFormData());
			// Assert
			expect(saveLoginSettings).toHaveBeenCalledWith(expect.objectContaining({ region: 'EU' }));
			expect(userDataRepository.saveUserData).toHaveBeenCalledWith(expect.objectContaining({ selectedRegion: 'US' }));
		});

		it('should save the form region when the returned region is unknown', async () => {
			// Arrange
			authenticationService.loginWithVerificationCode.mockResolvedValue({ token: 't', region: 'xx' });
			// Act
			await handler.handle('verifyCode', '123456', makeFormData());
			// Assert
			expect(saveLoginSettings).toHaveBeenCalledWith(expect.objectContaining({ region: 'US' }));
		});
	});

	describe('passwordLogin', () => {
		const FORM_PASSWORD = 'form-secret-pw';

		function makePasswordForm(authentication: Record<string, unknown> = {}): PlatformConfig {
			return makeFormData({ username: 'a@b.c', region: 'US', password: FORM_PASSWORD, ...authentication });
		}

		function createHandler(manager: PlatformConfigManager, onLoggedIn?: () => Promise<void>): AuthActionHandler {
			return new AuthActionHandler(manager, () => persist, toast, requestRestart, saveLoginSettings, log, onLoggedIn);
		}

		beforeEach(() => {
			authenticationService.loginWithPassword.mockResolvedValue({ token: 't', region: 'eu' });
		});

		it('should log in with the form password and save the login when it succeeds', async () => {
			// Arrange
			const onLoggedIn = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
			handler = createHandler(configManager, onLoggedIn);
			// Act
			const result = await handler.handle('passwordLogin', undefined, makePasswordForm());
			// Assert
			expect(result).toBe(true);
			expect(authenticationService.loginWithPassword).toHaveBeenCalledWith('a@b.c', FORM_PASSWORD);
			expect(userDataRepository.saveUserData).toHaveBeenCalledWith(
				expect.objectContaining({ username: 'a@b.c', selectedRegion: 'US' }),
			);
			expect(saveLoginSettings).toHaveBeenCalledWith({
				username: 'a@b.c',
				region: 'EU',
				authenticationMethod: 'Password',
				password: FORM_PASSWORD,
			});
			expect(onLoggedIn.mock.invocationCallOrder[0]).toBeLessThan(requestRestart.mock.invocationCallOrder[0]);
		});

		it('should use the config password when there is no form', async () => {
			// Arrange
			handler = createHandler(createMockAuthConfigManager('a@b.c', 'US', 'cfg-pw'));
			// Act
			await handler.handle('passwordLogin', undefined, undefined);
			// Assert
			expect(authenticationService.loginWithPassword).toHaveBeenCalledWith('a@b.c', 'cfg-pw');
		});

		it('should ask for the password and ignore the config password when the form has none', async () => {
			// Arrange
			handler = createHandler(createMockAuthConfigManager('a@b.c', 'US', 'cfg-pw'));
			// Act
			await handler.handle('passwordLogin', undefined, makeFormData());
			// Assert
			expect(toast).toHaveBeenCalledWith('Enter your password first.', 8, 'error');
			expect(authenticationService.loginWithPassword).not.toHaveBeenCalled();
		});

		it('should save the form region when the returned region is unknown', async () => {
			// Arrange
			authenticationService.loginWithPassword.mockResolvedValue({ token: 't', region: 'xx' });
			// Act
			await handler.handle('passwordLogin', undefined, makePasswordForm());
			// Assert
			expect(saveLoginSettings).toHaveBeenCalledWith(expect.objectContaining({ region: 'US' }));
		});

		it('should show the reason when the login rejects with a plain string', async () => {
			// Arrange
			authenticationService.loginWithPassword.mockRejectedValue('socket closed');
			// Act
			await handler.handle('passwordLogin', undefined, makePasswordForm());
			// Assert
			expect(toast).toHaveBeenCalledWith('Login failed: socket closed', 10, 'error');
			expect(log.error).toHaveBeenCalledWith(expect.stringContaining('socket closed'));
		});

		it('should warn with the reason when saving the login throws a plain string', async () => {
			// Arrange
			saveLoginSettings.mockImplementation(() => {
				// oxlint-disable-next-line typescript/only-throw-error
				throw 'read only';
			});
			// Act
			await handler.handle('passwordLogin', undefined, makePasswordForm());
			// Assert
			expect(log.warn).toHaveBeenCalledWith('Saving the account settings failed: read only');
		});

		it('should ask for the email and not log in when the username is missing', async () => {
			// Arrange
			handler = createHandler(createMockAuthConfigManager(''));
			// Act
			await handler.handle('passwordLogin', undefined, makePasswordForm({ username: '' }));
			// Assert
			expect(toast).toHaveBeenCalledWith('Enter your Roborock email address / phone number first.', 8, 'error');
			expect(authenticationService.loginWithPassword).not.toHaveBeenCalled();
		});

		it('should ask for the password and not log in when the form password is empty', async () => {
			// Act
			await handler.handle('passwordLogin', undefined, makePasswordForm({ password: '' }));
			// Assert
			expect(toast).toHaveBeenCalledWith('Enter your password first.', 8, 'error');
			expect(authenticationService.loginWithPassword).not.toHaveBeenCalled();
		});

		it.each([
			{ error: new InvalidCredentialsError('a@b.c'), expected: 'Wrong email or password.' },
			{
				error: new AuthenticationError('failed', { originalError: 'Authentication failed: bad code: 2012' }),
				expected: 'Roborock said: bad code: 2012',
			},
			{ error: new Error('Authentication failed: slow down code: 9002'), expected: 'Too many tries' },
			{ error: new Error('network down'), expected: 'Login failed: network down' },
		])('should toast "$expected" and not save or restart when login fails', async ({ error, expected }) => {
			// Arrange
			authenticationService.loginWithPassword.mockRejectedValue(error);
			// Act
			await handler.handle('passwordLogin', undefined, makePasswordForm());
			// Assert
			expect(toast).toHaveBeenCalledWith(expect.stringContaining(expected), 10, 'error');
			expect(userDataRepository.saveUserData).not.toHaveBeenCalled();
			expect(saveLoginSettings).not.toHaveBeenCalled();
			expect(requestRestart).not.toHaveBeenCalled();
		});

		it.each([{ fails: false }, { fails: true }])(
			'should never log or toast the password when failing is $fails',
			async ({ fails }) => {
				// Arrange
				if (fails) authenticationService.loginWithPassword.mockRejectedValue(new Error('nope'));
				// Act
				await handler.handle('passwordLogin', undefined, makePasswordForm());
				// Assert
				const levels = ['debug', 'info', 'notice', 'warn', 'error'] as const;
				const logged = levels.flatMap((level) => vi.mocked(log[level]).mock.calls);
				expect(JSON.stringify([logged, toast.mock.calls])).not.toContain(FORM_PASSWORD);
			},
		);

		it('should never request a verification code when LOG IN is clicked', async () => {
			// Act
			await handler.handle('passwordLogin', undefined, makePasswordForm());
			// Assert
			expect(verificationCodeService.requestVerificationCode).not.toHaveBeenCalled();
		});
	});

	describe('auth resolution and pipeline wiring', () => {
		it('should fall back to config username and region when formData is undefined', async () => {
			// Arrange
			configManager = createMockAuthConfigManager('cfg@x.y', 'EU');
			handler = new AuthActionHandler(configManager, () => persist, toast, requestRestart, saveLoginSettings, log);
			// Act
			await handler.handle('sendVerificationCode', undefined, undefined);
			// Assert
			expect(RoborockAuthenticateApi).toHaveBeenCalledWith(log, expect.anything(), 'sess-1', 'https://EU', undefined);
			expect(verificationCodeService.requestVerificationCode).toHaveBeenCalledWith('cfg@x.y');
		});

		it('should upper-case a lowercase formData region before resolving the base url', async () => {
			// Arrange
			const formData = makeFormData({ username: 'a@b.c', region: 'eu' });
			// Act
			await handler.handle('sendVerificationCode', undefined, formData);
			// Assert
			expect(RoborockAuthenticateApi).toHaveBeenCalledWith(log, expect.anything(), 'sess-1', 'https://EU', undefined);
		});

		it('should prefer the formData username over the config username', async () => {
			// Arrange
			const formData = makeFormData({ username: 'form@x.y', region: 'US' });
			// Act
			await handler.handle('sendVerificationCode', undefined, formData);
			// Assert
			expect(verificationCodeService.requestVerificationCode).toHaveBeenCalledWith('form@x.y');
		});

		it('should construct the auth pipeline with the persisted session id and region url', async () => {
			// Arrange
			const formData = makeFormData();
			// Act
			await handler.handle('sendVerificationCode', undefined, formData);
			// Assert
			expect(RoborockAuthenticateApi).toHaveBeenCalledWith(log, expect.anything(), 'sess-1', 'https://US', undefined);
			expect(RoborockAuthGateway).toHaveBeenCalledTimes(1);
			expect(AuthenticationStateRepository).toHaveBeenCalledWith(persist);
			expect(AuthenticationService).toHaveBeenCalledTimes(1);
			expect(UserDataRepository).toHaveBeenCalledWith(persist, configManager, log);
			expect(VerificationCodeService).toHaveBeenCalledTimes(1);
		});
	});

	describe('region lookup', () => {
		it('should give the pipeline the four lookup urls in order when the region is AUTO', async () => {
			// Arrange
			const formData = makeFormData({ username: 'a@b.c', region: 'AUTO' });
			// Act
			await handler.handle('sendVerificationCode', undefined, formData);
			// Assert
			expect(RoborockAuthenticateApi).toHaveBeenCalledWith(log, expect.anything(), 'sess-1', 'https://AUTO', [
				'https://US',
				'https://EU',
				'https://CN',
				'https://RU',
			]);
		});
	});

	describe('error handling and logging', () => {
		it('should resolve true and show an unexpected error toast when the session id lookup rejects', async () => {
			// Arrange
			mockGetOrCreateSessionId.mockRejectedValue(new Error('disk'));
			const formData = makeFormData();
			// Act
			const result = await handler.handle('sendVerificationCode', undefined, formData);
			// Assert
			expect(result).toBe(true);
			expect(toast).toHaveBeenCalledWith('Unexpected error: disk', 10, 'error');
			expect(log.error).toHaveBeenCalled();
		});

		it('should never log the verification code or token values', async () => {
			// Arrange
			authenticationService.loginWithVerificationCode.mockResolvedValue({ token: 'secret-token', region: 'us' });
			const formData = makeFormData();
			// Act
			await handler.handle('verifyCode', '123456', formData);
			// Assert
			const levels = ['debug', 'info', 'notice', 'warn', 'error'] as const;
			const logged = levels.flatMap((level) => vi.mocked(log[level]).mock.calls.map((args) => JSON.stringify(args)));
			expect(logged.some((entry) => entry.includes('123456'))).toBe(false);
			expect(logged.some((entry) => entry.includes('secret-token'))).toBe(false);
		});
	});
});
