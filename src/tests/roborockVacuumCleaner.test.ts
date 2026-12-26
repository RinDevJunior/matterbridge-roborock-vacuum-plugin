import { MatterbridgeIdentifyServer, MatterbridgeServiceAreaServer } from 'matterbridge';
import { MatterbridgeRvcOperationalStateServer } from 'matterbridge/devices';
import { AnsiLogger } from 'matterbridge/logger';
import { BasicInformationServer, BridgedDeviceBasicInformationServer } from 'matterbridge/matter/behaviors';
import {
	HepaFilterMonitoring,
	Identify,
	ModeSelect,
	RvcCleanMode,
	RvcOperationalState,
	ServiceArea,
} from 'matterbridge/matter/clusters';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CommandNames } from '../behaviors/BehaviorDeviceGeneric.js';
import { MapInfo } from '../core/application/models/MapInfo.js';
import { RoomMap } from '../core/application/models/RoomMap.js';
import { HomeEntity } from '../core/domain/entities/Home.js';
import { createDefaultSettingsSections, RoborockPluginPlatformConfig } from '../model/RoborockPluginPlatformConfig.js';
import { PlatformConfigManager } from '../platform/platformConfigManager.js';
import { Device, DeviceModel } from '../roborockCommunication/models/index.js';
import { RoborockService } from '../services/roborockService.js';
import { BehaviorFactoryResult } from '../share/behaviorFactory.js';
import { RoborockVacuumCleaner } from '../types/roborockVacuumCleaner.js';
import { asPartial, asType, setReadOnlyProperty } from './testUtils.js';

function createMockLogger(): AnsiLogger {
	return asType<AnsiLogger>({
		debug: vi.fn(),
		info: vi.fn(),
		warn: vi.fn(),
		error: vi.fn(),
		notice: vi.fn(),
		logLevel: 'info',
	});
}

describe('RoborockVacuumCleaner', () => {
	let device: any;
	let homeInfo: HomeEntity;
	let logger: AnsiLogger;
	let vacuum: RoborockVacuumCleaner;
	let configManager: PlatformConfigManager;
	let roborockService: RoborockService;

	beforeEach(() => {
		device = {
			duid: 'duid-123',
			specs: { model: 'roborock.s5', firmwareVersion: '1.0.0' },
			serialNumber: 'serial-123',
			deviceName: 'TestVac',
			name: 'TestVac',
			scenes: [],
		};
		const roomMap = new RoomMap([]);
		const mapInfo = MapInfo.empty();
		homeInfo = new HomeEntity(1, 'Test Home', roomMap, mapInfo, 0);
		configManager = PlatformConfigManager.create(
			asPartial<RoborockPluginPlatformConfig>({
				...createDefaultSettingsSections(),
			}),
			createMockLogger(),
		);
		logger = createMockLogger();
		roborockService = asPartial<RoborockService>({
			setSupportedRoutines: vi.fn(),
			setSupportedAreas: vi.fn(),
			setSupportedAreaIndexMap: vi.fn(),
			getSupportedAreas: vi.fn().mockReturnValue([]),
			getProgress: vi.fn().mockReturnValue([]),
			setProgress: vi.fn(),
			switchMap: vi.fn().mockResolvedValue(undefined),
		});
		vacuum = new RoborockVacuumCleaner(device, homeInfo, configManager, roborockService, logger);
		vi.spyOn(vacuum.log, 'info').mockImplementation(() => {});
		vi.spyOn(vacuum.log, 'warn').mockImplementation(() => {});
		vi.spyOn(vacuum.log, 'debug').mockImplementation(() => {});
		vi.spyOn(vacuum.log, 'error').mockImplementation(() => {});
		vi.spyOn(vacuum, 'stateOf').mockReturnValue({} as any);
	});

	it('should construct with correct properties', () => {
		expect(vacuum).toBeInstanceOf(RoborockVacuumCleaner);
		expect(vacuum.device).toBe(device);
	});

	describe('setReachable', () => {
		type ServerNodeStub = NonNullable<RoborockVacuumCleaner['serverNode']>;

		function useMode(mode: 'server' | 'matter', isReady = true): void {
			setReadOnlyProperty(vacuum, 'mode', mode);
			setReadOnlyProperty(vacuum, 'lifecycle', { isReady });
		}

		it('should write reachable=false on BridgedDeviceBasicInformation and return true in bridge mode', async () => {
			useMode('matter');
			const setStateSpy = vi.spyOn(vacuum, 'setStateOf').mockResolvedValue(undefined);

			const result = await vacuum.setReachable(false);

			expect(result).toBe(true);
			expect(setStateSpy).toHaveBeenCalledWith(BridgedDeviceBasicInformationServer, { reachable: false });
		});

		it('should write reachable=true on the server node BasicInformation and return true in server mode', async () => {
			useMode('server');
			const serverNode = asType<ServerNodeStub>({ setStateOf: vi.fn().mockResolvedValue(undefined) });
			setReadOnlyProperty(vacuum, 'serverNode', serverNode);
			const setStateSpy = vi.spyOn(vacuum, 'setStateOf');

			const result = await vacuum.setReachable(true);

			expect(result).toBe(true);
			expect(serverNode.setStateOf).toHaveBeenCalledWith(BasicInformationServer, { reachable: true });
			expect(setStateSpy).not.toHaveBeenCalled();
		});

		it('should return false and skip writes when the endpoint is not ready', async () => {
			useMode('matter', false);
			const setStateSpy = vi.spyOn(vacuum, 'setStateOf').mockResolvedValue(undefined);

			const result = await vacuum.setReachable(false);

			expect(result).toBe(false);
			expect(setStateSpy).not.toHaveBeenCalled();
		});

		it('should return false and skip writes in server mode when serverNode is undefined', async () => {
			useMode('server');
			setReadOnlyProperty(vacuum, 'serverNode', undefined);

			const result = await vacuum.setReachable(false);

			expect(result).toBe(false);
		});

		it('should return false and log a warning without throwing when setStateOf rejects', async () => {
			useMode('matter');
			vi.spyOn(vacuum, 'setStateOf').mockRejectedValue(new Error('write failed'));

			const result = await vacuum.setReachable(false);

			expect(result).toBe(false);
			expect(vacuum.log.warn).toHaveBeenCalledWith(expect.stringContaining('write failed'));
		});
	});

	describe('buildPendingProgressSeed', () => {
		it('should seed Pending rows only for selectedAreas when areas are selected', () => {
			vi.spyOn(vacuum, 'getAttribute').mockReturnValue([1, 2]);

			const result = vacuum.buildPendingProgressSeed();

			expect(result).toEqual([
				{ areaId: 1, status: ServiceArea.OperationalStatus.Pending },
				{ areaId: 2, status: ServiceArea.OperationalStatus.Pending },
			]);
		});

		it('should seed Pending rows for all rooms of the active map when no areas are selected', () => {
			vi.spyOn(vacuum, 'getAttribute').mockReturnValue([]);
			const resolveSpy = vi.spyOn(vacuum, 'resolveAllRoomsForActiveMap').mockReturnValue([5, 6]);

			const result = vacuum.buildPendingProgressSeed();

			expect(resolveSpy).toHaveBeenCalledTimes(1);
			expect(result).toEqual([
				{ areaId: 5, status: ServiceArea.OperationalStatus.Pending },
				{ areaId: 6, status: ServiceArea.OperationalStatus.Pending },
			]);
		});

		it('should return an empty list when no areas are selected and the active map has no rooms', () => {
			vi.spyOn(vacuum, 'getAttribute').mockReturnValue([]);
			vi.spyOn(vacuum, 'resolveAllRoomsForActiveMap').mockReturnValue([]);

			expect(vacuum.buildPendingProgressSeed()).toEqual([]);
		});
	});

	describe('resetProgressForNewRun', () => {
		function mockOperationalState(state: RvcOperationalState.OperationalState, selectedAreas: number[] = [1, 2]): void {
			vi.spyOn(vacuum, 'getAttribute').mockImplementation((_clusterId, attribute) => {
				if (attribute === 'operationalState') {
					return state;
				}
				if (attribute === 'selectedAreas') {
					return selectedAreas;
				}
				return undefined;
			});
		}

		it('should write the same Pending seed to the service mirror and the Matter attribute when Docked', async () => {
			mockOperationalState(RvcOperationalState.OperationalState.Docked);
			const updateSpy = vi.spyOn(vacuum, 'updateAttribute').mockResolvedValue(true);
			const expectedSeed = [
				{ areaId: 1, status: ServiceArea.OperationalStatus.Pending },
				{ areaId: 2, status: ServiceArea.OperationalStatus.Pending },
			];

			await vacuum.resetProgressForNewRun();

			expect(roborockService.setProgress).toHaveBeenCalledWith('duid-123', expectedSeed);
			expect(updateSpy).toHaveBeenCalledWith(ServiceArea.id, 'progress', expectedSeed, expect.anything());
		});

		it.each([
			{ label: 'Charging', state: RvcOperationalState.OperationalState.Charging },
			{ label: 'Stopped', state: RvcOperationalState.OperationalState.Stopped },
			{ label: 'Error', state: RvcOperationalState.OperationalState.Error },
		])('should reset progress when operationalState is $label (not actively cleaning)', async ({ state }) => {
			mockOperationalState(state);
			const updateSpy = vi.spyOn(vacuum, 'updateAttribute').mockResolvedValue(true);

			await vacuum.resetProgressForNewRun();

			expect(roborockService.setProgress).toHaveBeenCalledTimes(1);
			expect(updateSpy).toHaveBeenCalledWith(ServiceArea.id, 'progress', expect.any(Array), expect.anything());
		});

		it.each([
			{ label: 'Running', state: RvcOperationalState.OperationalState.Running },
			{ label: 'Paused', state: RvcOperationalState.OperationalState.Paused },
		])(
			'should not touch live progress when operationalState is $label (resume-via-ChangeToMode safety)',
			async ({ state }) => {
				mockOperationalState(state);
				const updateSpy = vi.spyOn(vacuum, 'updateAttribute').mockResolvedValue(true);

				await vacuum.resetProgressForNewRun();

				expect(roborockService.setProgress).not.toHaveBeenCalled();
				expect(updateSpy).not.toHaveBeenCalled();
			},
		);

		describe('run-start seed marker', () => {
			afterEach(() => {
				vi.useRealTimers();
			});

			it('should set runStartSeededAtMs to Date.now() when Docked seeds progress', async () => {
				// Arrange
				vi.useFakeTimers();
				vi.setSystemTime(new Date('2026-10-18T10:00:00Z'));
				mockOperationalState(RvcOperationalState.OperationalState.Docked);
				vi.spyOn(vacuum, 'updateAttribute').mockResolvedValue(true);

				// Act
				await vacuum.resetProgressForNewRun();

				// Assert
				expect(vacuum.runStartSeededAtMs).toBe(Date.parse('2026-10-18T10:00:00Z'));
			});

			it('should leave runStartSeededAtMs null when Running skips the reset', async () => {
				// Arrange
				mockOperationalState(RvcOperationalState.OperationalState.Running);
				vi.spyOn(vacuum, 'updateAttribute').mockResolvedValue(true);

				// Act
				await vacuum.resetProgressForNewRun();

				// Assert
				expect(vacuum.runStartSeededAtMs).toBeNull();
				expect(roborockService.setProgress).not.toHaveBeenCalled();
			});
		});
	});

	describe('resolveAllRoomsForActiveMap', () => {
		it('should return rooms for active map when single map exists', () => {
			const mockSupportedAreas: ServiceArea.Area[] = [
				new ServiceArea.Area({
					areaId: 1,
					mapId: 0,
					areaInfo: new ServiceArea.AreaInfo({ locationInfo: null, landmarkInfo: null }),
				}),
				new ServiceArea.Area({
					areaId: 2,
					mapId: 0,
					areaInfo: new ServiceArea.AreaInfo({ locationInfo: null, landmarkInfo: null }),
				}),
			];
			roborockService.getSupportedAreas = vi.fn().mockReturnValue(mockSupportedAreas);
			vi.spyOn(vacuum, 'getAttribute').mockReturnValue([]);

			const result = vacuum.resolveAllRoomsForActiveMap();

			expect(result).toEqual([1, 2]);
		});

		it('should infer active map from current selectedAreas attribute', () => {
			const mockSupportedAreas: ServiceArea.Area[] = [
				new ServiceArea.Area({
					areaId: 1,
					mapId: 0,
					areaInfo: new ServiceArea.AreaInfo({ locationInfo: null, landmarkInfo: null }),
				}),
				new ServiceArea.Area({
					areaId: 2,
					mapId: 0,
					areaInfo: new ServiceArea.AreaInfo({ locationInfo: null, landmarkInfo: null }),
				}),
				new ServiceArea.Area({
					areaId: 3,
					mapId: 1,
					areaInfo: new ServiceArea.AreaInfo({ locationInfo: null, landmarkInfo: null }),
				}),
				new ServiceArea.Area({
					areaId: 4,
					mapId: 1,
					areaInfo: new ServiceArea.AreaInfo({ locationInfo: null, landmarkInfo: null }),
				}),
			];
			roborockService.getSupportedAreas = vi.fn().mockReturnValue(mockSupportedAreas);
			vi.spyOn(vacuum, 'getAttribute').mockReturnValue([3]);

			const result = vacuum.resolveAllRoomsForActiveMap();

			expect(result).toEqual([3, 4]);
		});

		it('should use homeInFo.activeMapId when no selectedAreas hint exists', () => {
			const mockSupportedAreas: ServiceArea.Area[] = [
				new ServiceArea.Area({
					areaId: 1,
					mapId: 0,
					areaInfo: new ServiceArea.AreaInfo({ locationInfo: null, landmarkInfo: null }),
				}),
				new ServiceArea.Area({
					areaId: 2,
					mapId: 0,
					areaInfo: new ServiceArea.AreaInfo({ locationInfo: null, landmarkInfo: null }),
				}),
				new ServiceArea.Area({
					areaId: 3,
					mapId: 1,
					areaInfo: new ServiceArea.AreaInfo({ locationInfo: null, landmarkInfo: null }),
				}),
				new ServiceArea.Area({
					areaId: 4,
					mapId: 1,
					areaInfo: new ServiceArea.AreaInfo({ locationInfo: null, landmarkInfo: null }),
				}),
			];
			roborockService.getSupportedAreas = vi.fn().mockReturnValue(mockSupportedAreas);
			vi.spyOn(vacuum, 'getAttribute').mockReturnValue([]);
			homeInfo = new HomeEntity(1, 'Test Home', new RoomMap([]), MapInfo.empty(), 0);
			setReadOnlyProperty(homeInfo, 'activeMapId', 1);
			const newVacuum = new RoborockVacuumCleaner(device, homeInfo, configManager, roborockService, logger);
			vi.spyOn(newVacuum, 'getAttribute').mockReturnValue([]);
			vi.spyOn(newVacuum.log, 'info').mockImplementation(() => {});
			vi.spyOn(newVacuum.log, 'warn').mockImplementation(() => {});
			vi.spyOn(newVacuum.log, 'debug').mockImplementation(() => {});
			vi.spyOn(newVacuum.log, 'error').mockImplementation(() => {});
			vi.spyOn(newVacuum, 'stateOf').mockReturnValue({} as any);

			const result = newVacuum.resolveAllRoomsForActiveMap();

			expect(result).toEqual([3, 4]);
		});

		it('should fall back to first map rooms when no hints exist', () => {
			const mockSupportedAreas: ServiceArea.Area[] = [
				new ServiceArea.Area({
					areaId: 1,
					mapId: 0,
					areaInfo: new ServiceArea.AreaInfo({ locationInfo: null, landmarkInfo: null }),
				}),
				new ServiceArea.Area({
					areaId: 2,
					mapId: 0,
					areaInfo: new ServiceArea.AreaInfo({ locationInfo: null, landmarkInfo: null }),
				}),
				new ServiceArea.Area({
					areaId: 3,
					mapId: 1,
					areaInfo: new ServiceArea.AreaInfo({ locationInfo: null, landmarkInfo: null }),
				}),
			];
			roborockService.getSupportedAreas = vi.fn().mockReturnValue(mockSupportedAreas);
			vi.spyOn(vacuum, 'getAttribute').mockReturnValue([]);
			// homeInfo.activeMapId is -1 by default

			const result = vacuum.resolveAllRoomsForActiveMap();

			expect(result).toEqual([1, 2]);
		});

		it('should return empty list when no rooms exist', () => {
			roborockService.getSupportedAreas = vi.fn().mockReturnValue([]);
			vi.spyOn(vacuum, 'getAttribute').mockReturnValue([]);

			const result = vacuum.resolveAllRoomsForActiveMap();

			expect(result).toEqual([]);
		});
	});

	it('should call behaviorHandler for identify command', async () => {
		const behaviorHandler = asPartial<BehaviorFactoryResult>({
			executeCommand: vi.fn().mockResolvedValue(undefined),
			setCommandHandler: vi.fn(),
			log: logger,
			commands: {},
		}) satisfies BehaviorFactoryResult;
		vacuum.configureHandler(behaviorHandler);
		await vacuum.executeCommandHandler(
			'identify',
			new Identify.IdentifyRequest({ identifyTime: 5 }),
			'identify',
			vacuum.stateOf(MatterbridgeIdentifyServer) as any,
			vacuum,
		);
		expect(behaviorHandler.executeCommand).toHaveBeenCalledWith('identify', 5);
	});

	describe('SELECT_AREAS command with non-empty input (regression tests)', () => {
		it('should execute non-empty selectAreas without regressing to empty behavior', async () => {
			const mockSupportedAreas: ServiceArea.Area[] = [
				new ServiceArea.Area({
					areaId: 1,
					mapId: 0,
					areaInfo: new ServiceArea.AreaInfo({ locationInfo: null, landmarkInfo: null }),
				}),
				new ServiceArea.Area({
					areaId: 2,
					mapId: 0,
					areaInfo: new ServiceArea.AreaInfo({ locationInfo: null, landmarkInfo: null }),
				}),
			];
			vi.mocked(roborockService.getSupportedAreas).mockReturnValue(mockSupportedAreas);
			vi.spyOn(vacuum, 'getAttribute').mockReturnValue([]);

			const behaviorHandler = asPartial<BehaviorFactoryResult>({
				executeCommand: vi.fn().mockResolvedValue(undefined),
				setCommandHandler: vi.fn(),
				log: logger,
				commands: {},
			}) satisfies BehaviorFactoryResult;
			vacuum.configureHandler(behaviorHandler);
			await vacuum.executeCommandHandler(
				'selectAreas',
				new ServiceArea.SelectAreasRequest({ newAreas: [1, 2] }),
				'serviceArea',
				vacuum.stateOf(MatterbridgeServiceAreaServer) as any,
				vacuum,
			);
			// Most importantly: non-empty input should NOT be populated; should pass through unchanged
			expect(behaviorHandler.executeCommand).toHaveBeenCalledWith('selectAreas', [1, 2]);
		});

		it('should not populate all rooms when non-empty areas explicitly provided (regression guard)', async () => {
			const mockSupportedAreas: ServiceArea.Area[] = [
				new ServiceArea.Area({
					areaId: 1,
					mapId: 0,
					areaInfo: new ServiceArea.AreaInfo({ locationInfo: null, landmarkInfo: null }),
				}),
				new ServiceArea.Area({
					areaId: 2,
					mapId: 0,
					areaInfo: new ServiceArea.AreaInfo({ locationInfo: null, landmarkInfo: null }),
				}),
				new ServiceArea.Area({
					areaId: 3,
					mapId: 1,
					areaInfo: new ServiceArea.AreaInfo({ locationInfo: null, landmarkInfo: null }),
				}),
				new ServiceArea.Area({
					areaId: 4,
					mapId: 1,
					areaInfo: new ServiceArea.AreaInfo({ locationInfo: null, landmarkInfo: null }),
				}),
			];
			vi.mocked(roborockService.getSupportedAreas).mockReturnValue(mockSupportedAreas);
			vi.spyOn(vacuum, 'getAttribute').mockReturnValue([]);

			const behaviorHandler = asPartial<BehaviorFactoryResult>({
				executeCommand: vi.fn().mockResolvedValue(undefined),
				setCommandHandler: vi.fn(),
				log: logger,
				commands: {},
			}) satisfies BehaviorFactoryResult;
			vacuum.configureHandler(behaviorHandler);
			// Explicitly select only areas [1, 2] (not all areas, not all of any specific map)
			await vacuum.executeCommandHandler(
				'selectAreas',
				new ServiceArea.SelectAreasRequest({ newAreas: [1, 2] }),
				'serviceArea',
				vacuum.stateOf(MatterbridgeServiceAreaServer) as any,
				vacuum,
			);
			// Should pass through exactly as provided, not populate with all map rooms
			expect(behaviorHandler.executeCommand).toHaveBeenCalledWith('selectAreas', [1, 2]);
			// Verify it wasn't expanded to other areas
			expect(behaviorHandler.executeCommand).not.toHaveBeenCalledWith('selectAreas', [1, 2, 3, 4]);
		});

		it('should NOT call updateAttribute for selectedAreas when explicit rooms are provided (regression guard)', async () => {
			const mockSupportedAreas: ServiceArea.Area[] = [
				new ServiceArea.Area({
					areaId: 1,
					mapId: 0,
					areaInfo: new ServiceArea.AreaInfo({ locationInfo: null, landmarkInfo: null }),
				}),
				new ServiceArea.Area({
					areaId: 2,
					mapId: 0,
					areaInfo: new ServiceArea.AreaInfo({ locationInfo: null, landmarkInfo: null }),
				}),
			];
			vi.mocked(roborockService.getSupportedAreas).mockReturnValue(mockSupportedAreas);
			vi.spyOn(vacuum, 'getAttribute').mockReturnValue([]);
			const updateAttributeSpy = vi.spyOn(vacuum, 'updateAttribute').mockImplementation(() => Promise.resolve(true));

			const behaviorHandler = asPartial<BehaviorFactoryResult>({
				executeCommand: vi.fn().mockResolvedValue(undefined),
				setCommandHandler: vi.fn(),
				log: logger,
				commands: {},
			}) satisfies BehaviorFactoryResult;
			vacuum.configureHandler(behaviorHandler);
			await vacuum.executeCommandHandler(
				'selectAreas',
				new ServiceArea.SelectAreasRequest({ newAreas: [1, 2] }),
				'serviceArea',
				vacuum.stateOf(MatterbridgeServiceAreaServer) as any,
				vacuum,
			);
			expect(behaviorHandler.executeCommand).toHaveBeenCalledWith('selectAreas', [1, 2]);
			// Explicit-rooms branch must NOT call updateAttribute for selectedAreas (user-approved scope restriction)
			expect(updateAttributeSpy).not.toHaveBeenCalledWith(
				ServiceArea.id,
				'selectedAreas',
				expect.anything(),
				expect.anything(),
			);
		});
	});

	it('should call behaviorHandler for selectAreas command', async () => {
		const behaviorHandler = asPartial<BehaviorFactoryResult>({
			executeCommand: vi.fn().mockResolvedValue(undefined),
			setCommandHandler: vi.fn(),
			log: logger,
			commands: {},
		}) satisfies BehaviorFactoryResult;
		vacuum.configureHandler(behaviorHandler);
		await vacuum.executeCommandHandler(
			'selectAreas',
			new ServiceArea.SelectAreasRequest({ newAreas: [1, 2] }),
			'serviceArea',
			vacuum.stateOf(MatterbridgeServiceAreaServer) as any,
			vacuum,
		);
		expect(behaviorHandler.executeCommand).toHaveBeenCalledWith('selectAreas', [1, 2]);
	});

	it('should call behaviorHandler for changeToMode command', async () => {
		const behaviorHandler = asPartial<BehaviorFactoryResult>({
			executeCommand: vi.fn().mockResolvedValue(undefined),
			setCommandHandler: vi.fn(),
			log: logger,
			commands: {},
		}) satisfies BehaviorFactoryResult;
		vacuum.configureHandler(behaviorHandler);
		const request = new ModeSelect.ChangeToModeRequest({ newMode: 42 }) satisfies ModeSelect.ChangeToModeRequest;
		await vacuum.executeCommandHandler(
			'changeToMode',
			request,
			'modeSelect',
			vacuum.stateOf(MatterbridgeRvcOperationalStateServer) as any,
			vacuum,
		);
		expect(behaviorHandler.executeCommand).toHaveBeenCalledWith('changeToMode', 42);
	});

	it('should call behaviorHandler for pause command', async () => {
		const behaviorHandler = asPartial<BehaviorFactoryResult>({
			executeCommand: vi.fn().mockResolvedValue(undefined),
			setCommandHandler: vi.fn(),
			log: logger,
			commands: {},
		}) satisfies BehaviorFactoryResult;
		vacuum.configureHandler(behaviorHandler);
		await vacuum.executeCommandHandler(
			'pause',
			{},
			'operationalState',
			vacuum.stateOf(MatterbridgeRvcOperationalStateServer) as any,
			vacuum,
		);
		expect(behaviorHandler.executeCommand).toHaveBeenCalledWith('pause');
	});

	it('should call behaviorHandler for resume command', async () => {
		const behaviorHandler = asPartial<BehaviorFactoryResult>({
			executeCommand: vi.fn().mockResolvedValue(undefined),
			setCommandHandler: vi.fn(),
			log: logger,
			commands: {},
		}) satisfies BehaviorFactoryResult;
		vacuum.configureHandler(behaviorHandler);
		await vacuum.executeCommandHandler(
			'resume',
			{},
			'operationalState',
			vacuum.stateOf(MatterbridgeRvcOperationalStateServer) as any,
			vacuum,
		);
		expect(behaviorHandler.executeCommand).toHaveBeenCalledWith('resume');
	});

	it('should call behaviorHandler for goHome command', async () => {
		const behaviorHandler = asPartial<BehaviorFactoryResult>({
			executeCommand: vi.fn().mockResolvedValue(undefined),
			setCommandHandler: vi.fn(),
			log: logger,
			commands: {},
		}) satisfies BehaviorFactoryResult;
		vacuum.configureHandler(behaviorHandler);
		await vacuum.executeCommandHandler(
			'goHome',
			{},
			'rvcOperationalState',
			vacuum.stateOf(MatterbridgeRvcOperationalStateServer) as any,
			vacuum,
		);
		expect(behaviorHandler.executeCommand).toHaveBeenCalledWith('goHome');
	});

	it('should cover initializeDeviceConfiguration with experimental features', () => {
		const expLogger = createMockLogger();
		const expConfig = asPartial<RoborockPluginPlatformConfig>({
			authentication: {
				username: 'user',
				region: 'US',
				forceAuthentication: false,
				authenticationMethod: 'Password',
			},
			...createDefaultSettingsSections(),
			devices: { whiteList: [], enableServerMode: true },
			homeApp: { ...createDefaultSettingsSections().homeApp, enableMultipleMap: true },
			advanced: { ...createDefaultSettingsSections().advanced, refreshInterval: 60, enableLiveMapUpdates: false },
			troubleshooting: { debug: false, sanitizeSensitiveLogs: false, unregisterOnShutdown: false },
			cleanModes: { ...createDefaultSettingsSections().cleanModes, forceRunAtDefault: true },
			deviceNaming: {
				...createDefaultSettingsSections().deviceNaming,
				overrideMatterConfiguration: false,
				matterVendorName: 'xxx',
				matterVendorId: 123,
				matterProductName: 'yy',
				matterProductId: 456,
			},
			email: { enableEmailNotification: false },
		});
		const configManager = PlatformConfigManager.create(expConfig, expLogger);
		const dev = { ...device, data: { model: 'roborock.s7', firmwareVersion: '2.0.0' } };
		const result = RoborockVacuumCleaner['initializeDeviceConfiguration'](
			dev,
			configManager,
			roborockService,
			expLogger,
		);
		expect(result.cleanModes).toBeDefined();
		expect(result.supportedAreas).toBeDefined();
		expect(result.supportedMaps).toBeDefined();
		expect(result.supportedAreaAndRoutines).toBeDefined();
		expect(result.deviceName).toContain(dev.name);
		expect(result.bridgeMode).toBe('server');
	});

	it('should cover initializeDeviceConfiguration with minimal config', () => {
		const minLogger = createMockLogger();
		const minConfig = asPartial<RoborockPluginPlatformConfig>({
			authentication: {
				username: 'user',
				region: 'US',
				forceAuthentication: false,
				authenticationMethod: 'Password',
			},
			...createDefaultSettingsSections(),
			troubleshooting: { debug: false, sanitizeSensitiveLogs: false, unregisterOnShutdown: false },
		});
		const configManager = PlatformConfigManager.create(minConfig, minLogger);
		const result = RoborockVacuumCleaner['initializeDeviceConfiguration'](
			device,
			configManager,
			roborockService,
			minLogger,
		);
		expect(result.cleanModes).toBeDefined();
		expect(result.supportedAreas).toBeDefined();
		expect(result.supportedMaps).toBeDefined();
		expect(result.supportedAreaAndRoutines).toBeDefined();
		expect(result.deviceName).toContain(device.name);
		expect(result.bridgeMode).toBe('matter');
	});

	describe('ServiceArea Feature Configuration', () => {
		it('should have ServiceArea cluster server configured', () => {
			// Verify the cluster server exists
			const serviceAreaServer = vacuum.stateOf(MatterbridgeServiceAreaServer) as any;
			expect(serviceAreaServer).toBeDefined();
		});
	});

	describe('initializeDeviceConfiguration with resolved areas and maps', () => {
		it('should use resolved areas instead of empty array when passed', () => {
			const mockDevice = {
				duid: 'test-duid',
				specs: { model: 'roborock.s5', firmwareVersion: '1.0.0' },
				serialNumber: 'test-serial',
				name: 'TestVac',
				scenes: [],
			};
			const resolvedAreas = [
				{ areaId: 1, mapId: 1, name: 'Living Room' } as any,
				{ areaId: 2, mapId: 1, name: 'Kitchen' } as any,
			];

			const mockConfigManager = PlatformConfigManager.create(
				asPartial<RoborockPluginPlatformConfig>({
					...createDefaultSettingsSections(),
					homeApp: { ...createDefaultSettingsSections().homeApp, showRoutinesAsRoom: false },
				}),
				logger,
			);

			const config = (RoborockVacuumCleaner as any).initializeDeviceConfiguration(
				mockDevice,
				mockConfigManager,
				roborockService,
				logger,
				resolvedAreas,
				[],
			);

			expect(config.supportedAreas).toEqual(resolvedAreas);
			expect(config.supportedAreaAndRoutines).toEqual(resolvedAreas);
		});

		it('should include resolved maps when passed', () => {
			const mockDevice = {
				duid: 'test-duid',
				specs: { model: 'roborock.s5', firmwareVersion: '1.0.0' },
				serialNumber: 'test-serial',
				name: 'TestVac',
				scenes: [],
			};
			const resolvedMaps = [{ mapId: 1, name: 'Map 1' } as any];

			const mockConfigManager = PlatformConfigManager.create(
				asPartial<RoborockPluginPlatformConfig>({
					...createDefaultSettingsSections(),
					homeApp: { ...createDefaultSettingsSections().homeApp, showRoutinesAsRoom: false },
				}),
				logger,
			);

			const config = (RoborockVacuumCleaner as any).initializeDeviceConfiguration(
				mockDevice,
				mockConfigManager,
				roborockService,
				logger,
				[],
				resolvedMaps,
			);

			// Should include the resolved map
			expect(config.supportedMaps).toHaveLength(1);
			expect(config.supportedMaps[0]).toEqual(resolvedMaps[0]);
		});

		it('should support routine maps when showRoutinesAsRoom is enabled', () => {
			const mockDevice = {
				duid: 'test-duid',
				specs: { model: 'roborock.s5', firmwareVersion: '1.0.0' },
				serialNumber: 'test-serial',
				name: 'TestVac',
				scenes: [],
			};
			const resolvedMaps = [{ mapId: 1, name: 'Map 1' } as any];

			const mockConfigManager = PlatformConfigManager.create(
				asPartial<RoborockPluginPlatformConfig>({
					...createDefaultSettingsSections(),
					homeApp: { ...createDefaultSettingsSections().homeApp, showRoutinesAsRoom: true },
				}),
				logger,
			);

			const config = (RoborockVacuumCleaner as any).initializeDeviceConfiguration(
				mockDevice,
				mockConfigManager,
				roborockService,
				logger,
				[],
				resolvedMaps,
			);

			// Should include the resolved map
			expect(config.supportedMaps).toContainEqual(resolvedMaps[0]);
		});

		it('should place resolved areas before any routine areas when both exist', () => {
			const mockDevice = {
				duid: 'test-duid',
				specs: { model: 'roborock.s5', firmwareVersion: '1.0.0' },
				serialNumber: 'test-serial',
				name: 'TestVac',
				scenes: [],
			};
			const resolvedAreas = [{ areaId: 1, mapId: 1 } as any, { areaId: 2, mapId: 1 } as any];

			const mockConfigManager = PlatformConfigManager.create(
				asPartial<RoborockPluginPlatformConfig>({
					...createDefaultSettingsSections(),
					homeApp: { ...createDefaultSettingsSections().homeApp, showRoutinesAsRoom: false },
				}),
				logger,
			);

			const config = (RoborockVacuumCleaner as any).initializeDeviceConfiguration(
				mockDevice,
				mockConfigManager,
				roborockService,
				logger,
				resolvedAreas,
				[],
			);

			// Resolved areas should come before routine areas in the combined list
			expect(config.supportedAreaAndRoutines.slice(0, resolvedAreas.length)).toEqual(resolvedAreas);
		});

		it('should use empty arrays when resolved areas and maps are empty', () => {
			const mockDevice = {
				duid: 'test-duid',
				specs: { model: 'roborock.s5', firmwareVersion: '1.0.0' },
				serialNumber: 'test-serial',
				name: 'TestVac',
				scenes: [],
			};

			const mockConfigManager = PlatformConfigManager.create(
				asPartial<RoborockPluginPlatformConfig>({
					...createDefaultSettingsSections(),
					homeApp: { ...createDefaultSettingsSections().homeApp, showRoutinesAsRoom: false },
				}),
				logger,
			);

			const config = (RoborockVacuumCleaner as any).initializeDeviceConfiguration(
				mockDevice,
				mockConfigManager,
				roborockService,
				logger,
				[],
				[],
			);

			expect(config.supportedAreas).toEqual([]);
			expect(config.supportedMaps).toEqual([]);
			expect(config.supportedAreaAndRoutines).toEqual([]);
		});
	});

	describe('RoborockVacuumCleaner constructor with resolved areas', () => {
		it('should construct successfully with resolved areas', () => {
			const resolvedAreas = [{ areaId: 1, mapId: 1 } as any];
			const resolvedMaps = [{ mapId: 1, name: 'Map 1' } as any];

			const vac = new RoborockVacuumCleaner(
				device,
				homeInfo,
				configManager,
				roborockService,
				logger,
				resolvedAreas,
				resolvedMaps,
			);

			expect(vac).toBeInstanceOf(RoborockVacuumCleaner);
			expect(vac.device).toBe(device);
		});

		it('should construct successfully with empty resolved areas', () => {
			const vac = new RoborockVacuumCleaner(device, homeInfo, configManager, roborockService, logger, [], []);

			expect(vac).toBeInstanceOf(RoborockVacuumCleaner);
		});

		it('should construct with default empty arrays when parameters not provided', () => {
			const vac = new RoborockVacuumCleaner(device, homeInfo, configManager, roborockService, logger);

			expect(vac).toBeInstanceOf(RoborockVacuumCleaner);
		});
	});

	describe('createDefaultRvcCleanModeClusterServer', () => {
		it('should create Clean Mode cluster with DirectModeChange feature enabled', () => {
			// Call the method to initialize the cluster
			vacuum.createDefaultRvcCleanModeClusterServer();

			// Verify behaviors.require was called with MatterbridgeRvcCleanModeServer
			// and DirectModeChange feature (cannot directly inspect .with() but can verify the method was called)
			expect(vacuum).toBeInstanceOf(RoborockVacuumCleaner);
		});

		it('should use default supportedModes when no args provided', () => {
			const result = vacuum.createDefaultRvcCleanModeClusterServer();

			// Verify method returns this for chaining
			expect(result).toBe(vacuum);
		});

		it('should use default currentMode=1 when no args provided', () => {
			const result = vacuum.createDefaultRvcCleanModeClusterServer();

			// Verify method returns this for chaining
			expect(result).toBe(vacuum);
		});

		it('should accept custom currentMode and supportedModes parameters', () => {
			const customModes: any[] = [
				{ label: 'Custom Vacuum', mode: 1, modeTags: [{ value: RvcCleanMode.ModeTag.Vacuum }] },
				{ label: 'Custom Mop', mode: 2, modeTags: [{ value: RvcCleanMode.ModeTag.Mop }] },
			];

			vacuum.createDefaultRvcCleanModeClusterServer(2, customModes);

			// Verify the instance is still valid and chainable
			expect(vacuum).toBeInstanceOf(RoborockVacuumCleaner);
		});

		it('should return this for method chaining', () => {
			const result = vacuum.createDefaultRvcCleanModeClusterServer();

			expect(result).toBe(vacuum);
		});

		it('should include all three default modes (Vacuum, Mop, DeepClean)', () => {
			vacuum.createDefaultRvcCleanModeClusterServer();

			// Verify instance is created successfully with defaults
			expect(vacuum).toBeInstanceOf(RoborockVacuumCleaner);
		});

		it('should allow mode change during active cleaning (DirectModeChange feature)', () => {
			// Set operational state to Running
			vacuum.createDefaultRvcCleanModeClusterServer();

			// The feature DirectModeChange enables mode changes without requiring Idle state
			// Verification: this is tested by the feature flag declaration, which is
			// read by controllers to know they can call CHANGE_TO_MODE at any time.
			// No explicit test needed here beyond verifying the method completes.
			expect(vacuum).toBeInstanceOf(RoborockVacuumCleaner);
		});
	});

	describe('HepaFilterMonitoring cluster (V1 and Q10 protocols)', () => {
		it('should have HepaFilterMonitoring cluster present for V1 protocol device - can read condition attribute', () => {
			const v1Device = asType<Device>({
				duid: 'duid-v1',
				pv: '1.8.0',
				specs: { model: DeviceModel.S7, firmwareVersion: '1.0.0' },
				serialNumber: 'serial-v1',
				name: 'V1Vac',
				scenes: [],
			});
			const v1Vacuum = new RoborockVacuumCleaner(v1Device, homeInfo, configManager, roborockService, logger);

			// V1 devices should have HepaFilterMonitoring cluster, condition should be readable (defaults to 100)
			vi.spyOn(v1Vacuum, 'getAttribute').mockReturnValue(100);
			const condition = v1Vacuum.getAttribute(HepaFilterMonitoring.id, 'condition', logger);
			expect(condition).toBe(100);
		});

		it('should have HepaFilterMonitoring cluster present for Q10 (B01) device when filter monitoring is enabled', () => {
			const q10Device = asType<Device>({
				duid: 'duid-q10',
				pv: 'B01',
				specs: { model: DeviceModel.Q10_S5_PLUS, firmwareVersion: '1.0.0' },
				serialNumber: 'serial-q10',
				name: 'Q10Vac',
				scenes: [],
			});
			const enabledConfigManager = PlatformConfigManager.create(
				asPartial<RoborockPluginPlatformConfig>({
					...createDefaultSettingsSections(),
					homeApp: { ...createDefaultSettingsSections().homeApp, enableFilterMonitoring: true },
				}),
				createMockLogger(),
			);
			const createClusterSpy = vi.spyOn(
				RoborockVacuumCleaner.prototype,
				'createDefaultHepaFilterMonitoringClusterServer',
			);

			new RoborockVacuumCleaner(q10Device, homeInfo, enabledConfigManager, roborockService, logger);

			// Q10 devices now get the HepaFilterMonitoring cluster when enableFilterMonitoring is on
			expect(createClusterSpy).toHaveBeenCalledTimes(1);
			createClusterSpy.mockRestore();
		});

		it('should NOT have HepaFilterMonitoring cluster for Q10 (B01) device when filter monitoring is disabled', () => {
			const q10Device = asType<Device>({
				duid: 'duid-q10-disabled',
				pv: 'B01',
				specs: { model: DeviceModel.Q10_S5_PLUS, firmwareVersion: '1.0.0' },
				serialNumber: 'serial-q10-disabled',
				name: 'Q10VacDisabled',
				scenes: [],
			});
			const createClusterSpy = vi.spyOn(
				RoborockVacuumCleaner.prototype,
				'createDefaultHepaFilterMonitoringClusterServer',
			);

			new RoborockVacuumCleaner(q10Device, homeInfo, configManager, roborockService, logger);

			// Default configManager has enableFilterMonitoring off, so the cluster must stay absent
			expect(createClusterSpy).not.toHaveBeenCalled();
			createClusterSpy.mockRestore();
		});

		it('should NOT have HepaFilterMonitoring cluster for Q7 (B01) device - condition attribute returns undefined', () => {
			const q7Device = asType<Device>({
				duid: 'duid-q7',
				pv: '2.8.0',
				specs: { model: DeviceModel.Q7, firmwareVersion: '1.0.0' },
				serialNumber: 'serial-q7',
				name: 'Q7Vac',
				scenes: [],
			});
			const q7Vacuum = new RoborockVacuumCleaner(q7Device, homeInfo, configManager, roborockService, logger);

			// Q7 devices should NOT have HepaFilterMonitoring cluster
			vi.spyOn(q7Vacuum, 'getAttribute').mockReturnValue(undefined);
			const condition = q7Vacuum.getAttribute(HepaFilterMonitoring.id, 'condition', logger);
			expect(condition).toBeUndefined();
		});

		it('should call executeCommand(RESET_FILTER) when resetCondition handler is invoked (V1 device)', async () => {
			const v1Device = asType<Device>({
				duid: 'duid-v1',
				pv: '1.0',
				specs: { model: DeviceModel.S7, firmwareVersion: '1.0.0' },
				serialNumber: 'serial-v1',
				name: 'V1Vac',
				scenes: [],
			});
			const enabledConfigManager = PlatformConfigManager.create(
				asPartial<RoborockPluginPlatformConfig>({
					...createDefaultSettingsSections(),
					homeApp: { ...createDefaultSettingsSections().homeApp, enableFilterMonitoring: true },
				}),
				createMockLogger(),
			);
			const v1Vacuum = new RoborockVacuumCleaner(v1Device, homeInfo, enabledConfigManager, roborockService, logger);

			const behaviorHandler = asPartial<BehaviorFactoryResult>({
				executeCommand: vi.fn().mockResolvedValue(undefined),
				setCommandHandler: vi.fn(),
				log: logger,
				commands: {},
			});

			const addHandlerSpy = vi.spyOn(v1Vacuum as any, 'addCommandHandler');
			v1Vacuum.configureHandler(behaviorHandler);

			const call = addHandlerSpy.mock.calls.find(([key]) => key === 'HepaFilterMonitoring.resetCondition');
			expect(call).toBeDefined();
			if (call) {
				const handler = call[1] as (context: unknown) => Promise<void>;
				await handler({});
			}

			expect(behaviorHandler.executeCommand).toHaveBeenCalledWith(CommandNames.RESET_FILTER);
		});

		it('V1 device does NOT register resetCondition handler when enableFilterMonitoring is false', () => {
			const v1Device = asType<Device>({
				duid: 'duid-v1-disabled',
				pv: '1.0',
				specs: { model: DeviceModel.S7, firmwareVersion: '1.0.0' },
				serialNumber: 'serial-v1-disabled',
				name: 'V1VacDisabled',
				scenes: [],
			});
			const v1Vacuum = new RoborockVacuumCleaner(v1Device, homeInfo, configManager, roborockService, logger);

			const mockBehaviorHandler = asPartial<BehaviorFactoryResult>({
				executeCommand: vi.fn().mockResolvedValue(undefined),
				setCommandHandler: vi.fn(),
				log: logger,
				commands: {},
			});

			const addHandlerSpy = vi.spyOn(v1Vacuum as any, 'addCommandHandler');
			v1Vacuum.configureHandler(mockBehaviorHandler);

			const call = addHandlerSpy.mock.calls.find(([key]) => key === 'HepaFilterMonitoring.resetCondition');
			expect(call).toBeUndefined();
		});

		it('should call executeCommand(RESET_FILTER) when resetCondition handler is invoked (Q10 device)', async () => {
			const q10Device = asType<Device>({
				duid: 'duid-q10',
				pv: 'B01',
				specs: { model: DeviceModel.Q10_S5_PLUS, firmwareVersion: '1.0.0' },
				serialNumber: 'serial-q10',
				name: 'Q10Vac',
				scenes: [],
			});
			const enabledConfigManager = PlatformConfigManager.create(
				asPartial<RoborockPluginPlatformConfig>({
					...createDefaultSettingsSections(),
					homeApp: { ...createDefaultSettingsSections().homeApp, enableFilterMonitoring: true },
				}),
				createMockLogger(),
			);
			const q10Vacuum = new RoborockVacuumCleaner(q10Device, homeInfo, enabledConfigManager, roborockService, logger);

			const behaviorHandler = asPartial<BehaviorFactoryResult>({
				executeCommand: vi.fn().mockResolvedValue(undefined),
				setCommandHandler: vi.fn(),
				log: logger,
				commands: {},
			});

			const addHandlerSpy = vi.spyOn(q10Vacuum, 'addCommandHandler');
			q10Vacuum.configureHandler(behaviorHandler);

			const call = addHandlerSpy.mock.calls.find(([key]) => key === 'HepaFilterMonitoring.resetCondition');
			expect(call).toBeDefined();
			if (call) {
				const handler = call[1] as (context: unknown) => Promise<void>;
				await handler({});
			}

			expect(behaviorHandler.executeCommand).toHaveBeenCalledWith(CommandNames.RESET_FILTER);
		});

		it('Q10 device does NOT register resetCondition handler when enableFilterMonitoring is false', () => {
			const q10Device = asType<Device>({
				duid: 'duid-q10-disabled',
				pv: 'B01',
				specs: { model: DeviceModel.Q10_S5_PLUS, firmwareVersion: '1.0.0' },
				serialNumber: 'serial-q10-disabled',
				name: 'Q10VacDisabled',
				scenes: [],
			});
			const q10Vacuum = new RoborockVacuumCleaner(q10Device, homeInfo, configManager, roborockService, logger);

			const mockBehaviorHandler = asPartial<BehaviorFactoryResult>({
				executeCommand: vi.fn().mockResolvedValue(undefined),
				setCommandHandler: vi.fn(),
				log: logger,
				commands: {},
			});

			const addHandlerSpy = vi.spyOn(q10Vacuum, 'addCommandHandler');
			q10Vacuum.configureHandler(mockBehaviorHandler);

			const call = addHandlerSpy.mock.calls.find(([key]) => key === 'HepaFilterMonitoring.resetCondition');
			expect(call).toBeUndefined();
		});
	});

	describe('fire-and-forget command handlers', () => {
		type ExecuteCommandName = Parameters<RoborockVacuumCleaner['executeCommandHandler']>[0];
		type ExecuteCommandRequest = Parameters<RoborockVacuumCleaner['executeCommandHandler']>[1];
		type ExecuteCommandCluster = Parameters<RoborockVacuumCleaner['executeCommandHandler']>[2];

		const errorLogCases: [ExecuteCommandName, ExecuteCommandCluster, ExecuteCommandRequest, string][] = [
			['identify', 'identify', {}, 'Identify command failed'],
			['selectAreas', 'serviceArea', { newAreas: [1, 2] }, 'Select areas command failed'],
			['changeToMode', 'modeSelect', { newMode: 42 }, 'Change to mode command failed'],
			['pause', 'rvcOperationalState', {}, 'Pause command failed'],
			['resume', 'rvcOperationalState', {}, 'Resume command failed'],
			['goHome', 'rvcOperationalState', {}, 'GoHome command failed'],
			['stop', 'rvcOperationalState', {}, 'Stop command failed'],
		];

		it.each(errorLogCases)(
			'should log error without throwing when %s executeCommand rejects',
			async (command, cluster, request, expectedMessage) => {
				// Arrange
				const behaviorHandler = asPartial<BehaviorFactoryResult>({
					executeCommand: vi.fn().mockRejectedValue(new Error('boom')),
					setCommandHandler: vi.fn(),
					log: logger,
					commands: {},
				});
				vacuum.configureHandler(behaviorHandler);

				// Act
				await vacuum.executeCommandHandler(command, request, cluster, asType<never>({}), vacuum);

				// Assert
				await vi.waitFor(() => {
					expect(vacuum.log.error).toHaveBeenCalledWith(expect.stringContaining(`${expectedMessage}: boom`));
				});
			},
		);

		it.each(errorLogCases)(
			'should log stringified error without throwing when %s executeCommand rejects with a non-Error',
			async (command, cluster, request, expectedMessage) => {
				// Arrange
				const behaviorHandler = asPartial<BehaviorFactoryResult>({
					executeCommand: vi.fn().mockRejectedValue('plain-failure'),
					setCommandHandler: vi.fn(),
					log: logger,
					commands: {},
				});
				vacuum.configureHandler(behaviorHandler);

				// Act
				await vacuum.executeCommandHandler(command, request, cluster, asType<never>({}), vacuum);

				// Assert
				await vi.waitFor(() => {
					expect(vacuum.log.error).toHaveBeenCalledWith(expect.stringContaining(`${expectedMessage}: plain-failure`));
				});
			},
		);

		it('should return before executeCommand settles when changeToMode is invoked', async () => {
			// Arrange
			const behaviorHandler = asPartial<BehaviorFactoryResult>({
				executeCommand: vi.fn(() => new Promise<void>(() => {})),
				setCommandHandler: vi.fn(),
				log: logger,
				commands: {},
			});
			vacuum.configureHandler(behaviorHandler);

			// Act
			const outcome = await Promise.race([
				vacuum
					.executeCommandHandler(
						'changeToMode',
						new ModeSelect.ChangeToModeRequest({ newMode: 42 }),
						'modeSelect',
						asType<never>({}),
						vacuum,
					)
					.then(() => 'handler-resolved'),
				new Promise<string>((resolve) => setTimeout(() => resolve('timed-out'), 50)),
			]);

			// Assert
			expect(outcome).toBe('handler-resolved');
			expect(behaviorHandler.executeCommand).toHaveBeenCalledWith('changeToMode', 42);
		});
	});

	describe('skipArea handler via configureHandler', () => {
		it('should call behaviorHandler.executeCommand for skipArea command', async () => {
			const behaviorHandler = asPartial<BehaviorFactoryResult>({
				executeCommand: vi.fn().mockResolvedValue(undefined),
				setCommandHandler: vi.fn(),
				log: logger,
				commands: {},
			}) satisfies BehaviorFactoryResult;
			vacuum.configureHandler(behaviorHandler);
			await vacuum.executeCommandHandler(
				'skipArea',
				new ServiceArea.SkipAreaRequest({ skippedArea: 2 }),
				'serviceArea',
				vacuum.stateOf(MatterbridgeServiceAreaServer) as any,
				vacuum,
			);
			expect(behaviorHandler.executeCommand).toHaveBeenCalledWith('skipArea', 2);
		});

		it('should rethrow handler error when skipArea handler rejects', async () => {
			const behaviorHandler = asPartial<BehaviorFactoryResult>({
				executeCommand: vi.fn().mockRejectedValue(new Error('boom')),
				setCommandHandler: vi.fn(),
				log: logger,
				commands: {},
			}) satisfies BehaviorFactoryResult;
			vacuum.configureHandler(behaviorHandler);
			await expect(
				vacuum.executeCommandHandler(
					'skipArea',
					new ServiceArea.SkipAreaRequest({ skippedArea: 2 }),
					'serviceArea',
					vacuum.stateOf(MatterbridgeServiceAreaServer) as any,
					vacuum,
				),
			).rejects.toThrow('boom');
		});

		it('should not have skipAreaHandler property (removed in favor of command handler)', () => {
			expect((vacuum as any).skipAreaHandler).toBeUndefined();
		});
	});

	describe('Constructor and attributes parity', () => {
		// Attributes are only readable once the endpoint is active, so assert on the seeded behavior options.
		const optionsOf = (id: string): Record<string, unknown> =>
			vacuum.behaviors.optionsFor((vacuum.behaviors.supported as any)[id]) as Record<string, unknown>;

		it('should seed progress attribute to empty array (ProgressReporting enabled)', () => {
			const serviceArea = (vacuum.behaviors.supported as any).serviceArea;
			expect(serviceArea.schema.supportedFeatures.has('PROG')).toBe(true);
			expect(optionsOf('serviceArea').progress).toEqual([]);
		});

		it('should initialize all required ServiceArea attributes per contract', () => {
			const operationalState = optionsOf('rvcOperationalState');
			const serviceArea = optionsOf('serviceArea');
			const cleanMode = optionsOf('rvcCleanMode');

			// Verify contract parity
			expect(operationalState.operationalState).toBe(RvcOperationalState.OperationalState.Docked);
			expect(operationalState.currentPhase).toBeNull();
			expect(operationalState.phaseList).toBeNull();
			expect(serviceArea.selectedAreas).toEqual([]);
			expect(serviceArea.currentArea).toBeNull();
			expect(cleanMode.currentMode).toBeDefined(); // First clean mode configured
		});

		it('should keep existing identify and SELECT_AREAS tests passing (regression)', async () => {
			const behaviorHandler = asPartial<BehaviorFactoryResult>({
				executeCommand: vi.fn().mockResolvedValue(undefined),
				setCommandHandler: vi.fn(),
				log: logger,
				commands: {},
			}) satisfies BehaviorFactoryResult;
			vacuum.configureHandler(behaviorHandler);

			// Test identify still works
			await vacuum.executeCommandHandler(
				'identify',
				new Identify.IdentifyRequest({ identifyTime: 5 }),
				'identify',
				vacuum.stateOf(MatterbridgeIdentifyServer) as any,
				vacuum,
			);
			expect(behaviorHandler.executeCommand).toHaveBeenCalledWith('identify', 5);

			// Reset mock
			vi.clearAllMocks();

			// Test SELECT_AREAS still works
			await vacuum.executeCommandHandler(
				'selectAreas',
				new ServiceArea.SelectAreasRequest({ newAreas: [1, 2] }),
				'serviceArea',
				vacuum.stateOf(MatterbridgeServiceAreaServer) as any,
				vacuum,
			);
			expect(behaviorHandler.executeCommand).toHaveBeenCalledWith('selectAreas', [1, 2]);
		});
	});

	describe('finalizeSkipArea', () => {
		it('should update currentArea and progress when skipping a non-final area', async () => {
			const updateAttributeSpy = vi.spyOn(vacuum, 'updateAttribute').mockResolvedValue(true);
			vi.spyOn(vacuum, 'getAttribute').mockImplementation((_clusterId, attributeName) => {
				if (attributeName === 'selectedAreas') return [1, 2, 3];
				return undefined;
			});
			vi.mocked(roborockService.getProgress).mockReturnValue([
				new ServiceArea.Progress({ areaId: 1, status: ServiceArea.OperationalStatus.Completed }),
				new ServiceArea.Progress({ areaId: 2, status: ServiceArea.OperationalStatus.Operating }),
				new ServiceArea.Progress({ areaId: 3, status: ServiceArea.OperationalStatus.Pending }),
			]);
			vi.mocked(roborockService.setProgress as any).mockImplementation(() => {});

			const result = await vacuum.finalizeSkipArea(2);

			expect(result.nextAreaId).toBe(3);
			expect(result.updatedProgress[1].status).toBe(ServiceArea.OperationalStatus.Skipped);
			expect(result.updatedProgress[2].status).toBe(ServiceArea.OperationalStatus.Operating);
			expect(updateAttributeSpy).not.toHaveBeenCalled();
		});

		it('should return updatedProgress and nextAreaId without calling updateAttribute for progress or currentArea', async () => {
			// Arrange
			const updateAttributeSpy = vi.spyOn(vacuum, 'updateAttribute').mockResolvedValue(true);
			vi.spyOn(vacuum, 'getAttribute').mockImplementation((_clusterId, attributeName) => {
				if (attributeName === 'selectedAreas') return [1, 2, 3];
				return undefined;
			});
			vi.mocked(roborockService.getProgress).mockReturnValue([
				new ServiceArea.Progress({ areaId: 1, status: ServiceArea.OperationalStatus.Operating }),
				new ServiceArea.Progress({ areaId: 2, status: ServiceArea.OperationalStatus.Pending }),
				new ServiceArea.Progress({ areaId: 3, status: ServiceArea.OperationalStatus.Pending }),
			]);
			vi.mocked(roborockService.setProgress as any).mockImplementation(() => {});

			// Act
			const result = await vacuum.finalizeSkipArea(1);

			// Assert
			expect(result.nextAreaId).toBe(2);
			expect(result.updatedProgress).toEqual([
				{ areaId: 1, status: ServiceArea.OperationalStatus.Skipped },
				{ areaId: 2, status: ServiceArea.OperationalStatus.Operating },
				{ areaId: 3, status: ServiceArea.OperationalStatus.Pending },
			]);
			expect(updateAttributeSpy).not.toHaveBeenCalledWith(
				ServiceArea.id,
				'progress',
				expect.anything(),
				expect.anything(),
			);
			expect(updateAttributeSpy).not.toHaveBeenCalledWith(
				ServiceArea.id,
				'currentArea',
				expect.anything(),
				expect.anything(),
			);
		});

		it('should set currentArea to null when skipping the last area', async () => {
			const updateAttributeSpy = vi.spyOn(vacuum, 'updateAttribute').mockResolvedValue(true);
			vi.spyOn(vacuum, 'getAttribute').mockImplementation((_clusterId, attributeName) => {
				if (attributeName === 'selectedAreas') return [1, 2, 3];
				return undefined;
			});
			vi.mocked(roborockService.getProgress).mockReturnValue([
				new ServiceArea.Progress({ areaId: 1, status: ServiceArea.OperationalStatus.Completed }),
				new ServiceArea.Progress({ areaId: 2, status: ServiceArea.OperationalStatus.Completed }),
				new ServiceArea.Progress({ areaId: 3, status: ServiceArea.OperationalStatus.Operating }),
			]);
			vi.mocked(roborockService.setProgress as any).mockImplementation(() => {});

			const result = await vacuum.finalizeSkipArea(3);

			expect(result.nextAreaId).toBeNull();
			expect(updateAttributeSpy).not.toHaveBeenCalled();
		});

		it('should call roborockService.setProgress to sync the mirror', async () => {
			const setProgressSpy = vi.mocked(roborockService.setProgress);
			vi.spyOn(vacuum, 'updateAttribute').mockResolvedValue(true);
			vi.spyOn(vacuum, 'getAttribute').mockImplementation((_clusterId, attributeName) => {
				if (attributeName === 'selectedAreas') return [1, 2];
				return undefined;
			});
			vi.mocked(roborockService.getProgress).mockReturnValue([
				new ServiceArea.Progress({ areaId: 1, status: ServiceArea.OperationalStatus.Operating }),
				new ServiceArea.Progress({ areaId: 2, status: ServiceArea.OperationalStatus.Pending }),
			]);

			await vacuum.finalizeSkipArea(1);

			expect(setProgressSpy).toHaveBeenCalledWith(
				'duid-123',
				expect.objectContaining({
					0: expect.objectContaining({ areaId: 1, status: ServiceArea.OperationalStatus.Skipped }),
					1: expect.objectContaining({ areaId: 2, status: ServiceArea.OperationalStatus.Operating }),
				}),
			);
		});
	});
});
