import type { MatterbridgeDynamicPlatform, MatterbridgeEndpoint } from 'matterbridge';
import type { AnsiLogger } from 'matterbridge/logger';
import { debugStringify } from 'matterbridge/logger';
import { UINT16_MAX, UINT32_MAX, VendorId } from 'matterbridge/matter';
import { BridgedDeviceBasicInformation, Identify, ServiceArea } from 'matterbridge/matter/clusters';
import { isValidNumber, isValidString } from 'matterbridge/utils';

import { ROUTINE_MAP_ID } from '../constants/ids.js';
import { MapInfo, RoomMap } from '../core/application/models/index.js';
import { HomeEntity } from '../core/domain/entities/Home.js';
import type { MatterOverrideSettings } from '../model/RoborockPluginPlatformConfig.js';
import type { PlatformRunner } from '../platformRunner.js';
import type { Device, DeviceSpecs } from '../roborockCommunication/models/index.js';
import type { CleaningRunStateStore } from '../services/cleaningRunStateStore.js';
import type { RoborockService } from '../services/roborockService.js';
import { configureBehavior } from '../share/behaviorFactory.js';
import {
	buildAreaFingerprint,
	isCleaningRunPersistenceSupported,
	type RestoredRunSeed,
	validateSnapshotForRestore,
} from '../share/cleaningRunSnapshot.js';
import { summarizeDevice } from '../share/logSafety.js';
import { NotifyMessageTypes } from '../types/notifyMessageTypes.js';
import { RoborockVacuumCleaner } from '../types/roborockVacuumCleaner.js';
import type { WssSendSnackbarMessage } from '../types/WssSendSnackbarMessage.js';
import type { DeviceRegistry } from './deviceRegistry.js';
import type { PlatformConfigManager } from './platformConfigManager.js';

/**
 * Handles device configuration: local network setup, room mapping,
 * behavior configuration, and Matterbridge device registration.
 */
export class DeviceConfigurator {
	public rrHomeId: number | undefined;

	public constructor(
		private readonly platform: MatterbridgeDynamicPlatform & { cleaningRunStateStore?: CleaningRunStateStore },
		private readonly configManager: PlatformConfigManager,
		private readonly registry: DeviceRegistry,
		private readonly getPlatformRunner: () => PlatformRunner,
		private readonly snackbarMessage: WssSendSnackbarMessage,
		private readonly log: AnsiLogger,
	) {}

	public async onConfigureDevice(roborockService: RoborockService): Promise<void> {
		this.log.info('onConfigureDevice start');

		if (!this.registry.hasDevices()) {
			this.log.error('Initializing: No supported devices found');
			return;
		}

		roborockService.setDeviceNotify(async (payload) => {
			const platformRunner = this.getPlatformRunner();
			if (payload.type !== NotifyMessageTypes.HomeData) {
				platformRunner.reachability.markAlive(payload.data.duid);
				const robot = this.registry.getRobot(payload.data.duid);
				if (robot) robot.lastHeardAt = Date.now();
			}
			await platformRunner.updateRobotWithPayload(payload);
		});

		const vacuums = this.registry.getAllDevices();

		// Connect all at once, so one unreachable vacuum does not hold back the others
		const connections = await Promise.allSettled(vacuums.map((vacuum) => this.connectDevice(vacuum, roborockService)));

		const failures = connections.filter((result): result is PromiseRejectedResult => result.status === 'rejected');
		// Nothing connected: fail the start, as a single failed vacuum always did
		const [firstFailure] = failures;
		if (firstFailure && failures.length === vacuums.length) throw firstFailure.reason;

		// Set up and register one by one to keep the Matter order
		for (const [index, vacuum] of vacuums.entries()) {
			const connection = connections[index];
			if (connection?.status === 'rejected') {
				const reason = connection.reason instanceof Error ? connection.reason.message : String(connection.reason);
				this.log.error(`Device ${vacuum.name} (${vacuum.duid}) was not added, connecting failed: ${reason}`);
				this.snackbarMessage(`Vacuum: ${vacuum.name} could not be added, restart the plugin to try again`, 5, 'error');
				continue;
			}
			await this.configureDevice(vacuum, roborockService);
			this.rrHomeId = vacuum.rrHomeId;
		}

		// Handlers must be active before the first home data request, or its result is dropped.
		this.log.notice('Activating device notify handlers');
		this.getPlatformRunner().activateHandlerFunctions();

		try {
			await this.getPlatformRunner().requestHomeData();
		} catch (error) {
			this.log.error(`requestHomeData (initial) failed: ${error instanceof Error ? error.message : String(error)}`);
		}

		// Polling starts after home data so the live status arrives last and wins over cloud data.
		for (const robot of this.registry.robotsMap.values()) {
			roborockService.activateDeviceNotify(robot.device);
		}

		// Start periodic area refresh for all configured devices
		// (initial area resolution is now done in configureDevice, before registration)
		for (const duid of this.registry.robotsMap.keys()) {
			roborockService.startPeriodicAreaRefresh(duid);
		}

		this.log.info('onConfigureDevice finished');
	}

	private async connectDevice(vacuum: Device, roborockService: RoborockService): Promise<void> {
		const connectedToLocalNetwork = await roborockService.initializeMessageClientForLocal(vacuum);

		if (!connectedToLocalNetwork) {
			this.log.warn(`Device ${vacuum.name} (${vacuum.duid}) could not connect to local network, using MQTT only`);
			this.snackbarMessage(
				`Vacuum: ${vacuum.name} does not appear to be connected to local network, please double-check`,
				5,
				'error',
			);
		}

		// if vacuum does not response serial number in general response, try to get it via mqtt
		if (!vacuum.serialNumber) {
			vacuum.serialNumber = await roborockService.getSerialNumber(vacuum.duid);
		}
	}

	private async configureDevice(vacuum: Device, roborockService: RoborockService): Promise<void> {
		const homeData = vacuum.store.homeData;
		roborockService.setDeviceRooms(vacuum.duid, homeData.rooms);
		const homeInfo = new HomeEntity(homeData.id, homeData.name, RoomMap.empty(), MapInfo.empty(), -1);

		const resolved = await roborockService.resolveInitialAreas(vacuum.duid);
		const supportedAreas = resolved.supportedAreas;
		const supportedMaps = resolved.supportedMaps;

		const restored = await this.tryLoadRestoredRun(vacuum, roborockService);
		if (restored && restored.activeMapId !== -1) {
			homeInfo.activeMapId = restored.activeMapId;
		}

		const robot = new RoborockVacuumCleaner(
			vacuum,
			homeInfo,
			this.configManager,
			roborockService,
			this.log,
			supportedAreas,
			supportedMaps,
			restored,
		);

		if (restored) {
			roborockService.setSelectedAreas(vacuum.duid, restored.selectedAreas);
			roborockService.setProgress(vacuum.duid, restored.progress);
			roborockService.setLastActivelyCleaningState(vacuum.duid, true);
			roborockService.markRestoredRunPending(vacuum.duid);
			this.log.notice(
				`[${vacuum.duid}] Restored saved cleaning run (${restored.selectedAreas.length} selected area(s)), waiting for robot status to confirm`,
			);
		}

		roborockService.registerAreasListener(vacuum.duid, (areas, maps) => {
			const routines = roborockService.getSupportedRoutines(vacuum.duid) ?? [];
			const routineMap = new ServiceArea.Map({ mapId: ROUTINE_MAP_ID, name: 'Routine' });
			const allMaps = routines.length > 0 ? [...maps, routineMap] : maps;

			const pendingResolution = roborockService.consumePendingRoomResolution(vacuum.duid);
			if (pendingResolution) {
				this.getPlatformRunner().updateRobotWithPayload({
					type: NotifyMessageTypes.ServiceAreaUpdate,
					data: pendingResolution,
				});
			} else {
				const currentArea = robot.getAttribute(ServiceArea.id, 'currentArea', this.log);
				if (currentArea === null || currentArea === undefined) {
					robot.updateAttribute(ServiceArea.id, 'currentArea', null, this.log);
				}
			}
			robot.updateAttribute(ServiceArea.id, 'supportedMaps', allMaps, this.log);
			robot.updateAttribute(ServiceArea.id, 'supportedAreas', [...areas, ...routines], this.log);
		});

		const behaviorHandler = configureBehavior(
			vacuum.specs.model,
			vacuum.duid,
			roborockService,
			this.configManager.isCustomCleanModeMappingEnabled,
			this.configManager.cleanModeSettings,
			this.configManager.forceRunAtDefault,
			this.log,
			() => this.getPlatformRunner().burstPolling.startBurstPolling(vacuum.duid),
			vacuum.featureSet,
			vacuum.newFeatureSet,
			() => robot.resetProgressForNewRun(),
		);

		robot.configureHandler(behaviorHandler);

		this.log.info('vacuum:', summarizeDevice(vacuum));
		if (this.platform.validateDevice(robot.deviceName ?? '')) {
			await this.addDevice(robot);
		}
	}

	private async tryLoadRestoredRun(
		vacuum: Device,
		roborockService: RoborockService,
	): Promise<RestoredRunSeed | undefined> {
		const store = this.platform.cleaningRunStateStore;
		if (!store || !isCleaningRunPersistenceSupported(vacuum.pv)) return undefined;

		try {
			const snapshot = await store.load(vacuum.duid);
			if (!snapshot) return undefined;

			const supportedAreas = roborockService.getSupportedAreas(vacuum.duid);
			const result = validateSnapshotForRestore(snapshot, {
				duid: vacuum.duid,
				nowMs: Date.now(),
				supportedAreas,
				areaFingerprint: buildAreaFingerprint(supportedAreas, roborockService.getSupportedAreasIndexMap(vacuum.duid)),
			});
			if (result.ok) return result.seed;

			this.log.info(`[${vacuum.duid}] Saved cleaning run not restored: ${result.reason}`);
			await store.clear(vacuum.duid);
		} catch (error) {
			this.log.warn(
				`[${vacuum.duid}] Failed to restore saved cleaning run: ${error instanceof Error ? error.message : String(error)}`,
			);
		}
		return undefined;
	}

	private async addDevice(rvc: RoborockVacuumCleaner): Promise<MatterbridgeEndpoint | undefined> {
		if (!rvc.serialNumber || !rvc.deviceName) {
			this.log.warn('Cannot add device: missing rvc or deviceName');
			return undefined;
		}
		this.platform.setSelectDevice(rvc.serialNumber, rvc.deviceName, undefined, 'hub');

		const vacuumData = rvc.device.specs;
		const hardwareVersionString =
			vacuumData.firmwareVersion ?? rvc.device.fv ?? this.platform.matterbridge.matterbridgeVersion;

		if (this.platform.validateDevice(rvc.deviceName)) {
			this.applyVersionInfo(rvc, hardwareVersionString);

			if (this.configManager.overrideMatterConfiguration) {
				const customMatterConfiguration = this.configManager.matterOverrideSettings;
				this.platform.log.debug(`customMatterConfiguration: ${debugStringify(customMatterConfiguration)}`);
				const configChanged = this.overrideMatterConfiguration(rvc, vacuumData, customMatterConfiguration);
				if (configChanged) {
					await this.platform.onConfigChanged(this.configManager.rawConfig);
				}
			}

			const options = rvc.getClusterServerOptions(BridgedDeviceBasicInformation.id);
			if (options) {
				options.softwareVersion = rvc.softwareVersion ?? 1;
				options.softwareVersionString = rvc.softwareVersionString ?? '1.0.0';
				options.hardwareVersion = rvc.hardwareVersion ?? 1;
				options.hardwareVersionString = rvc.hardwareVersionString ?? '1.0.0';
			}

			rvc.createDefaultIdentifyClusterServer(5, Identify.IdentifyType.AudibleBeep);

			await this.platform.registerDevice(rvc);
			this.registry.registerRobot(rvc);
			return rvc;
		} else {
			return undefined;
		}
	}

	private applyVersionInfo(rvc: RoborockVacuumCleaner, hardwareVersionString: string): void {
		rvc.softwareVersion = parseInt(this.platform.version.replace(/\D/g, ''));
		rvc.softwareVersionString = this.platform.version === '' ? 'Unknown' : this.platform.version;
		rvc.hardwareVersion = parseInt(hardwareVersionString.replace(/\D/g, ''));
		rvc.hardwareVersionString = hardwareVersionString;

		rvc.softwareVersion = isValidNumber(rvc.softwareVersion, 0, UINT32_MAX) ? rvc.softwareVersion : undefined;
		rvc.softwareVersionString = isValidString(rvc.softwareVersionString)
			? rvc.softwareVersionString.slice(0, 64)
			: undefined;
		rvc.hardwareVersion = isValidNumber(rvc.hardwareVersion, 0, UINT16_MAX) ? rvc.hardwareVersion : undefined;
		rvc.hardwareVersionString = isValidString(rvc.hardwareVersionString)
			? rvc.hardwareVersionString.slice(0, 64)
			: undefined;
	}

	private overrideMatterConfiguration(
		rvc: RoborockVacuumCleaner,
		vacuumData: DeviceSpecs,
		customMatterConfiguration: MatterOverrideSettings,
	): boolean {
		rvc.vendorName =
			customMatterConfiguration.matterVendorName?.length > 0
				? customMatterConfiguration.matterVendorName
				: 'Matterbridge';

		const perDeviceProductName = this.configManager.getProductNameForDevice(rvc.serialNumber ?? '');
		rvc.productName =
			perDeviceProductName && perDeviceProductName.length > 0
				? perDeviceProductName
				: customMatterConfiguration.matterProductName?.length > 0
					? customMatterConfiguration.matterProductName
					: vacuumData.model;

		const matterVendorId = customMatterConfiguration.matterVendorId;
		rvc.vendorId = VendorId.isValid(matterVendorId) ? VendorId(matterVendorId) : 65521;
		rvc.productId = customMatterConfiguration.matterProductId > 0 ? customMatterConfiguration.matterProductId : 32768;
		rvc.productUrl = 'https://github.com/RinDevJunior/matterbridge-roborock-vacuum-plugin';

		return this.configManager.ensureDeviceProductNameEntry(rvc.serialNumber ?? '', vacuumData.model);
	}
}
