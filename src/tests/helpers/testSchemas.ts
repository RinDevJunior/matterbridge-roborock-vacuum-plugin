import type { RoborockPluginPlatformConfig } from '../../model/RoborockPluginPlatformConfig.js';
import {
	type ConfigMigrationStep,
	moveGatedSwitches,
	moveSettings,
	type SettingMove,
	type SettingsMirror,
} from '../../platform/configMigration.js';
import { asType } from './testUtils.js';

/*
 * Hand-written test layouts for config versions 1, 2 and 3. These do NOT read the real *.schema.json files.
 * Version 3 is made up for these tests: it renames timing.interval and moves ui.title to devices.title.
 */

export interface TestSchema {
	type: 'object' | 'array' | 'string' | 'integer' | 'boolean';
	properties?: Record<string, TestSchema>;
	required?: readonly string[];
	items?: TestSchema;
}

type Json = Record<string, unknown>;

function matchesType(value: unknown, type: TestSchema['type']): boolean {
	switch (type) {
		case 'object':
			return typeof value === 'object' && value !== null && !Array.isArray(value);
		case 'array':
			return Array.isArray(value);
		case 'string':
			return typeof value === 'string';
		case 'integer':
			return Number.isInteger(value);
		case 'boolean':
			return typeof value === 'boolean';
	}
}

/** Returns one message per error. Extra keys are allowed, because old values stay after an upgrade. */
export function validateAgainstSchema(value: unknown, schema: TestSchema, path = ''): string[] {
	const where = path || '$';
	if (!matchesType(value, schema.type)) return [`${where}: expected ${schema.type}`];
	if (Array.isArray(value) && schema.items) {
		const itemSchema = schema.items;
		return value.flatMap((item: unknown, index: number) =>
			validateAgainstSchema(item, itemSchema, `${where}[${index}]`),
		);
	}
	if (schema.type === 'object' && typeof value === 'object' && value !== null) {
		const record = asType<Json>(value);
		const missing = (schema.required ?? [])
			.filter((key) => record[key] === undefined)
			.map((key) => `${where}.${key}: missing`);
		const nested = Object.entries(schema.properties ?? {}).flatMap(([key, child]) =>
			record[key] === undefined ? [] : validateAgainstSchema(record[key], child, `${where}.${key}`),
		);
		return [...missing, ...nested];
	}
	return [];
}

const TEXT: TestSchema = { type: 'string' };
const SWITCH: TestSchema = { type: 'boolean' };
const INTEGER: TestSchema = { type: 'integer' };
const LIST: TestSchema = { type: 'array', items: TEXT };

/** An object whose listed properties are all required. */
function objectOf(properties: Record<string, TestSchema>): TestSchema {
	return { type: 'object', required: Object.keys(properties), properties };
}

export const SCHEMA_V1: TestSchema = objectOf({
	general: objectOf({ title: TEXT, list: LIST, interval: INTEGER }),
	features: objectOf({
		enabled: SWITCH,
		settings: objectOf({ alerts: SWITCH, maps: SWITCH, secret: TEXT, note: TEXT }),
	}),
});

export const SCHEMA_V2: TestSchema = objectOf({
	devices: objectOf({ list: LIST }),
	ui: objectOf({ title: TEXT }),
	timing: objectOf({ interval: INTEGER }),
	toggles: objectOf({ alerts: SWITCH, maps: SWITCH }),
	mail: objectOf({ secret: TEXT, note: TEXT }),
});

export const SCHEMA_V3: TestSchema = objectOf({
	devices: objectOf({ list: LIST, title: TEXT }),
	timing: objectOf({ intervalSeconds: INTEGER }),
	toggles: objectOf({ alerts: SWITCH, maps: SWITCH }),
	mail: objectOf({ secret: TEXT, note: TEXT }),
});

/** A v1 config as the old layout stored it. */
export function buildV1Config(): RoborockPluginPlatformConfig {
	return asType<RoborockPluginPlatformConfig>({
		name: 'test-plugin',
		type: 'DynamicPlatform',
		configVersion: 1,
		general: { title: 'Home', list: ['a', 'b'], interval: 30 },
		features: { enabled: true, settings: { alerts: true, maps: false, secret: 'pw', note: 'hello' } },
	});
}

const V2_GATED_MOVES: readonly SettingMove[] = [
	['features.settings.alerts', 'toggles.alerts'],
	['features.settings.maps', 'toggles.maps'],
];

const V2_PLAIN_MOVES: readonly SettingMove[] = [
	['general.title', 'ui.title'],
	['general.list', 'devices.list'],
	['general.interval', 'timing.interval'],
	['features.settings.secret', 'mail.secret'],
	['features.settings.note', 'mail.note'],
];

const V3_MOVES: readonly SettingMove[] = [
	['timing.interval', 'timing.intervalSeconds'],
	['ui.title', 'devices.title'],
];

const NO_CHANGE_RESULT = { configChanged: false, clearLogin: false, clearStorage: false };

/** Version 1 is the first step: nothing to move. */
export const noopStep: ConfigMigrationStep = () => NO_CHANGE_RESULT;

/** Version 2: switches are gated by the master switch, then the plain values move. */
export const toV2: ConfigMigrationStep = (config, log) => {
	const gated = moveGatedSwitches('features.enabled', V2_GATED_MOVES)(config, log);
	const plain = moveSettings(V2_PLAIN_MOVES)(config, log);
	return { configChanged: gated.configChanged || plain.configChanged, clearLogin: false, clearStorage: false };
};

/** Version 3: the renamed interval and the moved title. */
export const toV3: ConfigMigrationStep = moveSettings(V3_MOVES);

/** A version 3 step with no moves, used when v3 has no change from v2. */
export const toV3Unchanged: ConfigMigrationStep = moveSettings([]);

/** Reverse of toV2 for the v2 layout. */
export const MIRROR_V2: SettingsMirror = {
	moves: V2_PLAIN_MOVES,
	gated: { masterPath: 'features.enabled', moves: V2_GATED_MOVES },
};

/** Reverse of toV3 for the v3 layout. */
export const MIRROR_V3: SettingsMirror = { moves: V3_MOVES };

/** Reads a dotted path. Returns undefined when a part is missing. */
export function valueAt(config: object, path: string): unknown {
	return path
		.split('.')
		.reduce<unknown>(
			(node, key) => (typeof node === 'object' && node !== null ? Reflect.get(node, key) : undefined),
			config,
		);
}

/** Returns the object that holds the last key of a dotted path. */
function parentOf(config: object, keys: readonly string[]): Json {
	return asType<Json>(keys.length > 0 ? valueAt(config, keys.join('.')) : config);
}

/** Writes a dotted path whose parent already exists. */
export function setValueAt(config: object, path: string, value: unknown): void {
	const keys = path.split('.');
	const last = keys.pop() as string;
	Reflect.set(parentOf(config, keys), last, value);
}

/** Removes a dotted path whose parent already exists. */
export function deleteValueAt(config: object, path: string): void {
	const keys = path.split('.');
	const last = keys.pop() as string;
	Reflect.deleteProperty(parentOf(config, keys), last);
}
