import type { AnsiLogger } from 'matterbridge/logger';
import type NodePersist from 'node-persist';

import type { RoborockPluginPlatformConfig } from '../model/RoborockPluginPlatformConfig.js';
import { UserDataRepository } from '../services/authentication/UserDataRepository.js';
import type { WssSendSnackbarMessage } from '../types/WssSendSnackbarMessage.js';
import { PlatformConfigManager } from './platformConfigManager.js';

export const RE_LOGIN_ACTION = 'reLogin';
export const CLEAR_STORAGE_ACTION = 'clearStorage';
const CLEAR_STORAGE_WORD = 'CLEAR';

/**
 * Handles the RE-LOGIN and CLEAR STORAGE frontend buttons. Never throws.
 */
export class MaintenanceActionHandler {
	public constructor(
		private readonly configManager: PlatformConfigManager,
		private readonly getPersistanceStorage: () => NodePersist.LocalStorage,
		private readonly toastMessage: WssSendSnackbarMessage,
		private readonly requestRestart: () => void,
		private readonly unregisterAllDevices: () => Promise<void>,
		private readonly saveConfig: (config: RoborockPluginPlatformConfig) => void,
		private readonly log: AnsiLogger,
	) {}

	/**
	 * Returns true when `action` was RE-LOGIN or CLEAR STORAGE (handled), false otherwise.
	 * CLEAR STORAGE only runs when `value` is the word CLEAR. Never throws.
	 */
	public async handle(action: string, value?: string): Promise<boolean> {
		if (action === RE_LOGIN_ACTION) {
			await this.runSafely(action, () => this.reLogin());
			return true;
		}
		if (action === CLEAR_STORAGE_ACTION) {
			if (value?.trim().toUpperCase() !== CLEAR_STORAGE_WORD) {
				this.log.warn('Storage not cleared: the confirmation word was not typed.');
				this.toastMessage(`Nothing was deleted. Type ${CLEAR_STORAGE_WORD} to clear storage.`, 10, 'warning');
				return true;
			}
			await this.clearStorageWithoutConfirmation();
			return true;
		}
		return false;
	}

	/** Clears storage without the typed word, for the retired "Clear Storage On Startup" switch. Never throws. */
	public async clearStorageWithoutConfirmation(): Promise<void> {
		await this.runSafely(CLEAR_STORAGE_ACTION, () => this.clearStorage());
	}

	private async runSafely(action: string, run: () => Promise<void>): Promise<void> {
		try {
			await run();
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			this.log.error(`Maintenance action "${action}" failed: ${message}`);
			this.toastMessage(`Unexpected error: ${message}`, 10, 'error');
		}
	}

	private async reLogin(): Promise<void> {
		try {
			await new UserDataRepository(this.getPersistanceStorage(), this.configManager, this.log).clearUserData();
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			this.log.error(`Deleting the saved login failed: ${message}`);
			this.toastMessage(`Failed to delete the saved login: ${message}`, 10, 'error');
			return;
		}
		this.toastMessage('Saved login deleted. Restart Matterbridge to log in again.', 10, 'success');
		this.requestRestart();
	}

	private async clearStorage(): Promise<void> {
		this.log.warn('Clearing persistence storage as requested.');
		try {
			await this.getPersistanceStorage().clear();
			await this.unregisterAllDevices();
			const rawConfig = this.configManager.rawConfig;
			if (rawConfig.authentication?.verificationCode) {
				rawConfig.authentication.verificationCode = '';
				this.saveConfig(rawConfig);
			}
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			this.log.error(`Error clearing persistence storage: ${message}`);
			this.toastMessage(`Failed to clear storage: ${message}`, 10, 'error');
			return;
		}
		this.toastMessage('Storage cleared. Restart Matterbridge, then log in again.', 10, 'success');
		this.requestRestart();
	}
}
