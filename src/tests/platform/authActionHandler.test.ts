import type { PlatformConfig } from 'matterbridge';
import type { AnsiLogger } from 'matterbridge/logger';
import type NodePersist from 'node-persist';
import { beforeEach, describe, expect, it, type Mock, vi } from 'vitest';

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
const authenticationService = vi.hoisted(() => ({ loginWithVerificationCode: vi.fn() }));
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

function createMockAuthConfigManager(username = 'a@b.c', region = 'US', alwaysExecute = false): PlatformConfigManager {
	const configManager = createMockConfigManager();
	Object.defineProperty(configManager, 'username', { get: () => username, configurable: true });
	Object.defineProperty(configManager, 'region', { get: () => region, configurable: true });
	Object.defineProperty(configManager, 'alwaysExecuteAuthentication', { get: () => alwaysExecute, configurable: true });
	return configManager;
}

describe('AuthActionHandler', () => {
	let log: AnsiLogger;
	let persist: NodePersist.LocalStorage;
	let configManager: PlatformConfigManager;
	let toast: Mock<WssSendSnackbarMessage>;
	let requestRestart: Mock<() => void>;
	let handler: AuthActionHandler;

	beforeEach(() => {
		vi.clearAllMocks();

		log = createMockLogger();
		persist = createMockLocalStorage();
		configManager = createMockAuthConfigManager();
		toast = vi.fn<WssSendSnackbarMessage>();
		requestRestart = vi.fn<() => void>();

		mockGetOrCreateSessionId.mockResolvedValue('sess-1');
		verificationCodeService.isRateLimited.mockResolvedValue(false);
		verificationCodeService.getRemainingWaitTime.mockResolvedValue(0);
		verificationCodeService.requestVerificationCode.mockResolvedValue(undefined);
		verificationCodeService.recordCodeRequest.mockResolvedValue(undefined);
		verificationCodeService.clearCodeRequestState.mockResolvedValue(undefined);
		authenticationService.loginWithVerificationCode.mockResolvedValue({ token: 't', region: 'us' });
		userDataRepository.saveUserData.mockResolvedValue(undefined);

		handler = new AuthActionHandler(configManager, () => persist, toast, requestRestart, log);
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
			expect(toast).toHaveBeenCalledWith(expect.stringContaining('Verification code sent'), 10000, 'success');
		});

		it('should show a warning with the remaining wait time and not request a code when rate limited', async () => {
			// Arrange
			verificationCodeService.isRateLimited.mockResolvedValue(true);
			verificationCodeService.getRemainingWaitTime.mockResolvedValue(123);
			const formData = makeFormData();
			// Act
			await handler.handle('sendVerificationCode', undefined, formData);
			// Assert
			expect(toast).toHaveBeenCalledWith('Please wait 123 seconds before requesting another code.', 8000, 'warning');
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
			expect(toast).toHaveBeenCalledWith('Failed to send verification code: boom', 10000, 'error');
			expect(verificationCodeService.recordCodeRequest).not.toHaveBeenCalled();
		});

		it('should show an error toast and not build a pipeline when username is missing everywhere', async () => {
			// Arrange
			configManager = createMockAuthConfigManager('', 'US');
			handler = new AuthActionHandler(configManager, () => persist, toast, requestRestart, log);
			const formData = makeFormData({ username: '', region: 'US' });
			// Act
			await handler.handle('sendVerificationCode', undefined, formData);
			// Assert
			expect(toast).toHaveBeenCalledWith('Enter your Roborock email address / phone number first.', 8000, 'error');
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
				expect(toast).toHaveBeenCalledWith('Enter the 6-digit verification code.', 8000, 'error');
				expect(authenticationService.loginWithVerificationCode).not.toHaveBeenCalled();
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
			handler = new AuthActionHandler(configManager, () => persist, toast, requestRestart, log);
			const formData = makeFormData({ username: '', region: 'US' });
			// Act
			await handler.handle('verifyCode', '123456', formData);
			// Assert
			expect(toast).toHaveBeenCalledWith('Enter your Roborock email address / phone number first.', 8000, 'error');
			expect(authenticationService.loginWithVerificationCode).not.toHaveBeenCalled();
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
				'Login successful. Restart Matterbridge to load your devices.',
				10000,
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
			expect(toast).toHaveBeenCalledWith('Login failed: bad code', 10000, 'error');
			expect(userDataRepository.saveUserData).not.toHaveBeenCalled();
			expect(verificationCodeService.clearCodeRequestState).not.toHaveBeenCalled();
			expect(requestRestart).not.toHaveBeenCalled();
		});

		it('should show an error toast and not restart when saving user data fails', async () => {
			// Arrange
			userDataRepository.saveUserData.mockRejectedValue(new Error('disk full'));
			const formData = makeFormData();
			// Act
			await handler.handle('verifyCode', '123456', formData);
			// Assert
			expect(toast).toHaveBeenCalledWith('Login failed: disk full', 10000, 'error');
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
			expect(toast).toHaveBeenCalledWith(expect.stringContaining('Login successful'), 10000, 'success');
			expect(requestRestart).toHaveBeenCalledTimes(1);
		});

		it('should show a force authentication warning after the success toast when forceAuthentication is true', async () => {
			// Arrange
			const formData = makeFormData({ username: 'a@b.c', region: 'US', forceAuthentication: true });
			// Act
			await handler.handle('verifyCode', '123456', formData);
			// Assert
			expect(toast).toHaveBeenCalledWith(expect.stringContaining('Force Authentication'), 15000, 'warning');
			expect(toast.mock.invocationCallOrder[1]).toBeGreaterThan(toast.mock.invocationCallOrder[0]);
			expect(requestRestart).toHaveBeenCalledTimes(1);
		});

		it('should show no warning toast when forceAuthentication is false', async () => {
			// Arrange
			const formData = makeFormData({ username: 'a@b.c', region: 'US', forceAuthentication: false });
			// Act
			await handler.handle('verifyCode', '123456', formData);
			// Assert
			expect(toast).toHaveBeenCalledTimes(1);
			expect(toast).toHaveBeenCalledWith(expect.stringContaining('Login successful'), 10000, 'success');
			expect(toast.mock.calls.some(([, , severity]) => severity === 'warning')).toBe(false);
		});

		it('should fall back to alwaysExecuteAuthentication for forceAuthentication when formData omits it', async () => {
			// Arrange
			configManager = createMockAuthConfigManager('a@b.c', 'US', true);
			handler = new AuthActionHandler(configManager, () => persist, toast, requestRestart, log);
			const formData = makeFormData({ username: 'a@b.c', region: 'US' });
			// Act
			await handler.handle('verifyCode', '123456', formData);
			// Assert
			expect(toast).toHaveBeenCalledWith(expect.stringContaining('Force Authentication'), 15000, 'warning');
		});
	});

	describe('auth resolution and pipeline wiring', () => {
		it('should fall back to config username and region when formData is undefined', async () => {
			// Arrange
			configManager = createMockAuthConfigManager('cfg@x.y', 'EU');
			handler = new AuthActionHandler(configManager, () => persist, toast, requestRestart, log);
			// Act
			await handler.handle('sendVerificationCode', undefined, undefined);
			// Assert
			expect(RoborockAuthenticateApi).toHaveBeenCalledWith(log, expect.anything(), 'sess-1', 'https://EU');
			expect(verificationCodeService.requestVerificationCode).toHaveBeenCalledWith('cfg@x.y');
		});

		it('should upper-case a lowercase formData region before resolving the base url', async () => {
			// Arrange
			const formData = makeFormData({ username: 'a@b.c', region: 'eu' });
			// Act
			await handler.handle('sendVerificationCode', undefined, formData);
			// Assert
			expect(RoborockAuthenticateApi).toHaveBeenCalledWith(log, expect.anything(), 'sess-1', 'https://EU');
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
			expect(RoborockAuthenticateApi).toHaveBeenCalledWith(log, expect.anything(), 'sess-1', 'https://US');
			expect(RoborockAuthGateway).toHaveBeenCalledTimes(1);
			expect(AuthenticationStateRepository).toHaveBeenCalledWith(persist);
			expect(AuthenticationService).toHaveBeenCalledTimes(1);
			expect(UserDataRepository).toHaveBeenCalledWith(persist, configManager, log);
			expect(VerificationCodeService).toHaveBeenCalledTimes(1);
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
			expect(toast).toHaveBeenCalledWith('Unexpected error: disk', 10000, 'error');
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
