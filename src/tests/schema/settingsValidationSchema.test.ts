import fs from 'node:fs';
import path from 'node:path';

import { beforeAll, describe, expect, it } from 'vitest';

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
}

interface ValidationGroup {
	required?: string[];
	properties?: Record<string, ValidationField>;
}

interface AllOfEntry {
	then?: { properties?: { settings?: { properties?: Record<string, ValidationGroup> } } };
}

interface SchemaShape {
	properties: {
		authentication: { properties: Record<string, ValidationField> };
		pluginConfiguration: { properties: Record<string, ValidationField> };
		advancedFeature: { allOf: AllOfEntry[] };
	};
}

describe('settings validation schema', () => {
	let schema: SchemaShape;

	beforeAll(() => {
		const rawSchema = fs.readFileSync(
			path.join(process.cwd(), 'matterbridge-roborock-vacuum-plugin.schema.json'),
			'utf8',
		);
		schema = JSON.parse(rawSchema) as SchemaShape;
	});

	function findSettingsGroup(key: string): ValidationGroup | undefined {
		for (const entry of schema.properties.advancedFeature.allOf) {
			const group = entry.then?.properties?.settings?.properties?.[key];
			if (group) {
				return group;
			}
		}
		return undefined;
	}

	function getEmailField(key: string): ValidationField {
		const field = findSettingsGroup('emailNotificationSettings')?.properties?.[key];
		if (!field) {
			throw new Error(`Missing emailNotificationSettings.${key}`);
		}
		return field;
	}

	function getMatterField(key: string): ValidationField {
		const field = findSettingsGroup('matterOverrideSettings')?.properties?.[key];
		if (!field) {
			throw new Error(`Missing matterOverrideSettings.${key}`);
		}
		return field;
	}

	describe('pluginConfiguration.refreshInterval', () => {
		it('should have minimum 30, maximum 3600 and default 60', () => {
			// Arrange
			const field = schema.properties.pluginConfiguration.properties['refreshInterval'];
			// Act
			const { minimum, maximum, default: defaultValue } = field ?? {};
			// Assert
			expect(minimum).toBe(30);
			expect(maximum).toBe(3600);
			expect(defaultValue).toBe(60);
		});
	});

	describe('matterOverrideSettings id fields', () => {
		it.each([
			['matterVendorId', 65521],
			['matterProductId', 32768],
		])('should define %s as integer 1-65535 with default %s', (key, defaultValue) => {
			// Arrange
			const field = getMatterField(key);
			// Act
			const { type, minimum, maximum, default: actualDefault } = field;
			// Assert
			expect(type).toBe('integer');
			expect(minimum).toBe(1);
			expect(maximum).toBe(65535);
			expect(actualDefault).toBe(defaultValue);
		});
	});

	describe('emailNotificationSettings', () => {
		it('should define smtpPort as integer 1-65535 with default 587', () => {
			// Arrange
			const field = getEmailField('smtpPort');
			// Act
			const { type, minimum, maximum, default: defaultValue } = field;
			// Assert
			expect(type).toBe('integer');
			expect(minimum).toBe(1);
			expect(maximum).toBe(65535);
			expect(defaultValue).toBe(587);
		});

		it('should define recipient with format email', () => {
			// Arrange
			const field = getEmailField('recipient');
			// Act
			const format = field.format;
			// Assert
			expect(format).toBe('email');
		});

		it('should define sendTestEmail as the SEND TEST EMAIL button with the exact shape', () => {
			// Arrange
			const field = getEmailField('sendTestEmail');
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

		it('should not list sendTestEmail as required', () => {
			// Arrange
			const group = findSettingsGroup('emailNotificationSettings');
			// Act
			const required = group?.required ?? [];
			// Assert
			expect(required).not.toContain('sendTestEmail');
		});
	});

	describe('authentication.region', () => {
		it('should not define an enum', () => {
			// Arrange
			const region = schema.properties.authentication.properties['region'];
			// Act
			const enumValues = region?.enum;
			// Assert
			expect(enumValues).toBeUndefined();
		});

		it('should list region consts in order US, EU, CN, RU', () => {
			// Arrange
			const region = schema.properties.authentication.properties['region'];
			// Act
			const consts = region?.oneOf?.map((option) => option.const);
			// Assert
			expect(consts).toEqual(['US', 'EU', 'CN', 'RU']);
		});

		it('should label region options with display names', () => {
			// Arrange
			const region = schema.properties.authentication.properties['region'];
			// Act
			const titles = region?.oneOf?.map((option) => option.title);
			// Assert
			expect(titles).toEqual(['United States / Americas', 'Europe', 'China', 'Russia']);
		});

		it('should default to US and use a value that is one of the consts', () => {
			// Arrange
			const region = schema.properties.authentication.properties['region'];
			// Act
			const defaultValue = region?.default;
			const consts = region?.oneOf?.map((option) => option.const) ?? [];
			// Assert
			expect(defaultValue).toBe('US');
			expect(consts).toContain(defaultValue);
		});
	});
});
