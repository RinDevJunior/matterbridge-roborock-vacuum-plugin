import * as axios from 'axios';
import { MatterbridgeDynamicPlatform } from 'matterbridge';
import type { AnsiLogger } from 'matterbridge/logger';
import { debugStringify } from 'matterbridge/logger';
import NodePersist from 'node-persist';

import { getLookupUrls } from '../initialData/regionChoice.js';
import { getBaseUrl } from '../initialData/regionUrls.js';
import { RoborockAuthenticateApi } from '../roborockCommunication/api/authClient.js';
import { RoborockIoTApi } from '../roborockCommunication/api/iotClient.js';
import type { Device } from '../roborockCommunication/models/index.js';
import { RoborockService } from '../services/roborockService.js';
import { isSupportedDevice } from '../share/helper.js';
import { redactSecrets, summarizeDevice } from '../share/logSafety.js';
import { WssSendSnackbarMessage } from '../types/WssSendSnackbarMessage.js';
import { DeviceRegistry } from './deviceRegistry.js';
import { PlatformConfigManager } from './platformConfigManager.js';
import { getOrCreateSessionId } from './sessionIdStore.js';
import { publishVacuumPicker } from './vacuumPickerSchema.js';

/** Step that stopped the last discovery; undefined when none did. */
export type DiscoveryProblem = 'login' | 'account' | 'noVacuum' | 'connection';

/**
 * Handles device discovery: authentication, API calls, and device filtering.
 */
export class DeviceDiscovery {
	public roborockService: RoborockService | undefined;
	public devices: Device[] = [];
	public problem: DiscoveryProblem | undefined;

	public constructor(
		private readonly platform: MatterbridgeDynamicPlatform,
		private readonly configManager: PlatformConfigManager,
		private readonly registry: DeviceRegistry,
		private readonly getPersistanceStorage: () => NodePersist.LocalStorage,
		private readonly toastMessage: WssSendSnackbarMessage,
		private readonly log: AnsiLogger,
		private readonly onLoginWorked: () => Promise<void> = () => Promise.resolve(),
	) {}

	public async discoverDevices(): Promise<boolean> {
		this.log.info('startDeviceDiscovery start');

		const cleanModeSettings = this.configManager.cleanModeSettings;
		if (cleanModeSettings) {
			this.log.notice(
				`Custom Clean Mode Mapping Enabled: ${this.configManager.isCustomCleanModeMappingEnabled ? 'Enabled' : 'Disabled'},
         Clean Mode Settings: ${debugStringify(cleanModeSettings)}`,
			);
		}

		const persist = this.getPersistanceStorage();

		const sessionId = await getOrCreateSessionId(persist, this.log);
		const axiosInstance: Pick<axios.AxiosStatic, 'create'> = axios.default ?? axios;
		const region = this.configManager.region;
		const baseUrl = getBaseUrl(region);
		const lookupUrls = getLookupUrls(region);
		this.log.debug(`Using region: ${region} (${lookupUrls ? 'automatic lookup' : baseUrl})`);

		this.roborockService = new RoborockService(
			{
				authenticateApiFactory: (_, url) =>
					new RoborockAuthenticateApi(this.log, axiosInstance, sessionId, url, lookupUrls),
				iotApiFactory: (_, ud) => new RoborockIoTApi(ud, this.log, axiosInstance),
				refreshInterval: this.configManager.refreshInterval,
				baseUrl,
				persist,
				configManager: this.configManager,
				toastMessage: this.toastMessage,
			},
			this.log,
			this.configManager,
		);

		this.problem = 'login';
		const { userData, shouldContinue } = await this.roborockService.authenticate();
		if (!shouldContinue || !userData || !this.roborockService) {
			this.log.info('Authentication incomplete, waiting for user action.');
			return false;
		}

		this.log.debug('Initializing - userData:', debugStringify(redactSecrets(userData)));
		this.problem = 'account';
		const devices = await this.roborockService.listDevices();
		this.problem = undefined;
		await this.onLoginWorked();
		this.log.notice('Initializing - devices: ', devices.map((d) => summarizeDevice(d)).join('; '));

		this.registerSelectableDevices(devices);
		this.devices = devices;
		await publishVacuumPicker(
			this.platform,
			devices,
			this.configManager.whiteList,
			this.log,
			this.configManager.rawConfig,
		);

		this.log.notice('Whitelist entries: ', debugStringify(this.configManager.whiteList));

		let vacuums: Device[] = [];

		for (const device of devices) {
			const isDeviceAllowed = this.configManager.isDeviceAllowed({ duid: device.duid, serialNumber: device.sn });
			const isDeviceSupported = isSupportedDevice(device.specs.model);
			if (isDeviceAllowed && isDeviceSupported) {
				vacuums.push(device);
			} else {
				this.log.warn(
					`Ignoring device: ${device.duid} isDeviceAllowed = ${isDeviceAllowed}, isDeviceSupported = ${isDeviceSupported}`,
				);
			}
		}

		if (vacuums.length === 0) {
			this.log.error('Initializing: No device found');
			this.problem = 'noVacuum';
			return false;
		}

		if (!this.configManager.isServerModeEnabled) {
			vacuums = [vacuums[0]]; // If server mode is not enabled, only use the first vacuum
		}

		this.problem = 'connection';
		for (const vacuum of vacuums) {
			await this.roborockService.initializeMessageClient(vacuum, userData);
			this.registry.registerDevice(vacuum);
		}
		this.problem = undefined;
		return true;
	}

	private registerSelectableDevices(devices: Device[]): void {
		for (const device of devices) {
			if (isSupportedDevice(device.specs.model)) {
				// Must equal the endpoint serial number, or Matterbridge lists the vacuum twice
				this.platform.setSelectDevice(device.sn || device.duid, device.name, undefined, 'wifi');
			}
		}
	}
}
