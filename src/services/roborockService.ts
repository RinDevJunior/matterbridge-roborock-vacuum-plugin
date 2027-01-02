import { AnsiLogger } from 'matterbridge/logger';
import { ServiceArea } from 'matterbridge/matter/clusters';
import { LocalStorage } from 'node-persist';

import { SCENE_AREA_ID_MIN } from '../constants/index.js';
import { MapInfo, RoomIndexMap } from '../core/application/models/index.js';
import { CleanModeSetting } from '../core/domain/entities/CleanModeSetting.js';
import { DeviceError } from '../errors/index.js';
import { AuthenticationResponse } from '../model/AuthenticationResponse.js';
import { CleanCommand } from '../model/CleanCommand.js';
import { ConsumableStatus } from '../model/ConsumableStatus.js';
import { PlatformConfigManager } from '../platform/platformConfigManager.js';
import { RoborockAuthenticateApi } from '../roborockCommunication/api/authClient.js';
import { RoborockIoTApi } from '../roborockCommunication/api/iotClient.js';
import { RawRoomMappingData, RoomDto } from '../roborockCommunication/models/home/index.js';
import { Device, Home, Scene, UserData } from '../roborockCommunication/models/index.js';
import type { ConnectionRoute } from '../roborockCommunication/routing/clientRouter.js';
import type { DeviceConnection } from '../roborockCommunication/routing/deviceConnection.js';
import {
	AreaManagementService,
	ConnectionService,
	DeviceManagementService,
	MessageRoutingService,
	PollingService,
	ServiceContainer,
	ServiceContainerConfig,
} from '../services/index.js';
import { DeviceNotifyCallback, Factory, NotifyMessageTypes, type ServiceAreaUpdateMessage } from '../types/index.js';
import { WssSendSnackbarMessage } from '../types/WssSendSnackbarMessage.js';
import { AuthenticationCoordinator } from './authentication/AuthenticationCoordinator.js';

export interface RoborockServiceConfig {
	authenticateApiFactory?: (logger: AnsiLogger, baseUrl: string) => RoborockAuthenticateApi;
	iotApiFactory?: Factory<UserData, RoborockIoTApi>;
	refreshInterval: number;
	baseUrl: string;
	persist: LocalStorage;
	configManager: PlatformConfigManager;
	container?: ServiceContainer;
	toastMessage: WssSendSnackbarMessage;
}

/** Facade coordinating Auth, Device, Area, and Message services via ServiceContainer. */
export class RoborockService {
	private readonly container: ServiceContainer;
	private readonly authCoordinator: AuthenticationCoordinator;
	private readonly deviceService: DeviceManagementService;
	private readonly areaService: AreaManagementService;
	private readonly messageRoutingService: MessageRoutingService;
	private readonly pollingService: PollingService;
	private readonly connectionService: ConnectionService;
	private readonly toastMessage: WssSendSnackbarMessage;

	public deviceNotify: DeviceNotifyCallback | undefined;

	constructor(
		params: RoborockServiceConfig,
		private logger: AnsiLogger,
		private configManager: PlatformConfigManager,
	) {
		if (params.container) {
			// Use injected container (for testing)
			this.container = params.container;
		} else {
			// Create service container with configuration (production)
			const config: ServiceContainerConfig = {
				baseUrl: params.baseUrl,
				refreshInterval: params.refreshInterval,
				authenticateApiFactory: params.authenticateApiFactory,
				iotApiFactory: params.iotApiFactory,
				persist: params.persist,
				configManager: params.configManager,
				toastMessage: params.toastMessage,
			};
			this.container = new ServiceContainer(logger, config);
		}

		// Get service instances
		this.authCoordinator = this.container.getAuthenticationCoordinator();
		this.deviceService = this.container.getDeviceManagementService();
		this.areaService = this.container.getAreaManagementService();
		this.messageRoutingService = this.container.getMessageRoutingService();
		this.pollingService = this.container.getPollingService();
		this.connectionService = this.container.getConnectionService();
		this.toastMessage = params.toastMessage;
	}

	public async authenticate(): Promise<AuthenticationResponse> {
		const username = this.configManager.username;
		const password = this.configManager.password;
		const verificationCode = this.configManager.verificationCode;
		const method = this.configManager.authenticationMethod;

		this.logger.debug(
			`Authenticating method: ${method},
      Username: ${username},
      Password: ${password ? '******' : '<not provided>'},
      Verification Code: ${verificationCode ? '******' : '<not provided>'}`,
		);
		let userData: UserData | undefined;
		try {
			userData = await this.authCoordinator.authenticate(method, {
				username,
				password,
				verificationCode,
			});
		} catch (error) {
			this.logger.error(`Authentication failed: ${(error as Error).message}`);
			this.toastMessage(`Authentication failed: ${(error as Error).message}`, 5, 'error');
			return { userData: undefined, shouldContinue: false, isSuccess: false };
		}

		if (!userData) {
			this.logger.info('Authentication incomplete. Further action required (e.g., 2FA).');
			this.toastMessage('Authentication incomplete. Further action required (e.g., 2FA).', 5, 'warning');
			return { userData: undefined, shouldContinue: false, isSuccess: false };
		}

		this.logger.info(`Authentication successful for user: ${userData.nickname} (${userData.username})`);
		this.toastMessage(`Authentication successful for user: ${userData.username}`, 5, 'success');
		this.container.setUserData(userData);
		return { userData, shouldContinue: true, isSuccess: true };
	}

	/** List all devices for the user's account. */
	public async listDevices(): Promise<Device[]> {
		return this.deviceService.listDevices();
	}

	public async getSerialNumber(duid: string): Promise<string> {
		return this.messageRoutingService.getSerialNumber(duid);
	}

	/** Get home data for periodic updates. */
	public async getHomeDataForUpdating(homeid: number): Promise<Home | undefined> {
		return this.deviceService.getHomeDataForUpdating(homeid);
	}

	/** Initialize MQTT client for cloud communication. */
	public async initializeMessageClient(device: Device, userdata: UserData): Promise<void> {
		await this.connectionService.initializeMessageClient(device, userdata);
		this.container.synchronizeMessageClients();
	}

	/** Initialize local network connection for a device. */
	public async initializeMessageClientForLocal(device: Device): Promise<boolean> {
		const result = await this.connectionService.initializeMessageClientForLocal(device);
		this.container.synchronizeMessageClients();
		return result;
	}

	/** Set callback for device status notifications. */
	public setDeviceNotify(callback: DeviceNotifyCallback): void {
		this.deviceNotify = callback;
		this.connectionService.setDeviceNotify(callback);
	}

	/** Start polling device status, and read it once right away. */
	public activateDeviceNotify(device: Device): void {
		this.pollingService.activateDeviceNotifyOverLocal(device);
		this.pollingService.requestStatusOnUpdate(device.duid).catch((error: unknown) => {
			this.logger.error('Failed to get device status:', error);
		});
		if (this.configManager.isFilterMonitoringEnabled) {
			const onResult = (duid: string, status: ConsumableStatus): void => {
				void this.deviceNotify?.({
					type: NotifyMessageTypes.ConsumableUpdate,
					data: {
						duid,
						filterWorkTimeSec: status.filterWorkTimeSec,
						filterConditionPercent: status.filterConditionPercent,
					},
				});
			};
			this.pollingService.activateConsumablePollingOverLocal(device, onResult);
			void this.pollingService.requestConsumableStatusOnce(device.duid, onResult);
		}
	}

	/** Trigger a one-shot local/MQTT status request for a device. */
	public async requestDeviceStatusOnce(duid: string): Promise<void> {
		await this.pollingService.requestStatusOnce(duid);
	}

	/** Stop service and clean up resources. */
	public async stopService(): Promise<void> {
		await this.container.destroy();
	}

	/** Set selected cleaning areas for a device. */
	public setSelectedAreas(duid: string, selectedAreas: number[]): void {
		this.areaService.setSelectedAreas(duid, selectedAreas);
	}

	/** Get selected cleaning areas for a device. */
	public getSelectedAreas(duid: string): number[] {
		return this.areaService.getSelectedAreas(duid);
	}

	/** Set progress for cleaning areas for a device. */
	public setProgress(duid: string, progress: ServiceArea.Progress[]): void {
		this.areaService.setProgress(duid, progress);
	}

	/** Get progress for cleaning areas for a device. */
	public getProgress(duid: string): ServiceArea.Progress[] {
		return this.areaService.getProgress(duid);
	}

	/** Set the stored "was actively cleaning" state for a device. */
	public setLastActivelyCleaningState(duid: string, isActivelyCleaning: boolean): void {
		this.areaService.setLastActivelyCleaningState(duid, isActivelyCleaning);
	}

	public markRestoredRunPending(duid: string): void {
		this.areaService.markRestoredRunPending(duid);
	}

	public consumeRestoredRunPending(duid: string): boolean {
		return this.areaService.consumeRestoredRunPending(duid);
	}

	/** Get the stored "was actively cleaning" state for a device. */
	public getLastActivelyCleaningState(duid: string): boolean {
		return this.areaService.getLastActivelyCleaningState(duid);
	}

	/** Register a callback invoked whenever supported areas are updated for a device. */
	public registerAreasListener(
		duid: string,
		callback: (areas: ServiceArea.Area[], maps: ServiceArea.Map[]) => void,
	): void {
		this.areaService.registerAreasListener(duid, callback);
	}

	/** Set supported maps for a device. */
	public setSupportedMaps(duid: string, maps: ServiceArea.Map[]): void {
		this.areaService.setSupportedMaps(duid, maps);
	}

	/** Get supported maps for a device. */
	public getSupportedMaps(duid: string): ServiceArea.Map[] {
		return this.areaService.getSupportedMaps(duid);
	}

	/** Start periodic area refresh (getMapInfo) on a timer. */
	public startPeriodicAreaRefresh(duid: string, intervalMs?: number): void {
		this.areaService.startPeriodicRefresh(duid, intervalMs);
	}

	/** Set supported cleaning areas (rooms) for a device. */
	public setSupportedAreas(duid: string, supportedAreas: ServiceArea.Area[]): void {
		this.areaService.setSupportedAreas(duid, supportedAreas);
	}

	/** Set area-to-room index mapping for a device. */
	public setSupportedAreaIndexMap(duid: string, indexMap: RoomIndexMap): void {
		this.areaService.setSupportedAreaIndexMap(duid, indexMap);
	}

	/** Set supported cleaning routines/scenes for a device. */
	public setSupportedRoutines(duid: string, routineAsRooms: ServiceArea.Area[]): void {
		this.areaService.setSupportedRoutines(duid, routineAsRooms);
	}

	public getSupportedRoutines(duid: string): ServiceArea.Area[] | undefined {
		return this.areaService.getSupportedRoutines(duid);
	}

	/** Get supported cleaning areas for a device. */
	public getSupportedAreas(duid: string): ServiceArea.Area[] {
		return this.areaService.getSupportedAreas(duid);
	}

	/** Which way a normal request to this vacuum goes right now. */
	public getConnectionRoute(duid: string): ConnectionRoute {
		return this.connectionService.getMessageClient()?.getConnectionRoute(duid) ?? 'none';
	}

	/** The plugin's own connection to a vacuum. The caller must not disconnect it. */
	public getDeviceConnection(duid: string): DeviceConnection {
		const clientRouter = this.connectionService.getMessageClient();
		if (!clientRouter) throw new DeviceError('No message client', duid);
		return { clientRouter, dispatcher: this.messageRoutingService.getMessageDispatcher(duid) };
	}

	/** Get area index map for a device. */
	public getSupportedAreasIndexMap(duid: string): RoomIndexMap | undefined {
		return this.areaService.getSupportedAreasIndexMap(duid);
	}

	/** Get map information for a device. */
	public async getMapInfo(duid: string): Promise<MapInfo | undefined> {
		return this.areaService.getMapInfo(duid);
	}

	/** Store device room list for explicit room mapping. */
	public setDeviceRooms(duid: string, rooms: RoomDto[]): void {
		this.areaService.setDeviceRooms(duid, rooms);
	}

	/** Get room mapping for a device. */
	public async getRoomMap(duid: string, activeMap: number): Promise<RawRoomMappingData | undefined> {
		return this.areaService.getRoomMap(duid, activeMap);
	}

	/** Resolve initial areas (rooms and maps) before device registration. */
	public async resolveInitialAreas(
		duid: string,
	): Promise<{ supportedAreas: ServiceArea.Area[]; supportedMaps: ServiceArea.Map[] }> {
		return this.areaService.resolveInitialAreas(duid);
	}

	/** Lazy-fetch room areas for a map when missing from cache. */
	public async ensureAreasForMap(duid: string, mapId: number, options?: { switchFirst?: boolean }): Promise<boolean> {
		return this.areaService.ensureAreasForMap(duid, mapId, options);
	}

	/** Switch to a different map on the device. */
	public async switchMap(duid: string, mapId: number): Promise<void> {
		await this.messageRoutingService.switchMap(duid, mapId);
	}

	/** Get V1 resolved segment ID from cache if available and not stale. */
	public getV1ResolvedSegment(duid: string): number | undefined {
		return this.areaService.getV1ResolvedSegment(duid);
	}

	/** Request V1 map push (fire-and-forget). */
	public async requestV1MapRefresh(duid: string): Promise<void> {
		return this.areaService.requestV1MapRefresh(duid);
	}

	/** Cache an unresolved Q10 room resolution to retry once areas update. */
	public setPendingRoomResolution(duid: string, message: ServiceAreaUpdateMessage): void {
		this.areaService.setPendingRoomResolution(duid, message);
	}

	/** Consume (get + clear) a cached pending Q10 room resolution, if still fresh. */
	public consumePendingRoomResolution(duid: string): ServiceAreaUpdateMessage | undefined {
		return this.areaService.consumePendingRoomResolution(duid);
	}

	/** Clear a cached pending Q10 room resolution for a device. */
	public clearPendingRoomResolution(duid: string): void {
		this.areaService.clearPendingRoomResolution(duid);
	}

	/** Get all scenes for a home. */
	public async getScenes(homeId: number): Promise<Scene[] | undefined> {
		return this.areaService.getScenes(homeId);
	}

	/** Start a cleaning scene/routine. */
	public async startScene(sceneId: number): Promise<unknown> {
		return this.areaService.startScene(sceneId);
	}

	/** Get current cleaning mode settings. */
	public async getCleanModeData(duid: string): Promise<CleanModeSetting> {
		return this.messageRoutingService.getCleanModeData(duid);
	}

	/** Change cleaning mode settings. */
	public async changeCleanMode(duid: string, settings: CleanModeSetting): Promise<void> {
		return this.messageRoutingService.changeCleanMode(duid, settings);
	}

	/** Start cleaning with selected areas. */
	public async startClean(duid: string): Promise<void> {
		const command = this.buildCleanCommand(duid);
		return this.messageRoutingService.startClean(duid, command);
	}

	/** Pause cleaning. */
	public async pauseClean(duid: string): Promise<void> {
		return this.messageRoutingService.pauseClean(duid);
	}

	/** Stop cleaning and return to dock. */
	public async stopAndGoHome(duid: string): Promise<void> {
		return this.messageRoutingService.stopAndGoHome(duid);
	}

	/** Resume paused cleaning. */
	public async resumeClean(duid: string): Promise<void> {
		return this.messageRoutingService.resumeClean(duid);
	}

	/** Skip the current room/segment during cleaning. */
	public async skipRoomCleaning(duid: string): Promise<void> {
		return this.messageRoutingService.skipRoomCleaning(duid);
	}

	public async stopClean(duid: string): Promise<void> {
		return this.messageRoutingService.stopClean(duid);
	}

	/** Play sound to locate vacuum. */
	public async playSoundToLocate(duid: string): Promise<void> {
		return this.messageRoutingService.playSoundToLocate(duid);
	}

	/** Get consumable (filter) status for a device. */
	public async getConsumableStatus(duid: string): Promise<ConsumableStatus | undefined> {
		return this.messageRoutingService.getConsumableStatus(duid);
	}

	/** Reset the filter consumable counter on the device. */
	public async resetFilterConsumable(duid: string): Promise<void> {
		await this.messageRoutingService.resetFilterConsumable(duid);
	}

	private buildCleanCommand(duid: string): CleanCommand {
		const selectedAreaIds = this.areaService.getSelectedAreas(duid);
		const supportedRooms = this.areaService.getSupportedAreas(duid) ?? [];
		const supportedRoutines = this.areaService.getSupportedRoutines(duid) ?? [];
		const indexMap = this.areaService.getSupportedAreasIndexMap(duid);

		const selectedRoutines = selectedAreaIds
			.map((areaId) => supportedRoutines.find((r) => r.areaId === areaId))
			.filter((area): area is ServiceArea.Area => area !== undefined)
			.sort((a, b) =>
				(a.areaInfo.locationInfo?.locationName ?? '').localeCompare(b.areaInfo.locationInfo?.locationName ?? ''),
			);

		if (selectedRoutines.length > 0) {
			return { type: 'routine', routineId: selectedRoutines[0].areaId - SCENE_AREA_ID_MIN };
		}

		const activeMapId = supportedRooms.find((r) => selectedAreaIds.includes(r.areaId))?.mapId;
		const activeMapRooms = activeMapId != null ? supportedRooms.filter((r) => r.mapId === activeMapId) : supportedRooms;

		const roomIds = selectedAreaIds
			.filter((areaId) => supportedRooms.some((r) => r.areaId === areaId))
			.map((areaId) => indexMap?.getRoomId(areaId))
			.filter((id): id is number => id !== undefined);

		if (roomIds.length === 0 || roomIds.length === activeMapRooms.length || activeMapRooms.length === 0) {
			return { type: 'global' };
		}

		return { type: 'room', roomIds };
	}
}
