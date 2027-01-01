import type { MatterbridgeDynamicPlatform } from 'matterbridge';
import type { AnsiLogger } from 'matterbridge/logger';

import { DeviceModel } from '../roborockCommunication/models/deviceModel.js';
import type { Device } from '../roborockCommunication/models/index.js';
import { isSupportedDevice } from '../share/helper.js';
import type { PlatformSchema } from './schemaWatcher.js';

export type PickerVacuum = Pick<Device, 'duid' | 'sn' | 'name' | 'specs'>;

type JsonObject = Record<string, unknown>;

interface PickerOption {
	const: string;
	title: string;
}

function isRecord(value: unknown): value is JsonObject {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const SCHEMA_TRIES = 3;

function messageOf(error: unknown): string {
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

/** Turns the shipped "no vacuums known" schema into a tick-box list of vacuum names. Never mutates `schema`. */
export function buildVacuumPickerSchema(
	schema: PlatformSchema,
	vacuums: readonly PickerVacuum[],
	savedEntries: readonly string[],
): PlatformSchema {
	const supported = vacuums.filter((vacuum) => isSupportedDevice(vacuum.specs.model));
	if (supported.length === 0) return schema;

	const next = structuredClone(schema);
	const properties = next.properties;
	const devices = isRecord(properties) ? properties.devices : undefined;
	const devicesProperties = isRecord(devices) ? devices.properties : undefined;
	const whiteList = isRecord(devicesProperties) ? devicesProperties.whiteList : undefined;
	if (!isRecord(devices) || !isRecord(whiteList)) return schema;

	const saved = [...new Set(savedEntries)];
	const labels = buildLabels(supported);
	const options: PickerOption[] = [];
	const used = new Set<string>();
	const addOption = (value: string, title: string): void => {
		if (used.has(value)) return;
		used.add(value);
		options.push({ const: value, title });
	};

	supported.forEach((vacuum, index) => {
		const label = labels[index];
		const key = vacuum.sn || vacuum.duid;
		const matches = saved.filter((entry) => entry !== '' && (entry === vacuum.sn || entry === vacuum.duid));
		const value = matches.includes(key) ? key : (matches[0] ?? key);
		addOption(value, label);
		for (const match of matches) {
			if (match !== value) addOption(match, `${label} (old duplicate entry)`);
		}
	});

	let unknownCount = 0;
	for (const entry of saved) {
		if (used.has(entry)) continue;
		if (entry === '') {
			addOption(entry, 'Empty entry (untick to remove)');
			continue;
		}
		const known = vacuums.find((vacuum) => entry === vacuum.sn || entry === vacuum.duid);
		if (known) {
			addOption(entry, `${baseName(known)} (not supported)`);
			continue;
		}
		unknownCount += 1;
		addOption(entry, `Unknown vacuum ${unknownCount} (not in your account)`);
	}

	whiteList.items = { type: 'string', oneOf: options };
	delete whiteList['ui:widget'];
	delete whiteList.selectFrom;
	delete devices.description;
	return next;
}

/** Fetches the current schema, applies the vacuum list and publishes it. Never rejects. */
export async function publishVacuumPicker(
	platform: Pick<MatterbridgeDynamicPlatform, 'getSchema' | 'setSchema'>,
	vacuums: readonly PickerVacuum[],
	savedEntries: readonly string[],
	log: AnsiLogger,
): Promise<void> {
	if (!vacuums.some((vacuum) => isSupportedDevice(vacuum.specs.model))) return;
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
	if (!schema) {
		log.warn(`Could not update the vacuum list on the settings page: ${reason}`);
		return;
	}

	try {
		const next = buildVacuumPickerSchema(schema, vacuums, savedEntries);
		if (next !== schema) platform.setSchema(next);
	} catch (error) {
		log.warn(`Could not update the vacuum list on the settings page: ${messageOf(error)}`);
	}
}
