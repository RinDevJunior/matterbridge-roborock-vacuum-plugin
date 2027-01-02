import { PowerSource, RvcCleanMode, RvcOperationalState, RvcRunMode, ServiceArea } from 'matterbridge/matter/clusters';

import { WATCHDOG_THRESHOLD_MS } from '../../constants/index.js';
import type { RoborockMatterbridgePlatform } from '../../module.js';
import type { Device } from '../../roborockCommunication/models/index.js';
import { isV1Device } from '../../roborockCommunication/protocol/dispatcher/dispatcherFactory.js';
import { PLUGIN_VERSION } from '../../settings.js';
import { isSupportedDevice } from '../../share/helper.js';
import { getCleanModeName, getOperationalErrorName, getRunModeNameV2 } from '../../share/matterStateNames.js';
import type { RoborockVacuumCleaner } from '../../types/roborockVacuumCleaner.js';
import type { MissingReason, PageNotice, PageState } from './statusTexts.js';
import { describeState, describeVacuumError, formatAge, MISSING_TEXTS, PAGE_NOTICES, toWords } from './statusTexts.js';

export type Tone = 'ok' | 'normal' | 'warn' | 'bad';

export interface VacuumCard {
	name: string;
	productName?: string;
	model: string;
	state: string;
	stateTone: 'normal' | 'bad';
	detail?: string;
	battery: number | null;
	error?: string;
	connection: { label: string; tone: Tone };
	lastHeard: string;
	cleaningMode?: string;
	dock?: string;
	firmware?: string;
}

export interface MissingVacuum {
	name: string;
	model: string;
	reason: string;
}

export interface FloorRooms {
	name: string;
	current: boolean;
	rooms: { name: string; number: number | null }[];
}

export interface VacuumRooms {
	vacuum: string;
	floors: FloorRooms[];
}

export interface StatusSnapshot {
	state: PageState;
	summary: string;
	notice?: PageNotice;
	version: string;
	vacuums: VacuumCard[];
	missing: MissingVacuum[];
	rooms: VacuumRooms[];
}

export type StatusSources = Pick<
	RoborockMatterbridgePlatform,
	'registry' | 'discovery' | 'configManager' | 'state' | 'roborockService' | 'matterbridge' | 'log'
>;

/** Placeholder area the plugin creates when a vacuum reports no rooms. */
const NO_ROOM_AREA_NAME = 'Unknown - No Room';

/**
 * Builds the page data from what the plugin already holds; it never asks a vacuum or Roborock.
 * Every object lists its fields one by one, so that no secret can slip into the answer.
 */
export function buildStatusSnapshot(sources: StatusSources, now: number): StatusSnapshot {
	const state = readPageState(sources);
	const isStarting = state === 'starting';
	const robots = isStarting ? [] : [...sources.registry.robotsMap.values()];
	const vacuums = robots.map((robot) => buildCard(sources, robot, now));
	const notice = state === 'running' ? undefined : PAGE_NOTICES[state];

	return {
		state,
		summary: notice ? notice.title : summarize(vacuums),
		notice,
		version: PLUGIN_VERSION,
		vacuums,
		missing: isStarting ? [] : findMissing(sources),
		rooms: robots.map((robot) => buildRooms(sources, robot)),
	};
}

function readPageState({ state, configManager, discovery }: StatusSources): PageState {
	if (!state.isStartFinished) return 'starting';
	if (state.isStartupCompleted) return 'running';
	if (!configManager.validateConfig()) return 'noAccount';

	switch (discovery.problem) {
		case 'login':
			return 'loginFailed';
		case 'account':
			return 'accountFailed';
		case 'noVacuum':
			return 'noVacuum';
		case 'connection':
			return 'connectionFailed';
		default:
			return 'startFailed';
	}
}

function summarize(vacuums: VacuumCard[]): string {
	const count = vacuums.length;
	const total = count === 0 ? 'No vacuums' : `${count} ${count === 1 ? 'vacuum' : 'vacuums'}`;
	const troubled = vacuums.filter(
		(card) => card.error !== undefined || card.stateTone === 'bad' || card.connection.tone === 'bad',
	).length;

	if (troubled === 0) return total;
	return `${total}, ${troubled} ${troubled === 1 ? 'needs' : 'need'} attention`;
}

function buildCard(sources: StatusSources, robot: RoborockVacuumCleaner, now: number): VacuumCard {
	const { device, lastHeardAt } = robot;
	const silentAfterMs = Math.max(WATCHDOG_THRESHOLD_MS, 3 * sources.configManager.refreshInterval * 1000);
	const isSilent = lastHeardAt !== null && now - lastHeardAt > silentAfterMs;

	const card: VacuumCard = {
		name: device.name,
		productName: device.store?.homeData?.products?.find((p) => p.id === device.productId)?.name || undefined,
		model: device.specs.model,
		state: 'Waiting for the first status',
		stateTone: 'normal',
		battery: null,
		error: describeVacuumError(robot.lastVacuumErrorCode, isV1Device(device.pv, device.specs.model)),
		connection: describeConnection(sources, device, lastHeardAt, isSilent),
		lastHeard: lastHeardAt === null ? 'Not yet' : formatAge(now - lastHeardAt),
		firmware: device.fv || undefined,
	};

	// Reading an attribute of an endpoint that is not active logs an error
	if (!robot.lifecycle.isReady || robot.lastUpdateAt === null) return card;

	// No logger is passed to getAttribute: every read would be logged
	const operationalState = robot.getAttribute(
		RvcOperationalState.id,
		'operationalState',
	) as RvcOperationalState.OperationalState;
	const runMode = robot.getAttribute(RvcRunMode.id, 'currentMode') as number;
	const batteryHalfPercent: unknown = robot.getAttribute(PowerSource.id, 'batPercentRemaining');
	const isRunning = operationalState === RvcOperationalState.OperationalState.Running;

	card.state = describeState(operationalState, getRunModeNameV2(runMode));
	card.stateTone = operationalState === RvcOperationalState.OperationalState.Error ? 'bad' : 'normal';
	card.battery = typeof batteryHalfPercent === 'number' ? Math.round(batteryHalfPercent / 2) : null;

	if (isSilent) {
		card.detail = 'Last known status';
	} else if (isRunning) {
		card.detail = describeProgress(sources, robot);
	}

	if (robot.cleanModeSetting) {
		const cleanMode = getCleanModeName(robot.getAttribute(RvcCleanMode.id, 'currentMode') as number);
		if (cleanMode !== 'Not found') card.cleaningMode = cleanMode;
	}

	if (robot.dockStationStatus && !isRunning) {
		const dockError = robot.dockStationStatus.getMatterOperationalError();
		card.dock =
			dockError === RvcOperationalState.ErrorState.NoError
				? 'No problems'
				: toWords(getOperationalErrorName(dockError));
	}

	return card;
}

function describeConnection(
	sources: StatusSources,
	device: Device,
	lastHeardAt: number | null,
	isSilent: boolean,
): VacuumCard['connection'] {
	if (isSilent) return { label: 'No answer', tone: 'bad' };
	if (lastHeardAt === null) return { label: 'No answer yet', tone: 'warn' };

	switch (sources.roborockService?.getConnectionRoute(device.duid)) {
		case 'local':
			return { label: 'Local network', tone: 'ok' };
		case 'cloud':
			return { label: 'Roborock cloud', tone: 'normal' };
		default:
			return { label: 'Not connected', tone: 'bad' };
	}
}

function describeProgress(sources: StatusSources, robot: RoborockVacuumCleaner): string | undefined {
	const { duid } = robot.device;
	const currentArea = robot.getAttribute(ServiceArea.id, 'currentArea') as number | null | undefined;
	const room = sources.roborockService?.getSupportedAreas(duid).find((area) => area.areaId === currentArea)?.areaInfo
		.locationInfo?.locationName;
	const progress = sources.roborockService?.getProgress(duid) ?? [];

	const parts: string[] = [];
	if (room) parts.push(`In the ${room}`);
	if (progress.length > 1) {
		const done = progress.filter((row) => row.status === ServiceArea.OperationalStatus.Completed).length;
		parts.push(`${done} of ${progress.length} rooms done`);
	}

	return parts.length > 0 ? parts.join(', ') : undefined;
}

function buildRooms({ roborockService }: StatusSources, robot: RoborockVacuumCleaner): VacuumRooms {
	const { duid, name } = robot.device;
	const maps = roborockService?.getSupportedMaps(duid) ?? [];
	const areas = (roborockService?.getSupportedAreas(duid) ?? []).filter(
		(area) => area.areaInfo.locationInfo?.locationName !== NO_ROOM_AREA_NAME,
	);
	const indexMap = roborockService?.getSupportedAreasIndexMap(duid);
	const mapIds = new Set([...maps.map((map) => map.mapId), ...areas.map((area) => area.mapId)]);

	const floors = [...mapIds].map((mapId) => ({
		name: maps.find((map) => map.mapId === mapId)?.name || 'Rooms',
		current: mapId === robot.homeInFo.activeMapId,
		rooms: areas
			.filter((area) => area.mapId === mapId)
			.map((area) => ({
				name: area.areaInfo.locationInfo?.locationName ?? 'Unnamed room',
				number: indexMap?.getRoomId(area.areaId) ?? null,
			})),
	}));

	return { vacuum: name, floors: floors.filter((floor) => floor.rooms.length > 0) };
}

function findMissing({ discovery, registry, configManager }: StatusSources): MissingVacuum[] {
	return discovery.devices
		.filter((device) => !registry.robotsMap.has(device.duid))
		.map((device) => {
			const model: string = device.specs.model ?? '';
			let reason: MissingReason = 'notAdded';
			if (!isSupportedDevice(model)) {
				reason = 'notSupported';
			} else if (!configManager.isDeviceAllowed({ duid: device.duid, serialNumber: device.sn })) {
				reason = 'notSelected';
			} else if (
				registry.hasDevices() &&
				registry.getDevice(device.duid) === undefined &&
				!configManager.isServerModeEnabled
			) {
				reason = 'onlyOneVacuum';
			}
			return { name: device.name, model, reason: MISSING_TEXTS[reason] };
		});
}
