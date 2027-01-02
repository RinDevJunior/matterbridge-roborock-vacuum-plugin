import type { MatterbridgeDynamicPlatform } from 'matterbridge';
import type { AnsiLogger } from 'matterbridge/logger';

import type { RoborockPluginPlatformConfig } from '../model/RoborockPluginPlatformConfig.js';
import { DeviceModel } from '../roborockCommunication/models/deviceModel.js';
import type { Device } from '../roborockCommunication/models/index.js';
import { isQ10Device, isV1Device } from '../roborockCommunication/protocol/dispatcher/dispatcherFactory.js';
import { isCleaningRunPersistenceSupported } from '../share/cleaningRunSnapshot.js';
import { isSupportedDevice } from '../share/helper.js';
import type { PlatformSchema } from './schemaWatcher.js';

export type PickerVacuum = Pick<Device, 'duid' | 'sn' | 'name' | 'specs' | 'pv'>;
export type PickerSettings = Partial<Pick<RoborockPluginPlatformConfig, 'homeApp' | 'advanced' | 'deviceNaming'>>;

type JsonObject = Record<string, unknown>;

interface PickerOption {
	const: string;
	title: string;
}

interface OptionList {
	options: PickerOption[];
	add: (value: string, title: string) => void;
	has: (value: string) => boolean;
}

interface ModelSetting {
	readonly section: 'homeApp' | 'advanced';
	readonly key: string;
	readonly worksWith: (vacuum: PickerVacuum) => boolean;
}

export function isRecord(value: unknown): value is JsonObject {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const SCHEMA_TRIES = 3;

export function messageOf(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

function modelLabel(model: string): string {
	const entry = Object.entries(DeviceModel).find(([, value]) => value === model);
	return entry ? entry[0].replaceAll('_', ' ') : (model.split('.').pop() ?? model);
}

function baseName(vacuum: { readonly name?: string | null }): string {
	return vacuum.name?.trim() || 'Vacuum';
}

function countBy(values: readonly string[]): Map<string, number> {
	const counts = new Map<string, number>();
	for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
	return counts;
}

function buildLabels(supported: readonly PickerVacuum[]): string[] {
	const bases = supported.map(baseName);
	const baseCounts = countBy(bases);
	const labels = supported.map((vacuum, index) => {
		const base = bases[index];
		return (baseCounts.get(base) ?? 0) > 1 ? `${base} (${modelLabel(vacuum.specs.model)})` : base;
	});

	const labelCounts = countBy(labels);
	const numbering = new Map<string, number>();
	return labels.map((label) => {
		if ((labelCounts.get(label) ?? 0) < 2) return label;
		const number = (numbering.get(label) ?? 0) + 1;
		numbering.set(label, number);
		return `${label} #${number}`;
	});
}

function createOptionList(): OptionList {
	const options: PickerOption[] = [];
	const used = new Set<string>();
	return {
		options,
		add: (value, title) => {
			if (used.has(value)) return;
			used.add(value);
			options.push({ const: value, title });
		},
		has: (value) => used.has(value),
	};
}

export function findRecord(root: unknown, path: readonly string[]): JsonObject | undefined {
	let current: unknown = root;
	for (const step of path) {
		if (!isRecord(current)) return undefined;
		current = current[step];
	}
	return isRecord(current) ? current : undefined;
}

function addLeftoverOptions(
	list: OptionList,
	saved: readonly string[],
	vacuums: readonly PickerVacuum[],
	emptyTitle: string,
	knownTitle: (vacuum: PickerVacuum) => string,
): void {
	let unknownCount = 0;
	for (const entry of saved) {
		if (list.has(entry)) continue;
		if (entry === '') {
			list.add(entry, emptyTitle);
			continue;
		}
		const known = vacuums.find((vacuum) => entry === vacuum.sn || entry === vacuum.duid);
		if (known) {
			list.add(entry, knownTitle(known));
			continue;
		}
		unknownCount += 1;
		list.add(entry, `Unknown vacuum ${unknownCount} (not in your account)`);
	}
}

function readSavedSerials(settings: PickerSettings): string[] {
	const rows: unknown = settings.deviceNaming?.deviceProductNames;
	if (!Array.isArray(rows)) return [];
	const serials: string[] = [];
	for (const row of rows) {
		if (isRecord(row) && typeof row.serialNumber === 'string') serials.push(row.serialNumber);
	}
	return serials;
}

function applyNamePicker(
	next: PlatformSchema,
	supported: readonly PickerVacuum[],
	labels: readonly string[],
	vacuums: readonly PickerVacuum[],
	savedSerials: readonly string[],
): void {
	const rowProperties = findRecord(next.properties, [
		'deviceNaming',
		'dependencies',
		'overrideMatterConfiguration',
		'then',
		'properties',
		'deviceProductNames',
		'items',
		'properties',
	]);
	if (!rowProperties) return;

	const list = createOptionList();
	supported.forEach((vacuum, index) => list.add(vacuum.sn || vacuum.duid, labels[index]));
	const knownTitle = (vacuum: PickerVacuum): string => {
		const index = supported.indexOf(vacuum);
		return index >= 0 ? `${labels[index]} (old entry by device ID, not used)` : `${baseName(vacuum)} (not supported)`;
	};
	addLeftoverOptions(list, savedSerials, vacuums, 'Empty entry (pick a vacuum)', knownTitle);

	rowProperties.serialNumber = {
		type: 'string',
		title: 'Vacuum',
		description: 'Pick the vacuum this model name is for.',
		oneOf: list.options,
	};
}

const worksWithV1OrQ10 = (vacuum: PickerVacuum): boolean =>
	isV1Device(vacuum.pv, vacuum.specs.model) || isQ10Device(vacuum.pv, vacuum.specs.model);

const MODEL_SETTINGS: readonly ModelSetting[] = [
	{ section: 'homeApp', key: 'enableFilterMonitoring', worksWith: worksWithV1OrQ10 },
	{ section: 'advanced', key: 'enableEstimatedEndTime', worksWith: worksWithV1OrQ10 },
	{
		section: 'advanced',
		key: 'enablePersistCleaningState',
		worksWith: (vacuum) => isCleaningRunPersistenceSupported(vacuum.pv),
	},
];

function hideUnusedSettings(next: PlatformSchema, supported: readonly PickerVacuum[], settings: PickerSettings): void {
	for (const { section, key, worksWith } of MODEL_SETTINGS) {
		const values: unknown = settings[section];
		if (isRecord(values) && Boolean(values[key])) continue;
		if (!supported.every((vacuum) => Boolean(vacuum.pv) && !worksWith(vacuum))) continue;
		const properties = findRecord(next.properties, [section, 'properties']);
		if (properties) Reflect.deleteProperty(properties, key);
	}
}

/** Turns the shipped "no vacuums known" schema into a tick-box list of vacuum names. Never mutates `schema`. */
export function buildVacuumPickerSchema(
	schema: PlatformSchema,
	vacuums: readonly PickerVacuum[],
	savedEntries: readonly string[],
	settings?: PickerSettings,
): PlatformSchema {
	const supported = vacuums.filter((vacuum) => isSupportedDevice(vacuum.specs.model));
	if (supported.length === 0) return schema;

	const next = structuredClone(schema);
	const devices = findRecord(next.properties, ['devices']);
	const whiteList = findRecord(devices, ['properties', 'whiteList']);
	if (!devices || !whiteList) return schema;

	const saved = [...new Set(savedEntries)];
	const labels = buildLabels(supported);
	const list = createOptionList();

	supported.forEach((vacuum, index) => {
		const label = labels[index];
		const key = vacuum.sn || vacuum.duid;
		const matches = saved.filter((entry) => entry !== '' && (entry === vacuum.sn || entry === vacuum.duid));
		const value = matches.includes(key) ? key : (matches[0] ?? key);
		list.add(value, label);
		for (const match of matches) {
			if (match !== value) list.add(match, `${label} (old duplicate entry)`);
		}
	});
	addLeftoverOptions(
		list,
		saved,
		vacuums,
		'Empty entry (untick to remove)',
		(vacuum) => `${baseName(vacuum)} (not supported)`,
	);

	whiteList.items = { type: 'string', enum: list.options.map((option) => option.const) };
	whiteList['ui:enumNames'] = list.options.map((option) => option.title);
	delete whiteList['ui:widget'];
	delete whiteList.selectFrom;
	delete devices.description;

	if (settings) {
		applyNamePicker(next, supported, labels, vacuums, readSavedSerials(settings));
		hideUnusedSettings(next, supported, settings);
	}
	return next;
}

/** Reads the current schema, trying a few times. */
export async function fetchSchema(
	platform: Pick<MatterbridgeDynamicPlatform, 'getSchema'>,
): Promise<{ schema: PlatformSchema | undefined; reason: string }> {
	let schema: PlatformSchema | undefined;
	let reason = 'no schema returned';
	let tries = 0;
	while (!schema && tries < SCHEMA_TRIES) {
		tries += 1;
		try {
			schema = await platform.getSchema();
		} catch (error) {
			reason = messageOf(error);
		}
	}
	return { schema, reason };
}

/** Fetches the current schema, applies the vacuum list and publishes it. Never rejects. */
export async function publishVacuumPicker(
	platform: Pick<MatterbridgeDynamicPlatform, 'getSchema' | 'setSchema'>,
	vacuums: readonly PickerVacuum[],
	savedEntries: readonly string[],
	log: AnsiLogger,
	settings?: PickerSettings,
): Promise<void> {
	if (!vacuums.some((vacuum) => isSupportedDevice(vacuum.specs.model))) return;
	const { schema, reason } = await fetchSchema(platform);
	if (!schema) {
		log.warn(`Could not update the vacuum list on the settings page: ${reason}`);
		return;
	}

	try {
		const next = buildVacuumPickerSchema(schema, vacuums, savedEntries, settings);
		if (next !== schema) platform.setSchema(next);
	} catch (error) {
		log.warn(`Could not update the vacuum list on the settings page: ${messageOf(error)}`);
	}
}
