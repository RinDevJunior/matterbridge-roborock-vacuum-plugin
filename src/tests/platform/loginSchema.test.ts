import fs from 'node:fs';
import path from 'node:path';

import type { MatterbridgeDynamicPlatform } from 'matterbridge';
import type { AnsiLogger } from 'matterbridge/logger';
import type NodePersist from 'node-persist';
import { beforeAll, beforeEach, describe, expect, it, type Mock, vi } from 'vitest';

import { buildLoginSchema, LoginSchemaPublisher, type LoginView } from '../../platform/loginSchema.js';
import type { PlatformConfigManager } from '../../platform/platformConfigManager.js';
import type { PlatformSchema } from '../../platform/schemaWatcher.js';
import { asPartial, asType, createMockLocalStorage, createMockLogger } from '../helpers/testUtils.js';

interface Section {
	properties: Record<string, unknown>;
	dependencies?: { authenticationMethod: unknown };
	if?: { properties: Record<string, { enum: string[] }>; required: string[] };
	then?: { description: string };
	else?: unknown;
}

const LOGGED_IN: LoginView = { kind: 'loggedIn', email: 'a@b.c', emails: ['a@b.c'], regions: ['AUTO', 'EU'] };

function readShipped(): PlatformSchema {
	const raw = fs.readFileSync(path.join(process.cwd(), 'matterbridge-roborock-vacuum-plugin.schema.json'), 'utf8');
	return asType<PlatformSchema>(JSON.parse(raw) as unknown);
}

function sectionOf(schema: PlatformSchema | undefined): Section {
	return asType<{ authentication: Section }>(schema?.properties).authentication;
}

describe('buildLoginSchema', () => {
	let shipped: PlatformSchema;
	let shippedSection: Record<string, unknown>;

	beforeAll(() => {
		shipped = readShipped();
		shippedSection = asType<Record<string, unknown>>(sectionOf(shipped));
	});

	it('should remove reLogin and keep the steps when there is no saved login', () => {
		const section = sectionOf(buildLoginSchema(shipped, shippedSection, { kind: 'none' }));

		expect(section.properties['reLogin']).toBeUndefined();
		expect(section.dependencies).toEqual(sectionOf(shipped).dependencies);
	});

	it('should keep the shipped section when a login is saved', () => {
		const section = sectionOf(buildLoginSchema(shipped, shippedSection, { kind: 'saved' }));

		expect(section).toEqual(sectionOf(shipped));
	});

	it('should hide the steps behind the saved email and region when logged in', () => {
		const section = sectionOf(buildLoginSchema(shipped, shippedSection, LOGGED_IN));

		expect(section.dependencies).toBeUndefined();
		expect(section.if).toEqual({
			properties: { username: { enum: ['a@b.c'] }, region: { enum: ['AUTO', 'EU'] } },
			required: ['username', 'region'],
		});
		expect(section.then?.description).toMatch(/^Logged in as a@b\.c\./);
		expect(section.else).toEqual(sectionOf(shipped).dependencies?.authenticationMethod);
		expect(section.properties['reLogin']).toBeDefined();
	});

	it('should not mutate its inputs and give the steps back when rebuilt without a login', () => {
		const before = structuredClone(shipped);
		const loggedIn = buildLoginSchema(shipped, shippedSection, LOGGED_IN);

		const rebuilt = sectionOf(buildLoginSchema(loggedIn, shippedSection, { kind: 'none' }));

		expect(shipped).toEqual(before);
		expect(rebuilt.dependencies).toEqual(sectionOf(before).dependencies);
		expect(rebuilt.if).toBeUndefined();
	});

	it('should return the schema unchanged when it has no properties', () => {
		const schema = asType<PlatformSchema>({ title: 'x' });

		expect(buildLoginSchema(schema, shippedSection, LOGGED_IN)).toBe(schema);
	});

	it.each([{ view: { kind: 'none' } as const }, { view: LOGGED_IN }])(
		'should keep a section without fields or steps as it is when the view is $view.kind',
		({ view }) => {
			const section = { title: 'Account' };

			const result = buildLoginSchema(shipped, section, view);

			expect(sectionOf(result)).toEqual(section);
		},
	);
});

describe('LoginSchemaPublisher', () => {
	let log: AnsiLogger;
	let saved: Record<string, unknown> | undefined;
	let persist: NodePersist.LocalStorage;
	let published: PlatformSchema | undefined;
	let getSchema: Mock<() => Promise<PlatformSchema | undefined>>;
	let setSchema: Mock<(schema: PlatformSchema) => void>;
	let publisher: LoginSchemaPublisher;

	function createPublisher(typedEmail = 'a@b.c'): LoginSchemaPublisher {
		return new LoginSchemaPublisher(
			asPartial<Pick<MatterbridgeDynamicPlatform, 'getSchema' | 'setSchema'>>({ getSchema, setSchema }),
			asType<PlatformConfigManager>({ rawConfig: { authentication: { username: typedEmail } } }),
			() => persist,
			log,
		);
	}

	beforeEach(() => {
		vi.clearAllMocks();
		log = createMockLogger();
		saved = { username: 'a@b.c', token: 'secret-token', region: 'eu' };
		persist = createMockLocalStorage({ getItem: () => saved });
		published = readShipped();
		getSchema = vi.fn(() => Promise.resolve(published));
		setSchema = vi.fn((schema: PlatformSchema) => {
			published = schema;
		});
		publisher = createPublisher();
	});

	it.each([
		{ name: 'there is no authentication section', schema: asType<PlatformSchema>({ properties: {} }) },
		{ name: 'getSchema returns nothing', schema: undefined },
	])('should not call setSchema when $name', async ({ schema }) => {
		published = schema;

		await publisher.publish();

		expect(setSchema).not.toHaveBeenCalled();
	});

	it('should follow the saved login through expiry, success, removal and a different token', async () => {
		await publisher.publish();
		expect(sectionOf(published).dependencies).toBeDefined();
		expect(sectionOf(published).properties['reLogin']).toBeDefined();

		await publisher.confirmLogin();
		expect(sectionOf(published).then?.description).toContain('Logged in as a@b.c.');

		saved = undefined;
		await publisher.publish();
		expect(sectionOf(published).properties['reLogin']).toBeUndefined();
		expect(sectionOf(published).dependencies).toBeDefined();

		saved = { username: 'a@b.c', token: 'other-token', region: 'eu' };
		await publisher.publish();
		expect(sectionOf(published).if).toBeUndefined();
		expect(sectionOf(published).properties['reLogin']).toBeDefined();
		expect(persist.removeItem).not.toHaveBeenCalled();
	});

	it('should accept the typed email with surrounding spaces', async () => {
		publisher = createPublisher(' a@b.c ');

		await publisher.confirmLogin();

		expect(sectionOf(published).if?.properties['username']?.enum).toEqual(['a@b.c', ' a@b.c ']);
	});

	it('should offer only the saved email when no email is typed in the config', async () => {
		publisher = new LoginSchemaPublisher(
			asPartial<Pick<MatterbridgeDynamicPlatform, 'getSchema' | 'setSchema'>>({ getSchema, setSchema }),
			asType<PlatformConfigManager>({ rawConfig: { authentication: {} } }),
			() => persist,
			log,
		);

		await publisher.confirmLogin();

		expect(sectionOf(published).if?.properties['username']?.enum).toEqual(['a@b.c']);
	});

	it('should not put the token in the published schema', async () => {
		await publisher.confirmLogin();

		expect(JSON.stringify(published)).not.toContain('secret-token');
	});

	it('should resolve without publishing when getSchema throws', async () => {
		getSchema.mockRejectedValue(new Error('no server'));

		await expect(publisher.publish()).resolves.toBeUndefined();

		expect(setSchema).not.toHaveBeenCalled();
	});

	it('should warn once and resolve when setSchema throws', async () => {
		setSchema.mockImplementation(() => {
			throw new Error('rejected');
		});

		await expect(publisher.publish()).resolves.toBeUndefined();

		expect(log.warn).toHaveBeenCalledTimes(1);
	});

	it('should warn once and resolve when storage throws', async () => {
		persist = createMockLocalStorage({
			getItem: () => {
				throw new Error('disk');
			},
		});

		await expect(publisher.publish()).resolves.toBeUndefined();

		expect(log.warn).toHaveBeenCalledTimes(1);
		expect(log.warn).toHaveBeenCalledWith(expect.stringContaining('disk'));
	});

	it('should still publish when reading the login fails once during confirmLogin', async () => {
		vi.mocked(persist.getItem).mockRejectedValueOnce(new Error('busy'));

		await publisher.confirmLogin();

		expect(log.debug).toHaveBeenCalledWith(expect.stringContaining('busy'));
		expect(setSchema).toHaveBeenCalledTimes(1);
	});
});
