import fs from 'node:fs';
import path from 'node:path';

import { beforeAll, describe, expect, it } from 'vitest';

import { DEFAULT_SMTP_PORT, SMTP_PROVIDER_PRESETS } from '../../constants/index.js';
import {
	createDefaultCleanModeSettings,
	type RoborockPluginPlatformConfig,
} from '../../model/RoborockPluginPlatformConfig.js';
import { runConfigMigrations } from '../../platform/configMigration.js';
import { asType, createMockLogger } from '../helpers/testUtils.js';

interface ValidationField {
	type?: string;
	title?: string;
	description?: string;
	format?: string;
	minimum?: number;
	maximum?: number;
	default?: unknown;
	enum?: unknown[];
	oneOf?: { const: string; title: string }[];
	buttonText?: string;
	buttonClose?: boolean;
	buttonSave?: boolean;
	'ui:widget'?: string;
	required?: string[];
	properties?: Record<string, ValidationField>;
	dependencies?: Record<string, ValidationDependency>;
	'ui:order'?: string[];
	if?: { required?: string[] };
	then?: ValidationField;
}

interface ValidationDependency {
	then?: ValidationField;
	else?: ValidationDependency;
}

interface SchemaShape {
	title: string;
	properties: Record<string, ValidationField>;
	$defs: Record<string, ValidationField>;
}

const MIGRATED_SECTIONS = ['devices', 'homeApp', 'cleanModes', 'deviceNaming', 'email', 'advanced', 'troubleshooting'];

/** Walks a schema node and returns the paths of every `default` keyword found under it. */
function collectDefaultPaths(node: unknown, prefix: string, out: string[] = []): string[] {
	if (typeof node !== 'object' || node === null) {
		return out;
	}
	for (const [key, value] of Object.entries(node)) {
		if (key === 'default') {
			out.push(prefix);
			continue;
		}
		collectDefaultPaths(value, prefix ? `${prefix}.${key}` : key, out);
	}
	return out;
}

/** Collects every property name declared anywhere under a schema node (direct, conditional and nested). */
function collectPropertyNames(node: unknown, out = new Set<string>()): Set<string> {
	if (typeof node !== 'object' || node === null) {
		return out;
	}
	for (const [key, value] of Object.entries(node)) {
		if (key === 'properties' && typeof value === 'object' && value !== null) {
			for (const name of Object.keys(value)) {
				out.add(name);
			}
		}
		collectPropertyNames(value, out);
	}
	return out;
}

/** Collects every key at every depth of a sample config section. */
function collectSampleKeys(node: unknown, out: string[] = []): string[] {
	if (typeof node !== 'object' || node === null || Array.isArray(node)) {
		return out;
	}
	for (const [key, value] of Object.entries(node)) {
		out.push(key);
		collectSampleKeys(value, out);
	}
	return out;
}

function readSampleConfig(): RoborockPluginPlatformConfig {
	const raw = fs.readFileSync(path.join(process.cwd(), 'matterbridge-roborock-vacuum-plugin.config.json'), 'utf8');
	return asType<RoborockPluginPlatformConfig>(JSON.parse(raw));
}

describe('settings validation schema', () => {
	let rawSchema: string;
	let schema: SchemaShape;

	beforeAll(() => {
		rawSchema = fs.readFileSync(path.join(process.cwd(), 'matterbridge-roborock-vacuum-plugin.schema.json'), 'utf8');
		schema = JSON.parse(rawSchema) as SchemaShape;
	});

	/** Returns the properties that appear only when `dependencyKey` is set (its `then` branch). */
	function conditionalProps(sectionKey: string, dependencyKey: string): Record<string, ValidationField> {
		return schema.properties[sectionKey]?.dependencies?.[dependencyKey]?.then?.properties ?? {};
	}

	function getField(sectionKey: string, dependencyKey: string, key: string): ValidationField {
		const field = conditionalProps(sectionKey, dependencyKey)[key];
		if (!field) {
			throw new Error(`Missing ${sectionKey}.${key} under ${dependencyKey}`);
		}
		return field;
	}

	/** Returns the properties that appear only when `dependencyKey` is set and the provider is not a preset (`then.then`). */
	function serverProps(sectionKey: string, dependencyKey: string): Record<string, ValidationField> {
		return schema.properties[sectionKey]?.dependencies?.[dependencyKey]?.then?.then?.properties ?? {};
	}

	describe('advanced.refreshInterval', () => {
		it('should have minimum 30, maximum 3600 and default 60', () => {
			// Arrange
			const field = schema.properties.advanced?.properties?.['refreshInterval'];
			// Act
			const { minimum, maximum } = field ?? {};
			// Assert
			expect(minimum).toBe(30);
			expect(maximum).toBe(3600);
			expect(field?.default).toBe(60);
		});
	});

	describe('deviceNaming id fields', () => {
		it.each(['matterVendorId', 'matterProductId'])('should define %s as integer 1-65535 with no default', (key) => {
			// Arrange
			const field = getField('deviceNaming', 'overrideMatterConfiguration', key);
			// Act
			const { type, minimum, maximum } = field;
			// Assert
			expect(type).toBe('integer');
			expect(minimum).toBe(1);
			expect(maximum).toBe(65535);
			expect(Object.hasOwn(field, 'default')).toBe(false);
		});
	});

	describe('email', () => {
		it('should define smtpPort as integer 1-65535 with default 587', () => {
			// Arrange
			const field = serverProps('email', 'enableEmailNotification')['smtpPort'] ?? {};
			// Act
			const { type, minimum, maximum } = field;
			// Assert
			expect(type).toBe('integer');
			expect(minimum).toBe(1);
			expect(maximum).toBe(65535);
			expect(field.default).toBe(DEFAULT_SMTP_PORT);
		});

		it('should define recipient with format email', () => {
			// Arrange
			const field = getField('email', 'enableEmailNotification', 'recipient');
			// Act
			const format = field.format;
			// Assert
			expect(format).toBe('email');
		});

		it('should define sendTestEmail as the SEND TEST EMAIL button with the exact shape', () => {
			// Arrange
			const field = getField('email', 'enableEmailNotification', 'sendTestEmail');
			// Act
			const shape = {
				type: field.type,
				buttonText: field.buttonText,
				buttonClose: field.buttonClose,
				buttonSave: field.buttonSave,
				default: field.default,
			};
			// Assert
			expect(shape).toEqual({
				type: 'boolean',
				buttonText: 'SEND TEST EMAIL',
				buttonClose: false,
				buttonSave: false,
				default: false,
			});
			expect(typeof field.description).toBe('string');
		});

		it('should require smtpUser, smtpPassword and recipient only when email is on', () => {
			// Arrange
			const branch = schema.properties.email?.dependencies?.['enableEmailNotification']?.then;
			// Act
			const required = branch?.required;
			// Assert
			expect(required).toEqual(['smtpUser', 'smtpPassword', 'recipient']);
		});

		it('should require smtpHost only when the provider is not a preset', () => {
			// Arrange
			const serverBranch = schema.properties.email?.dependencies?.['enableEmailNotification']?.then?.then;
			// Act
			const required = serverBranch?.required;
			// Assert
			expect(required).toEqual(['smtpHost']);
		});

		it('should define smtpSecure and smtpHost only inside the server-settings branch', () => {
			// Arrange
			const branchProps = conditionalProps('email', 'enableEmailNotification');
			// Act
			const hidden = ['smtpHost', 'smtpPort', 'smtpSecure'].filter((key) => key in branchProps);
			// Assert
			expect(hidden).toEqual([]);
			expect(Object.keys(serverProps('email', 'enableEmailNotification')).sort()).toEqual(
				['smtpHost', 'smtpPort', 'smtpSecure'].sort(),
			);
		});

		it('should offer Gmail, iCloud and Other as smtpProvider choices with Other as the default', () => {
			// Arrange
			const field = getField('email', 'enableEmailNotification', 'smtpProvider');
			// Act
			const choices = field.oneOf?.map((choice) => [choice.const, choice.title]);
			// Assert
			expect(choices).toEqual([
				['gmail', 'Gmail'],
				['icloud', 'iCloud'],
				['other', 'Other'],
			]);
			expect(field.default).toBe('other');
		});

		it('should offer every preset provider as an smtpProvider choice', () => {
			// Arrange
			const field = getField('email', 'enableEmailNotification', 'smtpProvider');
			const choices = (field.oneOf ?? []).map((choice) => choice.const);
			// Act
			const missing = [...SMTP_PROVIDER_PRESETS.keys()].filter((name) => !choices.includes(name));
			// Assert
			expect(missing).toEqual([]);
		});

		it('should order the email fields with the provider right after the enable switch', () => {
			// Arrange
			const order = schema.properties.email?.['ui:order'];
			// Act & Assert
			expect(order).toEqual([
				'enableEmailNotification',
				'smtpProvider',
				'recipient',
				'smtpHost',
				'smtpPort',
				'smtpSecure',
				'smtpUser',
				'smtpPassword',
				'sendTestEmail',
				'*',
			]);
		});

		it('should show the server fields only when smtpProvider is not gmail or icloud', () => {
			// Arrange
			const branch = schema.properties.email?.dependencies?.['enableEmailNotification']?.then;
			// Act
			const condition = branch?.if;
			// Assert
			expect(condition).toEqual({
				properties: { smtpProvider: { not: { enum: [...SMTP_PROVIDER_PRESETS.keys()] } } },
			});
		});

		it('should not list sendTestEmail as required', () => {
			// Arrange
			const required = schema.properties.email?.dependencies?.['enableEmailNotification']?.then?.required ?? [];
			// Act
			const contains = required.includes('sendTestEmail');
			// Assert
			expect(contains).toBe(false);
		});
	});

	describe('secret fields', () => {
		it('should mark authentication.password with format password and no ui:widget', () => {
			// Arrange
			const field =
				schema.properties.authentication?.dependencies?.['authenticationMethod']?.else?.then?.properties?.['password'];
			// Act
			const { format, 'ui:widget': widget } = field ?? {};
			// Assert
			expect(format).toBe('password');
			expect(widget).toBeUndefined();
		});

		it('should mark email.smtpPassword with format password and no ui:widget', () => {
			// Arrange
			const field = getField('email', 'enableEmailNotification', 'smtpPassword');
			// Act
			const { format, 'ui:widget': widget } = field;
			// Assert
			expect(format).toBe('password');
			expect(widget).toBeUndefined();
		});

		it('should not use the password ui:widget anywhere in the schema', () => {
			// Arrange
			// Act
			const hasPasswordWidget = rawSchema.includes('"ui:widget": "password"');
			// Assert
			expect(hasPasswordWidget).toBe(false);
		});
	});

	describe('authentication.region', () => {
		it('should not define an enum', () => {
			// Arrange
			const region = schema.properties.authentication?.properties?.['region'];
			// Act
			const enumValues = region?.enum;
			// Assert
			expect(enumValues).toBeUndefined();
		});

		it('should list region consts in order AUTO, US, EU, CN, RU', () => {
			// Arrange
			const region = schema.properties.authentication?.properties?.['region'];
			// Act
			const consts = region?.oneOf?.map((option) => option.const);
			// Assert
			expect(consts).toEqual(['AUTO', 'US', 'EU', 'CN', 'RU']);
		});

		it('should label region options with display names', () => {
			// Arrange
			const region = schema.properties.authentication?.properties?.['region'];
			// Act
			const titles = region?.oneOf?.map((option) => option.title);
			// Assert
			expect(titles).toEqual(['Automatic', 'United States / Americas', 'Europe', 'China', 'Russia']);
		});

		it('should default to AUTO and use a value that is one of the consts', () => {
			// Arrange
			const region = schema.properties.authentication?.properties?.['region'];
			// Act
			const defaultValue = region?.default;
			const consts = region?.oneOf?.map((option) => option.const) ?? [];
			// Assert
			expect(defaultValue).toBe('AUTO');
			expect(consts).toContain(defaultValue);
		});
	});

	describe('layout', () => {
		it('should list the object sections in the order authentication, devices, homeApp, cleanModes, deviceNaming, email, advanced, troubleshooting', () => {
			// Arrange
			// Act
			const sections = Object.keys(schema.properties).filter((key) => schema.properties[key]?.type === 'object');
			// Assert
			expect(sections).toEqual([
				'authentication',
				'devices',
				'homeApp',
				'cleanModes',
				'deviceNaming',
				'email',
				'advanced',
				'troubleshooting',
			]);
		});

		it.each([
			['authentication', 'Roborock account'],
			['devices', 'Your vacuums'],
			['homeApp', 'Features in your Home app'],
			['cleanModes', 'Cleaning modes'],
			['deviceNaming', 'Model name in your Home app'],
			['email', 'Email notifications'],
			['advanced', 'Advanced and experimental'],
			['troubleshooting', 'Troubleshooting'],
		])('should title the %s section "%s"', (section, title) => {
			// Arrange
			// Act
			const actual = schema.properties[section]?.title;
			// Assert
			expect(actual).toBe(title);
		});

		it('should only define defaults for buttons, smtpProvider and values the code already uses when unset', () => {
			// Arrange
			const scanned = [
				...MIGRATED_SECTIONS.map((section) => [section, schema.properties[section]] as const),
				...Object.entries(schema.$defs).map(([name, def]) => [`$defs.${name}`, def] as const),
			];
			// Act
			const paths = scanned.flatMap(([prefix, node]) => collectDefaultPaths(node, prefix));
			// Assert
			expect(paths.sort()).toEqual(
				[
					'troubleshooting.properties.clearStorage',
					'email.dependencies.enableEmailNotification.then.properties.sendTestEmail',
					'email.dependencies.enableEmailNotification.then.properties.smtpProvider',
					'email.dependencies.enableEmailNotification.then.then.properties.smtpPort',
					'advanced.properties.refreshInterval',
					'advanced.dependencies.enableReachability.then.properties.reachabilityDelaySeconds',
					'cleanModes.dependencies.enableCleanModeMapping.then.properties.mopping.then.properties.distanceOff',
					'cleanModes.dependencies.enableCleanModeMapping.then.properties.vacmop.then.properties.distanceOff',
					'$defs.fanMode',
					'$defs.waterFlowMode',
					'$defs.mopRouteMode',
				].sort(),
			);
		});

		it('should require waterFlowMode inside each distanceOff if block', () => {
			// Arrange
			const cleanModeProps = conditionalProps('cleanModes', 'enableCleanModeMapping');
			// Act
			const moppingIf = cleanModeProps['mopping']?.if?.required;
			const vacmopIf = cleanModeProps['vacmop']?.if?.required;
			// Assert
			expect(moppingIf).toEqual(['waterFlowMode']);
			expect(vacmopIf).toEqual(['waterFlowMode']);
		});

		it.each(['fanMode', 'waterFlowMode', 'mopRouteMode'] as const)(
			'should default %s to the value used when it is unset',
			(key) => {
				// Arrange
				const definition = schema.$defs[key];
				// Act
				const actual = definition?.default;
				// Assert
				expect(actual).toBe(createDefaultCleanModeSettings().vacmop[key]);
			},
		);

		it.each([
			['fanMode', 'MaxPlus', 'Max Plus'],
			['waterFlowMode', 'CustomizeWithDistanceOff', 'Custom (distance off)'],
			['mopRouteMode', 'DeepPlus', 'Deep Plus'],
		])('should keep the saved %s value %s and show it as "%s"', (key, value, title) => {
			// Arrange
			const definition = schema.$defs[key];
			// Act
			const option = definition?.oneOf?.find((choice) => choice.const === value);
			// Assert
			expect(option?.title).toBe(title);
		});

		it('should not mention enableAdvancedFeature anywhere in the schema', () => {
			// Arrange
			// Act
			const mentionsMasterSwitch = rawSchema.includes('enableAdvancedFeature');
			// Assert
			expect(mentionsMasterSwitch).toBe(false);
		});
	});

	describe('sample config file', () => {
		it.each(['authentication', ...MIGRATED_SECTIONS])(
			'should only use keys that exist in the %s schema section',
			(section) => {
				// Arrange
				const sample = readSampleConfig();
				const sampleSection = asType<Record<string, unknown>>(sample)[section];
				const schemaNames = collectPropertyNames(schema.properties[section]);
				// Act
				const missing = collectSampleKeys(sampleSection).filter((key) => !schemaNames.has(key));
				// Assert
				expect(missing).toEqual([]);
			},
		);

		it('should leave debug logs off for a new install', () => {
			// Arrange
			const sample = readSampleConfig();
			// Act
			const { debug } = sample.troubleshooting;
			// Assert
			expect(debug).toBe(false);
		});

		it('should report no configuration change after configVersion is deleted from the sample', () => {
			// Arrange
			const config = readSampleConfig();
			delete config.configVersion;
			// Act
			const result = runConfigMigrations(config, createMockLogger());
			// Assert
			expect(result.configChanged).toBe(false);
		});
	});
});
