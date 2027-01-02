// Fails when the npm package would ship private or test files, or lacks a required one.
// Only file names are read and printed, never file contents. Needs a built dist/.

import { spawnSync } from 'node:child_process';

const REQUIRED = [
	'dist/module.js',
	'matterbridge-roborock-vacuum-plugin.schema.json',
	'apps/frontend/build/index.html',
	'apps/frontend/build/style.css',
	'apps/frontend/build/page.js',
];

const FORBIDDEN = [
	['CLI session file', /(^|\/)\.cli-session\.json$/],
	['env file', /(^|\/)\.env[^/]*($|\/)/],
	['log file', /\.log$/],
	['logs folder', /(^|\/)logs\//],
	['compiled tests', /^dist\/tests\//],
	['test file', /\.test\.[^/]*$/],
];

// A single command string through the shell, so that npm.cmd resolves on Windows.
const result = spawnSync('npm pack --dry-run --json', { shell: true, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

if (result.status !== 0) {
	throw new Error(result.stderr || result.error?.message || 'npm pack failed');
}

// npm prints either an array of packages or an object keyed by package name.
const output = JSON.parse(result.stdout);
const packages = Array.isArray(output) ? output : output.files ? [output] : Object.values(output);
const paths = packages.flatMap((pkg) => pkg.files.map((file) => file.path));

const problems = [];
for (const path of paths) {
	const match = FORBIDDEN.find(([, pattern]) => pattern.test(path));
	if (match) problems.push(`forbidden (${match[0]}): ${path}`);
}
for (const path of REQUIRED) {
	if (!paths.includes(path)) problems.push(`missing: ${path}`);
}

if (problems.length > 0) {
	process.stderr.write(`Package content check FAILED (${problems.length}):\n`);
	for (const problem of problems) process.stderr.write(`  - ${problem}\n`);
	process.exitCode = 1;
} else {
	process.stdout.write(`Package content check passed (${paths.length} files).\n`);
}
