import { FSWatcher, readFileSync, watch } from 'node:fs';
import { readFile } from 'node:fs/promises';
import Path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { MatterbridgeDynamicPlatform } from 'matterbridge';
import type { AnsiLogger } from 'matterbridge/logger';

import { PLUGIN_NAME } from '../settings.js';

export type PlatformSchema = Parameters<MatterbridgeDynamicPlatform['setSchema']>[0];

const DEBOUNCE_MS = 200;
const PLUGIN_ROOT = fileURLToPath(new URL('../../', import.meta.url));

interface PackageInfo {
	name: string;
	version: string;
	description: string;
	author: string | { name: string };
}

/**
 * Dev-only hot reload of the plugin config schema, enabled by ROBOROCK_SCHEMA_WATCH=1.
 * Watches the directory rather than the file, so editors that save by rename keep working.
 */
export function watchSchema(
	setSchema: (schema: PlatformSchema) => void,
	log: AnsiLogger,
	rootDir: string = PLUGIN_ROOT,
): (() => void) | undefined {
	if (process.env.ROBOROCK_SCHEMA_WATCH !== '1') return undefined;

	const fileName = `${PLUGIN_NAME}.schema.json`;
	const schemaFile = Path.join(rootDir, fileName);
	let timer: NodeJS.Timeout | undefined;
	let closed = false;

	const warn = (error: unknown): void => {
		log.warn(`Schema reload failed, keeping the old schema: ${error instanceof Error ? error.message : String(error)}`);
	};

	const reload = async (): Promise<void> => {
		try {
			const schema = JSON.parse(await readFile(schemaFile, 'utf8')) as unknown;
			if (typeof schema !== 'object' || schema === null || Array.isArray(schema)) {
				throw new Error('schema is not a JSON object');
			}
			if (closed) return;
			// Matterbridge overrides these two when it first loads the schema, so do the same.
			const pkg = JSON.parse(readFileSync(Path.join(rootDir, 'package.json'), 'utf8')) as PackageInfo;
			const author = typeof pkg.author === 'string' ? pkg.author : pkg.author.name;
			setSchema({
				...(schema as PlatformSchema),
				title: pkg.description,
				description: `${pkg.name} v. ${pkg.version} by ${author}`,
			});
			log.notice(`Schema reloaded from ${schemaFile}`);
		} catch (error) {
			warn(error);
		}
	};

	let watcher: FSWatcher;
	try {
		watcher = watch(rootDir, (_event, changed) => {
			if (changed !== fileName) return;
			clearTimeout(timer);
			timer = setTimeout(() => void reload(), DEBOUNCE_MS);
		});
	} catch (error) {
		warn(error);
		return undefined;
	}
	watcher.on('error', warn);
	log.notice(`Watching ${schemaFile} for changes`);

	return () => {
		closed = true;
		clearTimeout(timer);
		watcher.close();
	};
}
