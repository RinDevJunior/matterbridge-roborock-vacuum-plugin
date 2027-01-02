/* oxlint-disable no-console */
// Writes run_ci=false to $GITHUB_OUTPUT when a pull request only changes Markdown files, the wiki
// submodule pointer and, for a version bump, version strings. Any doubt or error means run_ci=true.

import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const PLUGIN = 'matterbridge-roborock-vacuum-plugin';
const VERSION = String.raw`\d+\.\d+\.\d+(?:-rc\.?\d+)?`;
const ANY_VERSION = new RegExp(VERSION, 'g');
const EXACT_VERSION = new RegExp(`^${VERSION}$`);
const TGZ_VERSION = new RegExp(`${PLUGIN}-${VERSION}\\.tgz`, 'g');
const TGZ_SCRIPTS = ['buildpackage', 'build:package', 'build:compress'];
const PLACEHOLDER = '<version>';
const WIKI = 'wiki';
const SUBMODULE_MODE = '160000';

const maskExact = (value) => (typeof value === 'string' ? value.replace(EXACT_VERSION, PLACEHOLDER) : value);

// Each entry replaces the fields a version bump is allowed to change, and nothing else.
const VERSION_FIELDS = {
	'package.json': (json) => {
		json.version = maskExact(json.version);
		for (const name of TGZ_SCRIPTS) {
			if (typeof json.scripts?.[name] === 'string') {
				json.scripts[name] = json.scripts[name].replace(TGZ_VERSION, `${PLUGIN}-${PLACEHOLDER}.tgz`);
			}
		}
	},
	'package-lock.json': (json) => {
		json.version = maskExact(json.version);
		const root = json.packages?.[''];
		if (root) root.version = maskExact(root.version);
	},
	[`${PLUGIN}.schema.json`]: (json) => {
		if (typeof json.description === 'string') json.description = json.description.replace(ANY_VERSION, PLACEHOLDER);
	},
	[`${PLUGIN}.config.json`]: (json) => {
		json.version = maskExact(json.version);
	},
};

function differsOnlyInVersion(path, oldText, newText) {
	// A literal placeholder would compare equal to a masked version.
	if (oldText.includes(PLACEHOLDER) || newText.includes(PLACEHOLDER)) return false;
	// The text check rejects reformatting; the parsed check rejects other version numbers, such as dependencies.
	if (oldText.replace(ANY_VERSION, PLACEHOLDER) !== newText.replace(ANY_VERSION, PLACEHOLDER)) return false;
	const [before, after] = [oldText, newText].map((text) => {
		const json = JSON.parse(text);
		VERSION_FIELDS[path](json);
		return JSON.stringify(json);
	});
	return before === after;
}

/**
 * @param {{status: string, path: string, oldMode: string, newMode: string}[]} changes git raw diff entries,
 * without rename detection
 * @param {(path: string) => string} readOld file content at the merge base
 * @param {(path: string) => string} readNew file content at the pull request head
 */
export function decideRunCi(changes, readOld, readNew) {
	const run = (reason) => ({ runCi: true, reason });
	try {
		if (changes.length === 0) return run('no changed files found');
		for (const { status, path, oldMode, newMode } of changes) {
			if (path.endsWith('.md')) continue;
			if (path === WIKI && status === 'M' && oldMode === SUBMODULE_MODE && newMode === SUBMODULE_MODE) continue;
			if (!Object.hasOwn(VERSION_FIELDS, path)) return run(`${path} changed`);
			if (status !== 'M') return run(`${path} was added, deleted or changed type`);
			if (!differsOnlyInVersion(path, readOld(path), readNew(path)))
				return run(`${path} has more than a version change`);
		}
		return { runCi: false, reason: 'only Markdown files, version strings and the wiki pointer changed' };
	} catch (error) {
		return run(`could not inspect the changes: ${error.message}`);
	}
}

// Parses `git diff --raw -z`: ":<oldMode> <newMode> <oldSha> <newSha> <status>\0<path>\0" per file.
export function parseRawDiff(output) {
	const fields = output.split('\0').filter(Boolean);
	const changes = [];
	for (let i = 0; i < fields.length; i += 2) {
		const header = /^:(\d{6}) (\d{6}) \S+ \S+ ([A-Z])$/.exec(fields[i]);
		if (!header || fields[i + 1] === undefined) throw new Error('unexpected git diff output');
		const [, oldMode, newMode, status] = header;
		changes.push({ status, path: fields[i + 1], oldMode, newMode });
	}
	return changes;
}

function git(...args) {
	return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

function detect({ GITHUB_EVENT_NAME, BASE_SHA, HEAD_SHA }) {
	if (GITHUB_EVENT_NAME !== 'pull_request') return { runCi: true, reason: 'not a pull request' };
	try {
		if (!BASE_SHA || !HEAD_SHA) throw new Error('BASE_SHA or HEAD_SHA is not set');
		const mergeBase = git('merge-base', BASE_SHA, HEAD_SHA).trim();
		const diff = git('diff', '--raw', '-z', '--no-renames', '--ignore-submodules=none', mergeBase, HEAD_SHA);
		return decideRunCi(
			parseRawDiff(diff),
			(path) => git('show', `${mergeBase}:${path}`),
			(path) => git('show', `${HEAD_SHA}:${path}`),
		);
	} catch (error) {
		return { runCi: true, reason: `could not diff the pull request: ${error.message}` };
	}
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	const { runCi, reason } = detect(process.env);
	console.log(`run_ci=${runCi} (${reason})`);
	if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `run_ci=${runCi}\n`);
}
