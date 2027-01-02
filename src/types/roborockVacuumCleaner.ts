import { CommandHandlerPayload, CommandHandlers } from 'matterbridge';
import { MatterbridgeRvcCleanModeServer, RoboticVacuumCleaner } from 'matterbridge/devices';
import { AnsiLogger, debugStringify } from 'matterbridge/logger';
import { Behavior, CommonAreaNamespaceTag } from 'matterbridge/matter';
import { BasicInformationServer, BridgedDeviceBasicInformationServer } from 'matterbridge/matter/behaviors';
import { RvcCleanMode, RvcOperationalState, ServiceArea } from 'matterbridge/matter/clusters';
import type { ClusterId, ClusterType } from 'matterbridge/matter/types';

import { CommandNames } from '../behaviors/BehaviorDeviceGeneric.js';
import { baseRunModeConfigs, getRunModeOptions } from '../behaviors/roborock.vacuum/core/runModeConfig.js';
import { RoborockServiceAreaServer } from '../behaviors/roborockServiceAreaServer.js';
import { ROUTINE_MAP_ID } from '../constants/ids.js';
import {
	buildProgressUpdate,
	getNextPendingArea,
	isActivelyCleaningOperationalState,
	markAreaSkipped,
} from '../core/application/areaProgress.js';
import { CleanModeSetting } from '../core/domain/entities/CleanModeSetting.js';
import { HomeEntity } from '../core/domain/entities/Home.js';
import { getOperationalStates, getSupportedCleanModes, getSupportedRoutines } from '../initialData/index.js';
import { DockStationStatus } from '../model/DockStationStatus.js';
import { PlatformConfigManager } from '../platform/platformConfigManager.js';
import { Device } from '../roborockCommunication/models/index.js';
import { isQ10Device, isV1Device } from '../roborockCommunication/protocol/dispatcher/dispatcherFactory.js';
import { RoborockService } from '../services/roborockService.js';
import { BehaviorFactoryResult } from '../share/behaviorFactory.js';
import type { RestoredRunSeed } from '../share/cleaningRunSnapshot.js';
import { describeCommandSender } from '../share/matterCommandSender.js';

interface IdentifyCommandRequest {
	identifyTime?: number;
}

interface ChangeToModeCommandRequest {
	newMode: number;
}

type ClusterAttributesOf<T extends ClusterType> = T['Typing'] extends { Attributes: infer Attributes }
	? Attributes
	: Record<string, never>;

type AttributeValue = boolean | number | bigint | string | object | null;

/**
 * Matterbridge compares written structs with deepEqual, which counts own keys. Stored structs hold every
 * optional key (as undefined), so payloads that omit them always look changed and log "Update endpoint".
 * Pads the optional keys explicitly with undefined; returns a copy, never mutates the input.
 */
export function padOptionalStructKeys(cluster: unknown, attribute: unknown, value: AttributeValue): AttributeValue {
	if (
		cluster === RvcOperationalState.id &&
		attribute === 'operationalError' &&
		value !== null &&
		typeof value === 'object'
	) {
		return { errorStateLabel: undefined, ...value };
	}
	if (cluster === ServiceArea.id && attribute === 'progress' && Array.isArray(value)) {
		return value.map((row: ServiceArea.Progress) => ({
			totalOperationalTime: undefined,
			estimatedTime: undefined,
			...row,
		}));
	}
	return value;
}

function createFallbackArea(
	areaId: number,
	locationName: string,
	floorNumber: number,
	areaType: number,
): ServiceArea.Area {
	return new ServiceArea.Area({
		areaId,
		mapId: null,
		areaInfo: new ServiceArea.AreaInfo({
			locationInfo: { locationName, floorNumber, areaType },
			landmarkInfo: null,
		}),
	});
}

function createFallbackCleanMode(label: string, mode: number, tag: RvcCleanMode.ModeTag): RvcCleanMode.ModeOption {
	return new RvcCleanMode.ModeOption({
		label,
		mode,
		modeTags: [new RvcCleanMode.ModeTagStruct({ value: tag })],
	});
}

export class RoborockVacuumCleaner extends RoboticVacuumCleaner {
	dockStationStatus: DockStationStatus | undefined;
	cleanModeSetting: CleanModeSetting | undefined;
	lastUpdateAt: number | null = null;
	/** Time of the last message from the vacuum itself. `lastUpdateAt` also counts cloud snapshots. */
	public lastHeardAt: number | null = null;
	/** Last reported code, kept even when error reporting to the Home app is off. */
	public lastVacuumErrorCode: number | undefined;
	operationSessionStartMs: number | null = null;
	public runStartSeededAtMs: number | null = null;
	operationPausedSinceMs: number | null = null;
	operationPausedAccumMs = 0;
	private readonly supportsFilterMonitoring: boolean;

	/**
	 * Create a new Roborock Vacuum Cleaner device.
	 * Initializes the device with supported cleaning modes, run modes, areas, and routines.
	 */
	constructor(
		public readonly device: Device,
		public readonly homeInFo: HomeEntity,
		configManager: PlatformConfigManager,
		public readonly roborockService: RoborockService,
		log: AnsiLogger,
		resolvedAreas: ServiceArea.Area[] = [],
		resolvedMaps: ServiceArea.Map[] = [],
		restoredRun?: RestoredRunSeed,
	) {
		const deviceConfig = RoborockVacuumCleaner.initializeDeviceConfiguration(
			device,
			configManager,
			roborockService,
			log,
			resolvedAreas,
			resolvedMaps,
		);

		super(deviceConfig.deviceName, device.sn ?? device.duid, {
			mode: deviceConfig.bridgeMode,
			currentRunMode: deviceConfig.runModeConfigs[0].mode,
			supportedRunModes: deviceConfig.runModeConfigs,
			currentCleanMode: deviceConfig.cleanModes[0].mode,
			supportedCleanModes: deviceConfig.cleanModes,
			currentPhase: null,
			phaseList: null,
			operationalState: RvcOperationalState.OperationalState.Docked,
			operationalStateList: deviceConfig.operationalState,
			supportedAreas: deviceConfig.supportedAreaAndRoutines,
			selectedAreas: restoredRun?.selectedAreas,
			currentArea: restoredRun?.currentArea ?? null,
			supportedMaps: deviceConfig.supportedMaps,
			progress: restoredRun?.progress ?? [],
		});

		this.supportsFilterMonitoring = deviceConfig.supportsFilterMonitoring;

		if (deviceConfig.supportsFilterMonitoring) {
			this.createDefaultHepaFilterMonitoringClusterServer();
		}

		log.debug(
			`Creating RoborockVacuumCleaner for device: ${deviceConfig.deviceName}, 
      model: ${device.specs.model}, 
      forceRunAtDefault: ${configManager.forceRunAtDefault}
      bridgeMode: ${deviceConfig.bridgeMode},
      Supported Clean Modes: ${debugStringify(deviceConfig.cleanModes)},
      Supported Areas: ${debugStringify(deviceConfig.supportedAreas)},
      Supported Maps: ${debugStringify(deviceConfig.supportedMaps)}
      Supported Areas and Routines: ${debugStringify(deviceConfig.supportedAreaAndRoutines)},
      Supported Operational States: ${debugStringify(deviceConfig.operationalState)}`,
		);
	}

	/** Pads missing optional struct keys so identical repeated writes are not logged as changes. */
	override updateAttribute<T extends Behavior.Type, A extends keyof Behavior.StateOf<T>>(
		cluster: T,
		attribute: A,
		value: Behavior.StateOf<T>[A],
		log?: AnsiLogger,
	): Promise<boolean>;

	override updateAttribute<T extends ClusterType, A extends keyof ClusterAttributesOf<T>>(
		cluster: T,
		attribute: A,
		value: ClusterAttributesOf<T>[A],
		log?: AnsiLogger,
	): Promise<boolean>;

	override updateAttribute(
		cluster: ClusterId | string,
		attribute: string,
		value: AttributeValue,
		log?: AnsiLogger,
	): Promise<boolean>;
	override updateAttribute(cluster: never, attribute: never, value: never, log?: AnsiLogger): Promise<boolean> {
		return super.updateAttribute(cluster, attribute, padOptionalStructKeys(cluster, attribute, value) as never, log);
	}

	/**
	 * Writes Matter `reachable` on the correct cluster for the bridge mode. Never throws; the
	 * ReachabilityMonitor fires this without awaiting, so failures are logged here.
	 * @returns true when the value was written, false when skipped (endpoint not ready) or failed.
	 */
	public async setReachable(reachable: boolean): Promise<boolean> {
		try {
			if (!this.lifecycle.isReady || (this.mode === 'server' && !this.serverNode)) {
				this.log.debug(`[${this.device.duid}] Endpoint not ready, skipping reachable=${reachable}`);
				return false;
			}
			if (this.mode === 'server') {
				await this.serverNode?.setStateOf(BasicInformationServer, { reachable });
				return true;
			}
			await this.setStateOf(BridgedDeviceBasicInformationServer, { reachable });
			return true;
		} catch (error) {
			this.log.warn(
				`[${this.device.duid}] Failed to set reachable=${reachable}: ${error instanceof Error ? error.message : String(error)}`,
			);
			return false;
		}
	}

	/**
	 * Override to enable ServiceArea.Feature.ProgressReporting for per-room cleaning status.
	 * Adds progress attribute to track area cleaning completion (Pending/Operating/Completed/Skipped).
	 * ProgressReporting is always enabled for this plugin; the native `progress` option seeds initial progress.
	 */
	override createDefaultServiceAreaClusterServer(
		supportedAreas?: ServiceArea.Area[],
		selectedAreas?: number[],
		currentArea?: number | null,
		supportedMaps?: ServiceArea.Map[],
		progress?: ServiceArea.Progress[],
	): this {
		this.behaviors.require(
			RoborockServiceAreaServer.with(ServiceArea.Feature.Maps, ServiceArea.Feature.ProgressReporting),
			{
				supportedAreas: supportedAreas ?? [
					createFallbackArea(1, 'Living', 0, CommonAreaNamespaceTag.LivingRoom.tag),
					createFallbackArea(2, 'Kitchen', 0, CommonAreaNamespaceTag.Kitchen.tag),
					createFallbackArea(3, 'Bedroom', 1, CommonAreaNamespaceTag.Bedroom.tag),
					createFallbackArea(4, 'Bathroom', 1, CommonAreaNamespaceTag.Bathroom.tag),
				],
				selectedAreas: selectedAreas ?? [],
				currentArea: currentArea !== undefined ? currentArea : 1,
				supportedMaps: supportedMaps ?? [],
				estimatedEndTime: null,
				progress: progress ?? [],
			},
		);
		return this;
	}

	/**
	 * Override to enable RvcCleanMode.Feature.DirectModeChange for mode changes during active cleaning.
	 * Allows controllers to change clean mode (e.g., suction power/water flow) without requiring idle state.
	 */
	override createDefaultRvcCleanModeClusterServer(
		currentMode?: number,
		supportedModes?: RvcCleanMode.ModeOption[],
	): this {
		this.behaviors.require(MatterbridgeRvcCleanModeServer.with(RvcCleanMode.Feature.DirectModeChange), {
			supportedModes: supportedModes ?? [
				createFallbackCleanMode('Vacuum', 1, RvcCleanMode.ModeTag.Vacuum),
				createFallbackCleanMode('Mop', 2, RvcCleanMode.ModeTag.Mop),
				createFallbackCleanMode('Clean', 3, RvcCleanMode.ModeTag.DeepClean),
			],
			currentMode: currentMode ?? 1,
		});
		return this;
	}

	/**
	 * Configure command handlers for the vacuum device.
	 * Sets up handlers for identify, area selection, mode changes, and cleaning operations.
	 */
	public configureHandler(behaviorHandler: BehaviorFactoryResult): void {
		this.addCommandHandlerWithErrorHandling(
			CommandNames.IDENTIFY,
			async ({ request, cluster, attributes, endpoint }) => {
				this.log.info(
					`Identify command received for endpoint ${endpoint}, cluster ${cluster}, attributes ${debugStringify(attributes)}, request: ${JSON.stringify(request)}`,
				);
				behaviorHandler
					.executeCommand(CommandNames.IDENTIFY, (request as IdentifyCommandRequest).identifyTime ?? 5)
					.catch((error: unknown) => {
						this.log.error(`Identify command failed: ${error instanceof Error ? error.message : String(error)}`);
					});
			},
		);

		this.addCommandHandlerWithErrorHandling(CommandNames.SELECT_AREAS, async ({ request }) => {
			const { newAreas } = request as ServiceArea.SelectAreasRequest;
			const requestedAreas = newAreas ?? [];
			this.log.info(`Selecting areas: ${requestedAreas.join(', ')}`);
			behaviorHandler.executeCommand(CommandNames.SELECT_AREAS, requestedAreas).catch((error: unknown) => {
				this.log.error(`Select areas command failed: ${error instanceof Error ? error.message : String(error)}`);
			});
		});

		this.addCommandHandlerWithErrorHandling(CommandNames.SKIP_AREA, async ({ request }) => {
			const { skippedArea } = request as ServiceArea.SkipAreaRequest;
			this.log.info(`Skipping area: ${skippedArea}`);
			await behaviorHandler.executeCommand(CommandNames.SKIP_AREA, skippedArea);
		});

		this.addCommandHandlerWithErrorHandling(CommandNames.CHANGE_TO_MODE, async ({ request }) => {
			const { newMode } = request as ChangeToModeCommandRequest;
			this.log.info(`Changing to mode: ${newMode}`);
			// Do NOT await: awaiting would make resetProgressForNewRun's updateAttribute wait on this command's own transaction and deadlock.
			behaviorHandler.executeCommand(CommandNames.CHANGE_TO_MODE, newMode).catch((error: unknown) => {
				this.log.error(`Change to mode command failed: ${error instanceof Error ? error.message : String(error)}`);
			});
		});

		this.addCommandHandlerWithErrorHandling(CommandNames.PAUSE, async () => {
			this.log.info('Pause command received');
			behaviorHandler.executeCommand(CommandNames.PAUSE).catch((error: unknown) => {
				this.log.error(`Pause command failed: ${error instanceof Error ? error.message : String(error)}`);
			});
		});

		this.addCommandHandlerWithErrorHandling(CommandNames.RESUME, async () => {
			this.log.info('Resume command received');
			behaviorHandler.executeCommand(CommandNames.RESUME).catch((error: unknown) => {
				this.log.error(`Resume command failed: ${error instanceof Error ? error.message : String(error)}`);
			});
		});

		this.addCommandHandlerWithErrorHandling(CommandNames.GO_HOME, async () => {
			this.log.info('GoHome command received');
			behaviorHandler.executeCommand(CommandNames.GO_HOME).catch((error: unknown) => {
				this.log.error(`GoHome command failed: ${error instanceof Error ? error.message : String(error)}`);
			});
		});

		this.addCommandHandlerWithErrorHandling(CommandNames.STOP, async () => {
			this.log.info('Stop command received');
			behaviorHandler.executeCommand(CommandNames.STOP).catch((error: unknown) => {
				this.log.error(`Stop command failed: ${error instanceof Error ? error.message : String(error)}`);
			});
		});

		if (this.supportsFilterMonitoring) {
			this.addCommandHandlerWithErrorHandling('HepaFilterMonitoring.resetCondition', async () => {
				this.log.info('Reset filter condition command received');
				await behaviorHandler.executeCommand(CommandNames.RESET_FILTER);
			});
		}
	}

	/**
	 * Initialize device configuration including modes, areas, and maps.
	 */
	private static initializeDeviceConfiguration(
		device: Device,
		configManager: PlatformConfigManager,
		roborockService: RoborockService,
		log: AnsiLogger,
		resolvedAreas: ServiceArea.Area[] = [],
		resolvedMaps: ServiceArea.Map[] = [],
	) {
		const cleanModes = getSupportedCleanModes(
			device.specs.model,
			configManager,
			device.featureSet,
			device.newFeatureSet,
		);
		const operationalState = getOperationalStates();
		const runModeConfigs = getRunModeOptions(baseRunModeConfigs);

		const bridgeMode: 'server' | 'matter' = configManager.isServerModeEnabled ? 'server' : 'matter';

		const supportedMaps: ServiceArea.Map[] = [...resolvedMaps];

		let routineAsRooms: ServiceArea.Area[] = [];
		if (configManager.showRoutinesAsRoom) {
			routineAsRooms = getSupportedRoutines(device.scenes ?? [], log);
			roborockService.setSupportedRoutines(device.duid, routineAsRooms);
		}

		if (routineAsRooms.length > 0) {
			const mapForRoutine = new ServiceArea.Map({ mapId: ROUTINE_MAP_ID, name: 'Routine' });
			supportedMaps.push(mapForRoutine);
			routineAsRooms.forEach((rt) => {
				rt.mapId = ROUTINE_MAP_ID;
			});
		}

		const supportedAreaAndRoutines = [...resolvedAreas, ...routineAsRooms];
		const deviceName = device.name;

		return {
			deviceName,
			bridgeMode,
			cleanModes,
			runModeConfigs,
			supportedAreas: resolvedAreas,
			supportedMaps,
			supportedAreaAndRoutines,
			operationalState,
			supportsFilterMonitoring:
				(isV1Device(device.pv, device.specs.model) || isQ10Device(device.pv, device.specs.model)) &&
				configManager.isFilterMonitoringEnabled,
		};
	}

	/**
	 * Native skipArea already marked the area Skipped; this advances currentArea to the next pending
	 * room (marked Operating) and syncs the AreaManagementService progress mirror.
	 */
	public async finalizeSkipArea(skippedArea: number): Promise<{
		updatedProgress: ServiceArea.Progress[];
		nextAreaId: number | null;
	}> {
		const selectedAreas = this.getAttribute(ServiceArea.id, 'selectedAreas', this.log) ?? [];
		const existingProgress = this.roborockService.getProgress(this.device.duid);
		const nextAreaId = getNextPendingArea(selectedAreas, existingProgress, skippedArea);
		const updatedProgress = markAreaSkipped(existingProgress, selectedAreas, skippedArea, nextAreaId);
		this.roborockService.setProgress(this.device.duid, updatedProgress);
		return { updatedProgress, nextAreaId };
	}

	public buildPendingProgressSeed(): ServiceArea.Progress[] {
		const selectedAreas: number[] = this.getAttribute(ServiceArea.id, 'selectedAreas', this.log) ?? [];
		const areaIds = selectedAreas.length > 0 ? selectedAreas : this.resolveAllRoomsForActiveMap();
		return buildProgressUpdate([], areaIds, null);
	}

	/**
	 * Seeds Pending progress rows when a new clean starts. No-op while already actively cleaning
	 * (e.g. a resume from Paused) so live progress is not wiped.
	 */
	public async resetProgressForNewRun(): Promise<void> {
		const operationalState = this.getAttribute(RvcOperationalState.id, 'operationalState', this.log) as
			RvcOperationalState.OperationalState | undefined;
		if (isActivelyCleaningOperationalState(operationalState)) {
			this.log.debug(
				`[${this.device.duid}] Skipping progress reset: already actively cleaning (operationalState=${operationalState})`,
			);
			return;
		}
		const seed = this.buildPendingProgressSeed();
		this.roborockService.setProgress(this.device.duid, seed);
		this.runStartSeededAtMs = Date.now();
		await this.updateAttribute(ServiceArea.id, 'progress', seed, this.log);
	}

	public async trySwitchMap(selectedAreaIds: number[]): Promise<void> {
		const duid = this.device.duid;
		const supportedAreas = this.roborockService.getSupportedAreas(duid);
		const targetMapId = supportedAreas.find((a) => a.areaId === selectedAreaIds[0])?.mapId;

		if (targetMapId === undefined || targetMapId === null) return;
		if (targetMapId === this.homeInFo.activeMapId) return;

		this.log.info(`[${duid}] Switching map from ${this.homeInFo.activeMapId} to ${targetMapId}`);
		try {
			await this.roborockService.switchMap(duid, targetMapId);
		} catch (err) {
			this.log.error(`[${duid}] Failed to switch map: ${String(err)}`);
		}
	}

	public resolveAllRoomsForActiveMap(): number[] {
		const duid = this.device.duid;
		const supportedAreas = this.roborockService.getSupportedAreas(duid);
		if (supportedAreas.length === 0) return [];

		const currentSelectedAreas: number[] = this.getAttribute(ServiceArea.id, 'selectedAreas', this.log) ?? [];
		let activeMapId = supportedAreas.find((a) => currentSelectedAreas.includes(a.areaId))?.mapId;

		if (activeMapId === undefined && this.homeInFo.activeMapId !== -1) {
			activeMapId = this.homeInFo.activeMapId;
		}
		if (activeMapId === undefined || !supportedAreas.some((a) => a.mapId === activeMapId)) {
			activeMapId = supportedAreas[0].mapId;
		}

		return supportedAreas.filter((a) => a.mapId === activeMapId).map((a) => a.areaId);
	}

	/**
	 * Helper method to add command handler with error handling.
	 * Wraps handler logic in try-catch to avoid code duplication.
	 */
	private addCommandHandlerWithErrorHandling(
		commandName: CommandHandlers,
		handler: (context: CommandHandlerPayload) => Promise<void>,
	): void {
		this.addCommandHandler(commandName, async (context: CommandHandlerPayload) => {
			try {
				this.log.info(`${commandName} command from ${describeCommandSender(context.context)}`);
				await handler(context);
			} catch (error) {
				this.log.error(`Error executing ${commandName} command: ${error}`);
				throw error;
			}
		});
	}
}
