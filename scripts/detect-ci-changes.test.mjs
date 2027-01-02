import { describe, expect, it } from 'vitest';

import { decideRunCi, parseRawDiff } from './detect-ci-changes.mjs';

const PLUGIN = 'matterbridge-roborock-vacuum-plugin';
const SCHEMA = `${PLUGIN}.schema.json`;
const CONFIG = `${PLUGIN}.config.json`;

const toText = (json) => JSON.stringify(json, null, '\t');

function lockText(version, { rootVersion = version, semver = '7.8.5' } = {}) {
	return toText({
		version,
		packages: {
			'': { version: rootVersion, dependencies: { semver } },
			'node_modules/semver': { version: semver },
		},
	});
}

const wikiChange = (status, oldMode, newMode) => [{ status, path: 'wiki', oldMode, newMode }];

function files(version, extra = {}) {
	const tgz = `tar -czvf ${PLUGIN}-${version}.tgz ${PLUGIN}`;
	return {
		'package.json': toText({
			version,
			scripts: { 'build:package': tgz, 'build:compress': tgz },
			dependencies: { semver: '7.8.5' },
			...extra,
		}),
		[SCHEMA]: toText({ description: `${PLUGIN} v. ${version} by someone`, type: 'object' }),
		[CONFIG]: toText({ version, configVersion: 2 }),
	};
}

const modified = (...paths) => paths.map((path) => ({ status: 'M', path }));

function decide(changes, before, after) {
	return decideRunCi(
		changes,
		(path) => before[path],
		(path) => after[path],
	).runCi;
}

describe('decideRunCi', () => {
	const before = files('1.2.0-rc12');
	const after = files('1.2.0');

	it('should skip CI when only Markdown files are modified, added or deleted', () => {
		const changes = [
			{ status: 'M', path: 'README.md' },
			{ status: 'A', path: 'docs/new.md' },
			{ status: 'D', path: 'docs/old.md' },
		];
		expect(decide(changes, {}, {})).toBe(false);
	});

	it('should skip CI when a version bump changes only version strings', () => {
		const changes = modified('CHANGELOG.md', 'package.json', SCHEMA, CONFIG);
		expect(decide(changes, before, after)).toBe(false);
	});

	it.each(['src/module.ts', 'docs/package-lock.json', 'docs/package.json', 'README.MD'])(
		'should run CI when %s changes',
		(path) => {
			expect(decide(modified('README.md', path), before, after)).toBe(true);
		},
	);

	it.each([
		['a dependency version', { dependencies: { semver: '7.8.6' } }],
		['a new field', { type: 'module' }],
		['another script', { scripts: { test: 'vitest run' } }],
	])('should run CI when package.json changes %s', (_, extra) => {
		expect(decide(modified('package.json'), before, files('1.2.0', extra))).toBe(true);
	});

	it.each([SCHEMA, CONFIG])('should run CI when %s changes more than the version', (path) => {
		const changed = { [path]: toText({ ...JSON.parse(after[path]), added: true }) };
		expect(decide(modified(path), before, changed)).toBe(true);
	});

	it('should run CI when a JSON file is only reformatted', () => {
		const reformatted = { [CONFIG]: JSON.stringify(JSON.parse(before[CONFIG])) };
		expect(decide(modified(CONFIG), before, reformatted)).toBe(true);
	});

	it.each(['package.json', SCHEMA, CONFIG])('should run CI when %s contains a literal version placeholder', (path) => {
		expect(decide(modified(path), before, files('<version>'))).toBe(true);
		expect(decide(modified(path), files('<version>'), after)).toBe(true);
	});

	it.each(['A', 'D', 'T'])('should run CI when a JSON file has status %s', (status) => {
		expect(decide([{ status, path: 'package.json' }], before, after)).toBe(true);
	});

	it('should skip CI when package-lock.json changes only its two root versions', () => {
		const lock = (version) => ({ 'package-lock.json': lockText(version) });
		expect(decide(modified('package-lock.json'), lock('1.2.0-rc12'), lock('1.2.0'))).toBe(false);
	});

	it.each([
		['a dependency version', lockText('1.2.0', { semver: '7.8.6' })],
		['an added package', lockText('1.2.0').replace('"packages": {', '"packages": {"node_modules/a": {},')],
		['a literal placeholder', lockText('<version>')],
		['a root version that is not a version', lockText('1.2.0', { rootVersion: 'file:..' })],
		['invalid JSON', '{'],
	])('should run CI when package-lock.json changes %s', (_, changed) => {
		const before = { 'package-lock.json': lockText('1.2.0-rc12') };
		expect(decide(modified('package-lock.json'), before, { 'package-lock.json': changed })).toBe(true);
	});

	it.each(['A', 'D', 'T'])('should run CI when package-lock.json has status %s', (status) => {
		const lock = { 'package-lock.json': lockText('1.2.0') };
		expect(decide([{ status, path: 'package-lock.json' }], lock, lock)).toBe(true);
	});

	it('should skip CI when only the wiki submodule pointer is modified', () => {
		expect(decide(wikiChange('M', '160000', '160000'), {}, {})).toBe(false);
	});

	it.each([
		['is added', 'A', '000000', '160000'],
		['is deleted', 'D', '160000', '000000'],
		['changes from a submodule to a file', 'T', '160000', '100644'],
		['changes from a file to a submodule', 'T', '100644', '160000'],
		['is a regular file', 'M', '100644', '100644'],
	])('should run CI when wiki %s', (_, status, oldMode, newMode) => {
		expect(decide(wikiChange(status, oldMode, newMode), {}, {})).toBe(true);
	});

	it('should run CI when the file list is empty', () => {
		expect(decide([], before, after)).toBe(true);
	});

	it('should run CI when a JSON file cannot be parsed', () => {
		expect(decide(modified(CONFIG), { [CONFIG]: '{' }, { [CONFIG]: '{' })).toBe(true);
	});

	it('should run CI when a file cannot be read', () => {
		const fail = () => {
			throw new Error('git show failed');
		};
		expect(decideRunCi(modified('package.json'), fail, fail).runCi).toBe(true);
	});
});

describe('parseRawDiff', () => {
	it('should return the status, path and modes of each entry', () => {
		const output = ':100644 000000 aaa 000 D\0src/a.ts\0:160000 160000 bbb ccc M\0wiki\0';
		expect(parseRawDiff(output)).toEqual([
			{ status: 'D', path: 'src/a.ts', oldMode: '100644', newMode: '000000' },
			{ status: 'M', path: 'wiki', oldMode: '160000', newMode: '160000' },
		]);
	});

	it.each([':100644 100644 aaa bbb M\0', 'M\0a.md\0'])('should throw when the output is %j', (output) => {
		expect(() => parseRawDiff(output)).toThrow('unexpected git diff output');
	});
});
