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
		devices: { description?: string; properties: { whiteList: SchemaField & { 'ui:widget'?: string } } };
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

	describe('whiteList picker (devices section)', () => {
		it('should keep whiteList hidden as a unique string array until the dropdown is built', () => {
			// Arrange
			const whiteList = schema.properties.devices.properties.whiteList;
			// Act
			const picker = {
				type: whiteList.type,
				uniqueItems: whiteList.uniqueItems,
				widget: whiteList['ui:widget'],
				selectFrom: whiteList.selectFrom,
			};
			// Assert
			expect(picker).toEqual({ type: 'array', uniqueItems: true, widget: 'hidden', selectFrom: undefined });
		});

		it('should tell the user to log in and restart in the devices description', () => {
			// Arrange
			const description = schema.properties.devices.description;
			// Act
			const text = description?.toLowerCase() ?? '';
			// Assert
			expect(text).toContain('log in');
			expect(text).toContain('restart');
		});

		it('should name the Matter device setting in the whiteList description', () => {
			// Arrange
			const description = schema.properties.devices.properties.whiteList.description ?? '';
			// Act
			const mentionsSetting = description.includes('Add each vacuum as its own Matter device');
			// Assert
			expect(mentionsSetting).toBe(true);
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
					buttonSave: false,
					default: false,
				}),
			);
		});

		it('should not define a verificationCode field on the Verification Code branch', () => {
			// Arrange
			const props = schema.properties.authentication.dependencies.authenticationMethod.then.properties;
			// Act
			const hasVerificationCode = Object.prototype.hasOwnProperty.call(props, 'verificationCode');
			// Assert
			expect(hasVerificationCode).toBe(false);
		});

		it('should define exactly one LOG IN button without a button field on the password branch', () => {
			// Arrange
			const passwordProps = schema.properties.authentication.dependencies.authenticationMethod.else.then.properties;
			// Act
			const buttons = Object.entries(passwordProps).filter(
				([, field]) => field.buttonText !== undefined || field.buttonField !== undefined,
			);
			// Assert
			expect(buttons.map(([name]) => name)).toEqual(['passwordLogin']);
			expect(passwordProps['passwordLogin']).toEqual(
				expect.objectContaining({ type: 'boolean', buttonText: 'LOG IN', buttonSave: false, default: false }),
			);
			expect(passwordProps['passwordLogin']?.buttonField).toBeUndefined();
		});
	});
});
