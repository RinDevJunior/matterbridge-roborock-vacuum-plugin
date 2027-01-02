import fs from 'node:fs';
import path from 'node:path';

import { beforeAll, describe, expect, it } from 'vitest';

import type { RoborockPluginPlatformConfig } from '../../model/RoborockPluginPlatformConfig.js';
import { CONFIG_MIGRATIONS, runConfigMigrations } from '../../platform/configMigration.js';
import { asType, createMockLogger } from '../helpers/testUtils.js';

interface SchemaField {
	type?: string;
	title?: string;
	description?: string;
	buttonText?: string;
	buttonClose?: boolean;
	buttonSave?: boolean;
	default?: unknown;
	readOnly?: boolean;
	'ui:widget'?: string;
	properties?: Record<string, SchemaField>;
	dependencies?: Record<string, SchemaDependency>;
}

interface SchemaDependency {
	then?: { properties?: Record<string, SchemaField>; then?: { properties?: Record<string, SchemaField> } };
}

interface SchemaShape {
	properties: Record<string, SchemaField>;
	$defs: Record<string, SchemaField>;
}

const ADVANCED_OPTION_KEYS = [
	'showRoutinesAsRoom',
	'includeDockStationStatus',
	'includeVacuumErrorStatus',
	'forceRunAtDefault',
	'useVacationModeToSendVacuumToDock',
	'enableCleanModeMapping',
	'overrideMatterConfiguration',
	'enableEmailNotification',
] as const;

function readSampleConfig(): RoborockPluginPlatformConfig {
	const raw = fs.readFileSync(path.join(process.cwd(), 'matterbridge-roborock-vacuum-plugin.config.json'), 'utf8');
	const parsed: unknown = JSON.parse(raw);
	return asType<RoborockPluginPlatformConfig>(parsed);
}

function countSentences(text: string): number {
	return (text.match(/\.(\s|$)/g) ?? []).length;
}

describe('settings actions schema', () => {
	let rawSchema: string;
	let schema: SchemaShape;

	beforeAll(() => {
		rawSchema = fs.readFileSync(path.join(process.cwd(), 'matterbridge-roborock-vacuum-plugin.schema.json'), 'utf8');
		schema = JSON.parse(rawSchema) as SchemaShape;
	});

	/** Finds a setting in a section's `properties`, in any of its `dependencies.*.then.properties`, or in a nested `then.then.properties`. */
	function findSetting(key: string): SchemaField | undefined {
		for (const section of Object.values(schema.properties)) {
			const direct = section.properties?.[key];
			if (direct) {
				return direct;
			}
			for (const dependency of Object.values(section.dependencies ?? {})) {
				const nested = dependency.then?.properties?.[key] ?? dependency.then?.then?.properties?.[key];
				if (nested) {
					return nested;
				}
			}
		}
		return undefined;
	}

	describe('RE-LOGIN button (authentication)', () => {
		it('should not define forceAuthentication in authentication properties', () => {
			// Arrange
			const authProps = schema.properties.authentication?.properties ?? {};
			// Act
			const field = authProps['forceAuthentication'];
			// Assert
			expect(field).toBeUndefined();
		});

		it('should define reLogin as a RE-LOGIN button with the expected shape', () => {
			// Arrange
			const authProps = schema.properties.authentication?.properties ?? {};
			// Act
			const reLogin = authProps['reLogin'];
			// Assert
			expect(reLogin).toEqual({
				type: 'boolean',
				buttonText: 'RE-LOGIN',
				buttonClose: false,
				buttonSave: false,
				default: false,
				description: expect.any(String),
			});
			expect(reLogin?.description?.length).toBeGreaterThan(0);
		});

		it('should not place reLogin inside authentication dependencies', () => {
			// Arrange
			const dependencies = schema.properties.authentication?.dependencies ?? {};
			// Act
			const serialized = JSON.stringify(dependencies);
			// Assert
			expect(serialized).not.toContain('"reLogin"');
		});
	});

	describe('CLEAR STORAGE button (troubleshooting)', () => {
		it('should define clearStorage under troubleshooting as a CLEAR STORAGE button with the expected shape', () => {
			// Arrange
			const troubleshootingProps = schema.properties.troubleshooting?.properties ?? {};
			// Act
			const clearStorage = troubleshootingProps['clearStorage'];
			// Assert
			expect(clearStorage).toEqual({
				type: 'boolean',
				buttonField: 'CLEAR STORAGE',
				textPlaceholder: 'Type CLEAR',
				buttonClose: false,
				buttonSave: false,
				default: false,
				description: expect.any(String),
			});
			expect(clearStorage?.description?.length).toBeGreaterThan(0);
		});

		it('should not define clearStorageOnStartup anywhere in the settings', () => {
			// Arrange
			// Act
			const field = findSetting('clearStorageOnStartup');
			// Assert
			expect(field).toBeUndefined();
		});
	});

	describe('advanced option descriptions', () => {
		it.each(ADVANCED_OPTION_KEYS)('should give %s a non-empty description', (key) => {
			// Arrange
			const field = findSetting(key);
			// Act
			const description = field?.description;
			// Assert
			expect(typeof description).toBe('string');
			expect(description?.trim().length).toBeGreaterThan(0);
		});

		it.each(ADVANCED_OPTION_KEYS)('should keep %s description to at most 2 sentences', (key) => {
			// Arrange
			const description = findSetting(key)?.description ?? '';
			// Act
			const sentenceCount = countSentences(description);
			// Assert
			expect(sentenceCount).toBeGreaterThanOrEqual(1);
			expect(sentenceCount).toBeLessThanOrEqual(2);
		});
	});

	describe('matter product name and SMTP hints', () => {
		it('should not define a default for matterProductName and name the fallback in its help text', () => {
			// Arrange
			const deviceNaming = schema.properties.deviceNaming?.dependencies?.['overrideMatterConfiguration']?.then;
			// Act
			const productName = deviceNaming?.properties?.['matterProductName'];
			// Assert
			expect(productName).toBeDefined();
			expect(Object.hasOwn(productName ?? {}, 'default')).toBe(false);
			expect(productName?.description).toContain('Robotic Vacuum Cleaner');
		});

		it('should describe both 465 and 587 in smtpSecure description', () => {
			// Arrange
			// Act
			const description = findSetting('smtpSecure')?.description ?? '';
			// Assert
			expect(description).toContain('465');
			expect(description).toContain('587');
		});

		it('should not contain the misspelled product name anywhere in the schema', () => {
			// Arrange
			// Act
			const hasTypo = rawSchema.includes('Vaccum');
			// Assert
			expect(hasTypo).toBe(false);
		});
	});

	describe('sample config file', () => {
		let sampleRaw: string;

		beforeAll(() => {
			sampleRaw = fs.readFileSync(path.join(process.cwd(), 'matterbridge-roborock-vacuum-plugin.config.json'), 'utf8');
		});

		it('should not contain the retired forceAuthentication or clearStorageOnStartup keys', () => {
			// Arrange
			// Act
			const hasLegacyKeys =
				sampleRaw.includes('"forceAuthentication"') || sampleRaw.includes('"clearStorageOnStartup"');
			// Assert
			expect(hasLegacyKeys).toBe(false);
		});

		it('should not contain the misspelled product name', () => {
			// Arrange
			// Act
			const hasTypo = sampleRaw.includes('Vaccum');
			// Assert
			expect(hasTypo).toBe(false);
		});

		it('should not contain the retired pluginConfiguration or advancedFeature sections', () => {
			// Arrange
			const sample = readSampleConfig();
			// Act
			const hasOldLayout = Object.hasOwn(sample, 'pluginConfiguration') || Object.hasOwn(sample, 'advancedFeature');
			// Assert
			expect(hasOldLayout).toBe(false);
		});
	});

	describe('configVersion', () => {
		it('should define a root configVersion as a hidden integer', () => {
			// Arrange
			const field = schema.properties.configVersion;
			// Act
			const type = field?.type;
			const widget = field?.['ui:widget'];
			// Assert
			expect(field).toBeDefined();
			expect(type).toBe('integer');
			expect(widget).toBe('hidden');
		});

		it('should not define a default for configVersion', () => {
			// Arrange
			const field = schema.properties.configVersion;
			// Act
			const hasDefault = field !== undefined && Object.hasOwn(field, 'default');
			// Assert
			expect(hasDefault).toBe(false);
		});

		it('should set the sample config.json configVersion to the latest migration step count', () => {
			// Arrange
			const sample = readSampleConfig();
			// Act
			const configVersion = sample.configVersion;
			// Assert
			expect(configVersion).toBe(CONFIG_MIGRATIONS.length);
		});

		it('should report no configuration change when the sample config without configVersion is migrated', () => {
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
