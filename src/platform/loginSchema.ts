import type { MatterbridgeDynamicPlatform } from 'matterbridge';
import type { AnsiLogger } from 'matterbridge/logger';
import type NodePersist from 'node-persist';

import type { UserData } from '../roborockCommunication/models/index.js';
import { savedLoginRegions } from '../services/authentication/savedLoginRegions.js';
import type { PlatformConfigManager } from './platformConfigManager.js';
import type { PlatformSchema } from './schemaWatcher.js';
import { fetchSchema, findRecord, messageOf } from './vacuumPickerSchema.js';

export type LoginView =
	| { readonly kind: 'none' }
	| { readonly kind: 'saved' }
	| {
			readonly kind: 'loggedIn';
			readonly email: string;
			readonly emails: readonly string[];
			readonly regions: readonly string[];
	  };

/** `shippedSection` is the untouched authentication section. Never mutates its arguments. */
export function buildLoginSchema(
	schema: PlatformSchema,
	shippedSection: Record<string, unknown>,
	view: LoginView,
): PlatformSchema {
	const next = structuredClone(schema);
	const properties = findRecord(next, ['properties']);
	if (!properties) return schema;

	const section = structuredClone(shippedSection);
	properties.authentication = section;

	if (view.kind === 'none') {
		const fields = findRecord(section, ['properties']);
		if (fields) Reflect.deleteProperty(fields, 'reLogin');
	}
	if (view.kind === 'loggedIn') {
		const steps = findRecord(section, ['dependencies', 'authenticationMethod']);
		if (steps) {
			Reflect.deleteProperty(section, 'dependencies');
			section.if = {
				properties: { username: { enum: [...view.emails] }, region: { enum: [...view.regions] } },
				required: ['username', 'region'],
			};
			section.then = { description: `Logged in as ${view.email}. To use another account, change the email or region.` };
			section.else = steps;
		}
	}
	return next;
}

/** Keeps the account section of the settings page in step with the saved login. Methods never reject. */
export class LoginSchemaPublisher {
	private shippedSection: Record<string, unknown> | undefined;
	/** Token of the saved login that worked in this run. */
	private workingToken: string | undefined;

	public constructor(
		private readonly platform: Pick<MatterbridgeDynamicPlatform, 'getSchema' | 'setSchema'>,
		private readonly configManager: PlatformConfigManager,
		private readonly getPersistanceStorage: () => NodePersist.LocalStorage,
		private readonly log: AnsiLogger,
	) {}

	public async publish(): Promise<void> {
		try {
			// Read storage first: no await may sit between reading and replacing the schema.
			const view = await this.readView();
			const { schema } = await fetchSchema(this.platform);
			const section = findRecord(schema?.properties, ['authentication']);
			if (!schema || !section) return;
			this.shippedSection ??= structuredClone(section);
			this.platform.setSchema(buildLoginSchema(schema, this.shippedSection, view));
		} catch (error) {
			this.log.warn(`Could not update the account section on the settings page: ${messageOf(error)}`);
		}
	}

	/** Call only after the saved login was accepted by Roborock. */
	public async confirmLogin(): Promise<void> {
		try {
			this.workingToken = (await this.readSavedLogin())?.token;
		} catch (error) {
			this.log.debug(`Could not read the saved login: ${messageOf(error)}`);
		}
		await this.publish();
	}

	private async readSavedLogin(): Promise<UserData | undefined> {
		// Not UserDataRepository.loadUserData: that one deletes a login that does not match.
		return (await this.getPersistanceStorage().getItem('userData')) as UserData | undefined;
	}

	private async readView(): Promise<LoginView> {
		const saved = await this.readSavedLogin();
		if (!saved?.username) return { kind: 'none' };
		if (!this.workingToken || saved.token !== this.workingToken) return { kind: 'saved' };

		const email = saved.username.trim();
		const typed = this.configManager.rawConfig.authentication.username ?? '';
		const emails = [...new Set([email, saved.username, typed].filter((value) => value.trim() === email))];
		return { kind: 'loggedIn', email, emails, regions: savedLoginRegions(saved) };
	}
}
