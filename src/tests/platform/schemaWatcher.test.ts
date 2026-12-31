import { FSWatcher, readFileSync, watch, WatchListener } from 'node:fs';
import { readFile } from 'node:fs/promises';
import Path from 'node:path';

import type { AnsiLogger } from 'matterbridge/logger';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { watchSchema } from '../../platform/schemaWatcher.js';
import { PLUGIN_NAME } from '../../settings.js';
import { createMockLogger } from '../helpers/testUtils.js';

vi.mock('node:fs', async (importOriginal) => {
	const actual = await importOriginal<typeof import('node:fs')>();
	// settings.ts reads package.json on import, so readFileSync passes through until a test overrides it.
	return { ...actual, watch: vi.fn(), readFileSync: vi.fn(actual.readFileSync) };
});

vi.mock('node:fs/promises', async (importOriginal) => ({
	...(await importOriginal<typeof import('node:fs/promises')>()),
	readFile: vi.fn(),
}));

describe('watchSchema', () => {
	const rootDir = Path.join('plugin', 'root');
	const fileName = `${PLUGIN_NAME}.schema.json`;
	const schemaFile = Path.join(rootDir, fileName);
	const schema = { title: 'old', description: 'old', type: 'object' };
	const pkg = { name: 'my-plugin', version: '1.2.3', description: 'My Plugin', author: 'Jane' };

	let log: AnsiLogger;
	let setSchema: ReturnType<typeof vi.fn<Parameters<typeof watchSchema>[0]>>;
	let listener: WatchListener<string>;
	let watcher: { on: ReturnType<typeof vi.fn>; close: ReturnType<typeof vi.fn> };

	const change = (changed: string = fileName): void => listener('change', changed);
	const elapse = (ms = 200): Promise<unknown> => vi.advanceTimersByTimeAsync(ms);

	beforeEach(() => {
		vi.useFakeTimers();
		vi.stubEnv('ROBOROCK_SCHEMA_WATCH', '1');
		log = createMockLogger();
		setSchema = vi.fn<Parameters<typeof watchSchema>[0]>();
		watcher = { on: vi.fn(), close: vi.fn() };
		vi.mocked(watch).mockImplementation(((_dir: string, onChange: WatchListener<string>) => {
			listener = onChange;
			return watcher as unknown as FSWatcher;
		}) as unknown as typeof watch);
		vi.mocked(readFile).mockResolvedValue(JSON.stringify(schema));
		vi.mocked(readFileSync).mockReturnValue(JSON.stringify(pkg));
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllEnvs();
		vi.resetAllMocks();
	});

	it.each([undefined, '0', 'true'])('should not watch when ROBOROCK_SCHEMA_WATCH is %s', (value) => {
		vi.stubEnv('ROBOROCK_SCHEMA_WATCH', value);

		expect(watchSchema(setSchema, log, rootDir)).toBeUndefined();
		expect(watch).not.toHaveBeenCalled();
	});

	it('should watch the root directory, log a notice and return a close function', () => {
		const close = watchSchema(setSchema, log, rootDir);

		expect(close).toBeTypeOf('function');
		expect(watch).toHaveBeenCalledWith(rootDir, expect.any(Function));
		expect(log.notice).toHaveBeenCalledWith(`Watching ${schemaFile} for changes`);
	});

	it('should watch the plugin root by default', () => {
		watchSchema(setSchema, log);

		expect(watch).toHaveBeenCalledWith(expect.stringMatching(/\S/), expect.any(Function));
	});

	it.each([
		['string', 'Jane'],
		['object', { name: 'Jane' }],
	])('should reload the schema after the debounce with a %s author', async (_kind, author) => {
		vi.mocked(readFileSync).mockReturnValue(JSON.stringify({ ...pkg, author }));
		watchSchema(setSchema, log, rootDir);

		change();
		await elapse(199);
		expect(setSchema).not.toHaveBeenCalled();
		await elapse(1);

		expect(readFile).toHaveBeenCalledWith(schemaFile, 'utf8');
		expect(readFileSync).toHaveBeenCalledWith(Path.join(rootDir, 'package.json'), 'utf8');
		expect(setSchema).toHaveBeenCalledExactlyOnceWith({
			type: 'object',
			title: 'My Plugin',
			description: 'my-plugin v. 1.2.3 by Jane',
		});
		expect(log.notice).toHaveBeenCalledWith(`Schema reloaded from ${schemaFile}`);
	});

	it('should reload only once for several quick changes', async () => {
		watchSchema(setSchema, log, rootDir);

		change();
		await elapse(100);
		change();
		await elapse(100);
		change();
		await elapse();

		expect(setSchema).toHaveBeenCalledTimes(1);
	});

	it('should ignore changes to other files', async () => {
		watchSchema(setSchema, log, rootDir);

		change('package.json');
		await elapse();

		expect(readFile).not.toHaveBeenCalled();
		expect(setSchema).not.toHaveBeenCalled();
	});

	it.each(['{ not json', '[]', 'null', '42'])('should keep the old schema when the file is %s', async (content) => {
		vi.mocked(readFile).mockResolvedValue(content);
		watchSchema(setSchema, log, rootDir);

		change();
		await elapse();

		expect(setSchema).not.toHaveBeenCalled();
		expect(log.warn).toHaveBeenCalledWith(expect.stringContaining('Schema reload failed, keeping the old schema: '));
	});

	it('should warn and return undefined when watch throws', () => {
		vi.mocked(watch).mockImplementation(() => {
			throw new Error('no such directory');
		});

		expect(watchSchema(setSchema, log, rootDir)).toBeUndefined();
		expect(log.warn).toHaveBeenCalledWith('Schema reload failed, keeping the old schema: no such directory');
		expect(log.notice).not.toHaveBeenCalled();
	});

	it('should warn on a watcher error event', () => {
		watchSchema(setSchema, log, rootDir);
		const [event, onError] = watcher.on.mock.calls[0] as [string, (error: unknown) => void];

		onError('watcher broke');

		expect(event).toBe('error');
		expect(log.warn).toHaveBeenCalledWith('Schema reload failed, keeping the old schema: watcher broke');
	});

	it('should close the watcher and cancel a pending reload', async () => {
		const close = watchSchema(setSchema, log, rootDir);
		change();

		close?.();
		await elapse();

		expect(watcher.close).toHaveBeenCalledTimes(1);
		expect(readFile).not.toHaveBeenCalled();
		expect(setSchema).not.toHaveBeenCalled();
	});

	it('should not apply a reload that is in progress when closed', async () => {
		let finishRead: (content: string) => void = () => undefined;
		vi.mocked(readFile).mockReturnValue(new Promise<string>((resolve) => (finishRead = resolve)));
		const close = watchSchema(setSchema, log, rootDir);
		change();
		await elapse();
		expect(readFile).toHaveBeenCalledTimes(1);

		close?.();
		finishRead(JSON.stringify(schema));
		await elapse(0);

		expect(setSchema).not.toHaveBeenCalled();
	});
});
