import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * Locks the schema's property paths and types. A failure means saved values may need a new migration step.
 * The walker follows properties, items, dependencies (then/else), allOf (then/else) and $ref. It skips `if` blocks.
 */

interface SchemaBranch {
	properties?: Record<string, SchemaNode>;
	dependencies?: Record<string, SchemaBranch>;
	allOf?: SchemaBranch[];
	then?: SchemaBranch;
	else?: SchemaBranch;
	items?: SchemaNode;
}

interface SchemaNode extends SchemaBranch {
	type?: string;
	$ref?: string;
}

interface RootSchema extends SchemaBranch {
	$defs: Record<string, SchemaNode>;
}

interface WalkContext {
	defs: Record<string, SchemaNode>;
	shape: Map<string, Set<string>>;
}

const SCHEMA_CHANGED_MESSAGE =
	'Schema shape changed. Add a new step to CONFIG_MIGRATIONS (never edit old ones) if saved values must move, then update this list.';

const EXPECTED_SHAPE: readonly string[] = [
	'name: string',
	'type: string',
	'configVersion: integer',
	'authentication: object',
	'authentication.username: string',
	'authentication.region: string',
	'authentication.authenticationMethod: string',
	'authentication.password: string',
	'authentication.reLogin: boolean',
	'authentication.sendVerificationCode: boolean',
	'authentication.verifyCode: boolean',
	'devices: object',
	'devices.whiteList: array',
	'devices.whiteList[]: string',
	'devices.enableServerMode: boolean',
	'homeApp: object',
	'homeApp.showRoutinesAsRoom: boolean',
	'homeApp.enableMultipleMap: boolean',
	'homeApp.useVacationModeToSendVacuumToDock: boolean',
	'homeApp.includeVacuumErrorStatus: boolean',
	'homeApp.includeDockStationStatus: boolean',
	'homeApp.enableFilterMonitoring: boolean',
	'cleanModes: object',
	'cleanModes.forceRunAtDefault: boolean',
	'cleanModes.enableCleanModeMapping: boolean',
	'cleanModes.vacuuming: object',
	'cleanModes.vacuuming.fanMode: string',
	'cleanModes.vacuuming.mopRouteMode: string',
	'cleanModes.mopping: object',
	'cleanModes.mopping.waterFlowMode: string',
	'cleanModes.mopping.mopRouteMode: string',
	'cleanModes.mopping.distanceOff: number',
	'cleanModes.vacmop: object',
	'cleanModes.vacmop.fanMode: string',
	'cleanModes.vacmop.waterFlowMode: string',
	'cleanModes.vacmop.mopRouteMode: string',
	'cleanModes.vacmop.distanceOff: number',
	'deviceNaming: object',
	'deviceNaming.overrideMatterConfiguration: boolean',
	'deviceNaming.matterProductName: string',
	'deviceNaming.matterVendorName: string',
	'deviceNaming.matterVendorId: integer',
	'deviceNaming.matterProductId: integer',
	'deviceNaming.deviceProductNames: array',
	'deviceNaming.deviceProductNames[]: object',
	'deviceNaming.deviceProductNames[].serialNumber: string',
	'deviceNaming.deviceProductNames[].productName: string',
	'email: object',
	'email.enableEmailNotification: boolean',
	'email.smtpProvider: string',
	'email.recipient: string',
	'email.smtpHost: string',
	'email.smtpPort: integer',
	'email.smtpSecure: boolean',
	'email.smtpUser: string',
	'email.smtpPassword: string',
	'email.sendTestEmail: boolean',
	'advanced: object',
	'advanced.refreshInterval: number',
	'advanced.enableLiveMapUpdates: boolean',
	'advanced.enableReachability: boolean',
	'advanced.reachabilityDelaySeconds: integer',
	'advanced.enableEstimatedEndTime: boolean',
	'advanced.enablePersistCleaningState: boolean',
	'troubleshooting: object',
	'troubleshooting.debug: boolean',
	'troubleshooting.sanitizeSensitiveLogs: boolean',
	'troubleshooting.unregisterOnShutdown: boolean',
	'troubleshooting.clearStorage: boolean',
];

function addType(ctx: WalkContext, shapePath: string, type: string): void {
	const types = ctx.shape.get(shapePath) ?? new Set<string>();
	types.add(type);
	ctx.shape.set(shapePath, types);
}

function walkNode(node: SchemaNode, shapePath: string, ctx: WalkContext): void {
	const refName = node.$ref?.replace('#/$defs/', '');
	const target: SchemaNode = refName !== undefined ? (ctx.defs[refName] ?? {}) : node;
	if (shapePath !== '' && target.type !== undefined) {
		addType(ctx, shapePath, target.type);
	}
	walkChildren(target, shapePath, ctx);
}

function walkChildren(node: SchemaBranch, shapePath: string, ctx: WalkContext): void {
	for (const [key, child] of Object.entries(node.properties ?? {})) {
		walkNode(child, shapePath === '' ? key : `${shapePath}.${key}`, ctx);
	}
	if (node.items !== undefined) {
		walkNode(node.items, `${shapePath}[]`, ctx);
	}
	for (const dependency of Object.values(node.dependencies ?? {})) {
		walkBranch(dependency, shapePath, ctx);
	}
	for (const entry of node.allOf ?? []) {
		walkBranch(entry, shapePath, ctx);
	}
}

/** A conditional branch (then/else) adds no type of its own. Its `if` is never read. */
function walkBranch(branch: SchemaBranch, shapePath: string, ctx: WalkContext): void {
	walkChildren(branch, shapePath, ctx);
	if (branch.then !== undefined) {
		walkBranch(branch.then, shapePath, ctx);
	}
	if (branch.else !== undefined) {
		walkBranch(branch.else, shapePath, ctx);
	}
}

/** Returns sorted `path: type` lines. Repeated declarations of one path are merged. */
function describeSchemaShape(schema: RootSchema): string[] {
	const ctx: WalkContext = { defs: schema.$defs, shape: new Map<string, Set<string>>() };
	walkChildren(schema, '', ctx);
	return [...ctx.shape.entries()].map(([shapePath, types]) => `${shapePath}: ${[...types].sort().join(' | ')}`).sort();
}

function readSchema(): RootSchema {
	const raw = fs.readFileSync(path.join(process.cwd(), 'matterbridge-roborock-vacuum-plugin.schema.json'), 'utf8');
	return JSON.parse(raw) as RootSchema;
}

describe('schema shape lock', () => {
	it('should match the locked list of property paths and types', () => {
		// Arrange
		const schema = readSchema();
		// Act
		const actual = describeSchemaShape(schema);
		// Assert
		expect(actual, SCHEMA_CHANGED_MESSAGE).toEqual([...EXPECTED_SHAPE].sort());
	});

	it('should detect a renamed property', () => {
		// Arrange
		const schema = structuredClone(readSchema());
		const devices = schema.properties?.['devices'];
		const enableServerMode = devices?.properties?.['enableServerMode'];
		if (devices?.properties === undefined || enableServerMode === undefined) {
			throw new Error('devices.enableServerMode is missing from the schema');
		}
		devices.properties['enableServerModeRenamed'] = enableServerMode;
		delete devices.properties['enableServerMode'];
		// Act
		const actual = describeSchemaShape(schema);
		// Assert
		expect(actual).not.toEqual([...EXPECTED_SHAPE].sort());
		expect(actual).toContain('devices.enableServerModeRenamed: boolean');
		expect(actual).not.toContain('devices.enableServerMode: boolean');
	});

	it('should detect a changed property type', () => {
		// Arrange
		const schema = structuredClone(readSchema());
		const refreshInterval = schema.properties?.['advanced']?.properties?.['refreshInterval'];
		if (refreshInterval === undefined) {
			throw new Error('advanced.refreshInterval is missing from the schema');
		}
		refreshInterval.type = 'integer';
		// Act
		const actual = describeSchemaShape(schema);
		// Assert
		expect(actual).not.toEqual([...EXPECTED_SHAPE].sort());
		expect(actual).toContain('advanced.refreshInterval: integer');
		expect(actual).not.toContain('advanced.refreshInterval: number');
	});
});
