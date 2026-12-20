import fs from 'node:fs';
import path from 'node:path';

import { beforeAll, describe, expect, it } from 'vitest';

interface SchemaField {
	type?: string;
	description?: string;
	selectFrom?: string;
	uniqueItems?: boolean;
	buttonText?: string;
	buttonField?: string;
	buttonClose?: boolean;
	buttonSave?: boolean;
	textPlaceholder?: string;
	default?: unknown;
}

interface SchemaShape {
	properties: {
		pluginConfiguration: { properties: { whiteList: SchemaField } };
		authentication: {
			dependencies: {
				authenticationMethod: {
					then: { properties: Record<string, SchemaField> };
					else: { then: { properties: Record<string, SchemaField> } };
				};
			};
		};
	};
}

describe('guided setup schema', () => {
	let schema: SchemaShape;

	beforeAll(() => {
		const raw = fs.readFileSync(path.join(process.cwd(), 'matterbridge-roborock-vacuum-plugin.schema.json'), 'utf8');
		schema = JSON.parse(raw) as SchemaShape;
	});

	describe('whiteList picker', () => {
		it('should expose whiteList as a serial picker array with unique items', () => {
			// Arrange
			const whiteList = schema.properties.pluginConfiguration.properties.whiteList;
			// Act
			const picker = { selectFrom: whiteList.selectFrom, uniqueItems: whiteList.uniqueItems, type: whiteList.type };
			// Assert
			expect(picker).toEqual({ selectFrom: 'serial', uniqueItems: true, type: 'array' });
		});
	});

	describe('verification code buttons', () => {
		it('should define the SEND CODE button on the Verification Code branch', () => {
			// Arrange
			const props = schema.properties.authentication.dependencies.authenticationMethod.then.properties;
			// Act
			const sendCode = props['sendVerificationCode'];
			// Assert
			expect(sendCode).toEqual(
				expect.objectContaining({
					type: 'boolean',
					buttonText: 'SEND CODE',
					buttonClose: false,
					buttonSave: false,
					default: false,
				}),
			);
		});

		it('should define the VERIFY button with a 6-digit placeholder on the Verification Code branch', () => {
			// Arrange
			const props = schema.properties.authentication.dependencies.authenticationMethod.then.properties;
			// Act
			const verify = props['verifyCode'];
			// Assert
			expect(verify).toEqual(
				expect.objectContaining({
					type: 'boolean',
					buttonField: 'VERIFY',
					textPlaceholder: '6-digit code',
					buttonClose: false,
					buttonSave: true,
					default: false,
				}),
			);
		});

		it('should keep verificationCode as a string field whose description mentions SEND CODE', () => {
			// Arrange
			const props = schema.properties.authentication.dependencies.authenticationMethod.then.properties;
			// Act
			const verificationCode = props['verificationCode'];
			// Assert
			expect(verificationCode.type).toBe('string');
			expect(verificationCode.description).toContain('SEND CODE');
		});

		it('should not define button fields on the password branch', () => {
			// Arrange
			const passwordProps = schema.properties.authentication.dependencies.authenticationMethod.else.then.properties;
			// Act
			const buttonFields = Object.values(passwordProps).filter(
				(field) => field.buttonText !== undefined || field.buttonField !== undefined,
			);
			// Assert
			expect(buttonFields).toEqual([]);
		});
	});
});
