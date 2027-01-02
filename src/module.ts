import Path from 'node:path';

import type { PlatformConfig, PlatformMatterbridge } from 'matterbridge';
import { MatterbridgeDynamicPlatform } from 'matterbridge';
import type { AnsiLogger } from 'matterbridge/logger';
import { LogLevel } from 'matterbridge/logger';
import NodePersist from 'node-persist';

import {
	DEFAULT_REFRESH_INTERVAL_SECONDS,
	REFRESH_INTERVAL_BUFFER_MS,
	SMTP_PROVIDER_PRESETS,
	UNREGISTER_DEVICES_DELAY_MS,
} from './constants/index.js';
import type { RoborockPluginPlatformConfig } from './model/RoborockPluginPlatformConfig.js';
import type { LoginSettings } from './platform/authActionHandler.js';
import { AuthActionHandler } from './platform/authActionHandler.js';
import type { ConfigMigrationResult } from './platform/configMigration.js';
import { mirrorOldSettings, runConfigMigrations } from './platform/configMigration.js';
import { DeviceConfigurator } from './platform/deviceConfigurator.js';
import { DeviceDiscovery } from './platform/deviceDiscovery.js';
// Platform layer imports
import { DeviceRegistry } from './platform/deviceRegistry.js';
import { EmailActionHandler } from './platform/emailActionHandler.js';
import { LoginSchemaPublisher } from './platform/loginSchema.js';
import { MaintenanceActionHandler } from './platform/maintenanceActionHandler.js';
import { PlatformConfigManager } from './platform/platformConfigManager.js';
import { PlatformState } from './platform/platformState.js';
import { PluginCommands } from './platform/pluginCommands/pluginCommands.js';
import { watchSchema } from './platform/schemaWatcher.js';
import { answerCommandRequest, answerTurnedOff, readStatusPage } from './platform/statusPage/statusPage.js';
import { buildVacuumPickerSchema } from './platform/vacuumPickerSchema.js';
import { PlatformRunner } from './platformRunner.js';
import { CleaningRunStateStore } from './services/cleaningRunStateStore.js';
import type { RoborockService } from './services/roborockService.js';
import { PLUGIN_NAME } from './settings.js';
import { CLEANING_RUN_KEY_PREFIX } from './share/cleaningRunSnapshot.js';
import { checkDependencyVersions } from './share/dependency-check.js';
import { FilterLogger } from './share/filterLogger.js';
import type { WssSendSnackbarMessage } from './types/WssSendSnackbarMessage.js';
import { getWssSendSnackbarMessage } from './types/WssSendSnackbarMessage.js';

export default function initializePlugin(
	matterbridge: PlatformMatterbridge,
	log: AnsiLogger,
	config: PlatformConfig,
): RoborockMatterbridgePlatform {
	const roborockConfig = config as RoborockPluginPlatformConfig;
	const migration = runConfigMigrations(roborockConfig, log);
	return new RoborockMatterbridgePlatform(matterbridge, log, roborockConfig, migration);
}

/**
 * Roborock vacuum platform for Matterbridge.
 * Orchestrates device discovery, configuration, and lifecycle management.
 */
export class RoborockMatterbridgePlatform extends MatterbridgeDynamicPlatform {
	public platformRunner: PlatformRunner;
	public persist: NodePersist.LocalStorage;
	public cleaningRunStateStore: CleaningRunStateStore | undefined;

	// Platform layer
	public readonly registry: DeviceRegistry;
	public readonly configManager: PlatformConfigManager;
	public readonly discovery: DeviceDiscovery;
	public readonly configurator: DeviceConfigurator;
	public readonly state: PlatformState;

	private rvcInterval: NodeJS.Timeout | undefined;
	private snackbarMessage: WssSendSnackbarMessage;
	private readonly pluginCommands: PluginCommands;
	private readonly authActionHandler: AuthActionHandler;
	private readonly maintenanceActionHandler: MaintenanceActionHandler;
	private readonly emailActionHandler: EmailActionHandler;
	private readonly loginSchema: LoginSchemaPublisher;
	private pendingLegacyClearStorage = false;
	private closeSchemaWatcher: (() => void) | undefined;
	private storageReady: Promise<void> | undefined;

	public get roborockService(): RoborockService | undefined {
		return this.discovery.roborockService;
	}

	public set roborockService(value: RoborockService | undefined) {
		this.discovery.roborockService = value;
	}

	public get rrHomeId(): number | undefined {
		return this.configurator.rrHomeId;
	}

	public set rrHomeId(value: number | undefined) {
		this.configurator.rrHomeId = value;
	}

	constructor(
		matterbridge: PlatformMatterbridge,
		logger: AnsiLogger,
		override config: RoborockPluginPlatformConfig,
		private readonly migration: ConfigMigrationResult = {
			configChanged: false,
			clearLogin: false,
			clearStorage: false,
		},
	) {
		super(matterbridge, new FilterLogger(logger, config.troubleshooting?.sanitizeSensitiveLogs ?? true), config);
		logger.logLevel = this.config.troubleshooting?.debug ? LogLevel.DEBUG : LogLevel.INFO;

		checkDependencyVersions(this);
		this.log.info('Initializing platform:', this.config.name);

		// Initialize persistence
		const persistDir = Path.join(this.matterbridge.matterbridgePluginDirectory, PLUGIN_NAME, 'persist');
		this.persist = NodePersist.create({ dir: persistDir });

		// Initialize platform layer
		this.configManager = PlatformConfigManager.create(config, this.log);
		this.registry = new DeviceRegistry();
		this.state = new PlatformState();
		this.platformRunner = new PlatformRunner(this);

		// Create discovery and configurator
		this.snackbarMessage = getWssSendSnackbarMessage(this);
		this.loginSchema = new LoginSchemaPublisher(this, this.configManager, () => this.persist, this.log);
		this.discovery = new DeviceDiscovery(
			this,
			this.configManager,
			this.registry,
			() => this.persist,
			this.snackbarMessage,
			this.log,
			() => this.loginSchema.confirmLogin(),
		);
		this.configurator = new DeviceConfigurator(
			this,
			this.configManager,
			this.registry,
			() => this.platformRunner,
			this.snackbarMessage,
			this.log,
		);
		this.pluginCommands = new PluginCommands(this);
		this.authActionHandler = new AuthActionHandler(
			this.configManager,
			() => this.persist,
			this.snackbarMessage,
			() => this.wssSendRestartRequired(),
			(login) => this.saveLoginSettings(login),
			this.log,
			() => this.loginSchema.confirmLogin(),
		);
		this.maintenanceActionHandler = new MaintenanceActionHandler(
			this.configManager,
			() => this.persist,
			this.snackbarMessage,
			() => this.wssSendRestartRequired(),
			() => this.unregisterAllDevices(UNREGISTER_DEVICES_DELAY_MS),
			(c) => this.saveConfig(c),
			this.log,
		);
		this.emailActionHandler = new EmailActionHandler(this.configManager, this.snackbarMessage, this.log);
	}

	// #region Lifecycle
	public override async onStart(reason?: string): Promise<void> {
		this.state.setStartFinished(false);
		try {
			await this.startPlatform(reason);
		} finally {
			this.state.setStartFinished(true);
		}
	}

	private async startPlatform(reason?: string): Promise<void> {
		this.log.notice('onStart called with reason:', reason ?? 'none');

		this.closeSchemaWatcher?.();
		this.closeSchemaWatcher = watchSchema(
			(schema) =>
				this.setSchema(
					buildVacuumPickerSchema(schema, this.discovery.devices, this.config.devices?.whiteList ?? [], this.config),
				),
			this.log,
		);

		await this.ready;
		await this.clearSelect();
		await this.initStorage();

		// Only the first start after an upgrade or a fresh install copies. Later copies happen when the config is saved.
		const firstCopy = !this.config.oldSettingsCopied && mirrorOldSettings(this.config);
		if (this.migration.configChanged || firstCopy) this.saveMigratedConfig();
		this.pendingLegacyClearStorage = this.migration.clearStorage;
		if (this.pendingLegacyClearStorage) return;

		if (this.migration.clearLogin) {
			await this.persist.clear();
		}
		await this.loginSchema.publish();

		if (this.configManager.isPersistCleaningStateEnabled) {
			this.cleaningRunStateStore = new CleaningRunStateStore(this.persist, this.log);
		} else {
			await this.removeSavedCleaningRuns();
		}

		if (!this.configManager.validateConfig()) {
			this.log.error('"username" (email address) is required in the config');
			this.snackbarMessage('"username" (email address) is required in the config', 5, 'error');
			this.state.setStartupCompleted(false);
			return;
		}

		const smtpWarning = this.configManager.smtpPairingWarning;
		if (smtpWarning) this.log.warn(smtpWarning);

		const shouldContinue = await this.discovery.discoverDevices();
		if (!shouldContinue) {
			this.log.error('Device discovery failed to start.');
			this.state.setStartupCompleted(false);
			return;
		}

		if (!this.discovery.roborockService) {
			this.log.error('Initializing: RoborockService is undefined');
			this.state.setStartupCompleted(false);
			return;
		}
		await this.configurator.onConfigureDevice(this.discovery.roborockService);

		this.log.notice('onStart finished');
		this.state.setStartupCompleted(true);
	}

	/** Opens the storage once. Buttons can be pressed before the first start, when the plugin is only loaded. */
	private initStorage(): Promise<void> {
		this.storageReady ??= this.openStorage();
		return this.storageReady;
	}

	private async openStorage(): Promise<void> {
		try {
			await this.persist.init();
		} catch (error) {
			this.storageReady = undefined; // let the next call try again
			throw error;
		}
	}

	private saveLoginSettings(login: LoginSettings): void {
		// Matterbridge replaces this.config with a copy on every save, so the config manager can hold an older object.
		for (const config of new Set([this.config, this.configManager.rawConfig])) {
			config.authentication = { ...config.authentication, ...login };
		}
		this.saveConfig(this.config);
	}

	private saveMigratedConfig(): void {
		try {
			this.saveConfig(this.config);
		} catch (error) {
			this.log.warn(`Could not save the migrated config: ${error instanceof Error ? error.message : String(error)}`);
		}
	}

	private async removeSavedCleaningRuns(): Promise<void> {
		try {
			const keys = await this.persist.keys();
			for (const key of keys.filter((k) => k.startsWith(CLEANING_RUN_KEY_PREFIX))) {
				await this.persist.removeItem(key);
			}
		} catch (error) {
			this.log.warn(`Failed to remove saved cleaning state: ${error instanceof Error ? error.message : String(error)}`);
		}
	}

	public override async onConfigure(): Promise<void> {
		await super.onConfigure();
		this.log.notice('onConfigure called');

		if (this.pendingLegacyClearStorage) {
			this.pendingLegacyClearStorage = false;
			this.log.warn('Clearing persistence storage (legacy "Clear Storage On Startup" switch was on).');
			await this.maintenanceActionHandler.clearStorageWithoutConfirmation();
			await this.loginSchema.publish();
		}

		if (!this.state.isStartupCompleted) {
			return;
		}

		const intervalMs =
			(this.configManager.refreshInterval ?? DEFAULT_REFRESH_INTERVAL_SECONDS) * 1000 + REFRESH_INTERVAL_BUFFER_MS;

		this.rvcInterval = setInterval(async () => {
			try {
				await this.platformRunner.requestHomeData();
			} catch (error) {
				this.log.error(`requestHomeData (interval) failed: ${error instanceof Error ? error.message : String(error)}`);
			}
		}, intervalMs);

		this.platformRunner.startWatchdog();

		this.snackbarMessage('Roborock Vacuum Plugin is ready', 5, 'success');
	}

	public override async onShutdown(reason?: string): Promise<void> {
		await super.onShutdown(reason);
		this.log.notice('onShutdown called with reason:', reason ?? 'none');

		this.closeSchemaWatcher?.();
		this.closeSchemaWatcher = undefined;

		if (this.rvcInterval) {
			clearInterval(this.rvcInterval);
			this.rvcInterval = undefined;
		}

		this.platformRunner.burstPolling.stopAllBurstPolling();
		this.platformRunner.stopWatchdog();

		if (this.roborockService) {
			await this.roborockService.stopService();
			this.roborockService = undefined;
		}

		if (this.configManager.unregisterOnShutdown) {
			await this.unregisterAllDevices(UNREGISTER_DEVICES_DELAY_MS);
		}

		this.state.setStartupCompleted(false);
		this.state.setStartFinished(false);
	}

	/** Data and commands for the plugin's status page. */
	public override async onFetch(
		method: string,
		path?: string,
		query?: Record<string, unknown>,
		body?: unknown,
	): Promise<unknown> {
		// this.config is the live one: Matterbridge replaces it when the settings are saved, without a restart
		// Only a real true turns the page on: a saved config may hold the string 'false', which is truthy
		if (!Object.is(this.config.advanced?.enableStatusPage, true)) return answerTurnedOff(method, path);
		if (path === 'command') return answerCommandRequest(this.pluginCommands, method, body);
		return readStatusPage(this, method, path);
	}

	public override async onChangeLoggerLevel(logLevel: LogLevel): Promise<void> {
		this.log.notice(`Change ${PLUGIN_NAME} log level: ${logLevel} (was ${this.log.logLevel})`);
		this.log.logLevel = logLevel;
	}

	public override async onAction(
		action: string,
		value?: string,
		id?: string,
		formData?: PlatformConfig,
	): Promise<void> {
		try {
			await this.initStorage();
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			this.log.error(`Could not open the plugin storage: ${message}`);
			this.snackbarMessage(`Unexpected error: ${message}`, 10, 'error');
			return;
		}

		if (await this.authActionHandler.handle(action, value, formData)) return;
		if (await this.maintenanceActionHandler.handle(action, value)) {
			await this.loginSchema.publish();
			return;
		}
		if (await this.emailActionHandler.handle(action, formData)) return;
		this.log.debug(`Ignoring unknown action "${action}"${id ? ` (id: ${id})` : ''}`);
	}

	public override saveConfig(config: PlatformConfig): void {
		this.refreshOldSettings(config);
		super.saveConfig(config);
	}

	/** Matterbridge calls this after it wrote a saved config, so a changed copy has to be saved again. */
	public override async onConfigChanged(config: PlatformConfig): Promise<void> {
		if (!this.refreshOldSettings(config)) return;
		try {
			this.saveConfig(config);
		} catch (error) {
			this.log.warn(
				`Could not save the settings copy for older versions: ${error instanceof Error ? error.message : String(error)}`,
			);
		}
	}

	/**
	 * Fills in the email provider's server settings, then updates the old sections of a config that already has them.
	 * Returns true when something changed.
	 */
	private refreshOldSettings(config: PlatformConfig): boolean {
		const roborockConfig = config as RoborockPluginPlatformConfig;
		const presetWritten = this.writeSmtpPreset(roborockConfig);
		// Without the marker this may be a pre-upgrade settings page; the next start migrates it instead.
		const copied = roborockConfig.oldSettingsCopied === true && mirrorOldSettings(roborockConfig);
		return presetWritten || copied;
	}

	/** Saves the Gmail/iCloud server settings, so an older version still has them after a downgrade. */
	private writeSmtpPreset(config: RoborockPluginPlatformConfig): boolean {
		const email = config.email;
		const preset = SMTP_PROVIDER_PRESETS.get(email?.smtpProvider ?? 'other');
		if (!preset) return false;
		if (
			email.smtpHost === preset.smtpHost &&
			email.smtpPort === preset.smtpPort &&
			email.smtpSecure === preset.smtpSecure
		) {
			return false;
		}
		Object.assign(email, preset);
		return true;
	}
	// #endregion Lifecycle
}
