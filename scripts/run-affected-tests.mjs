/* oxlint-disable no-console, unicorn/no-process-exit */
// Run only the tests that import the changed files under src/ (uncommitted + untracked).
// Vitest's own module graph finds them. Changes outside src/ are ignored on purpose:
// passing package.json would make vitest run the full suite.
//
// Usage: npm run test:affected

import { spawnSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const NO_AFFECTED_MESSAGE = 'No affected tests (no changed source files under src/)';

/** Split command output into non-empty, trimmed lines (LF or CRLF). */
export function parseAffected(stdout) {
	return String(stdout ?? '')
		.split(/\r?\n/)
		.map((line) => line.trim())
		.filter(Boolean);
}

/** Keep unique source files under src/ — the only files vitest can trace to tests. */
export function selectSources(files) {
	return [...new Set(files)].filter((file) => /^src\/.+\.[cm]?[jt]s$/.test(file));
}

/** Quote an argument for cmd.exe when running with shell: true on Windows. */
export function quoteArg(arg, platform = process.platform) {
	if (platform !== 'win32') {
		return arg;
	}
	return /[\s"&|<>^()]/.test(arg) ? `"${arg.replace(/"/g, '""')}"` : arg;
}

/** Run a command; returns { ok, stdout, error }. Never throws. */
export function run(command, args, { platform = process.platform, spawn = spawnSync } = {}) {
	const isWin = platform === 'win32';
	const result = spawn(command, isWin ? args.map((a) => quoteArg(a, platform)) : args, {
		encoding: 'utf8',
		shell: isWin,
		stdio: ['ignore', 'pipe', 'pipe'],
	});
	if (result.error) {
		return { ok: false, stdout: '', error: `${command} failed to start: ${result.error.message}` };
	}
	if (result.status !== 0) {
		const detail = String(result.stderr ?? '').trim();
		return {
			ok: false,
			stdout: '',
			error: `${command} exited with code ${result.status}${detail ? `: ${detail}` : ''}`,
		};
	}
	return { ok: true, stdout: String(result.stdout ?? ''), error: null };
}

export function main() {
	const files = [];
	for (const args of [
		['diff', '--name-only', '--diff-filter=d', 'HEAD'],
		['ls-files', '--others', '--exclude-standard'],
	]) {
		const changed = run('git', args);
		if (!changed.ok) {
			console.error(`test:affected: could not list changed files. ${changed.error}`);
			return 1;
		}
		files.push(...parseAffected(changed.stdout));
	}

	const sources = selectSources(files);
	if (sources.length === 0) {
		console.log(NO_AFFECTED_MESSAGE);
		return 0;
	}

	const isWin = process.platform === 'win32';
	const args = ['vitest', 'related', '--run', '--passWithNoTests', ...sources.map((f) => quoteArg(f))];
	const vitest = spawnSync('npx', args, {
		stdio: 'inherit',
		shell: isWin,
	});
	if (vitest.error) {
		console.error(`test:affected: failed to start vitest: ${vitest.error.message}`);
		return 1;
	}
	return vitest.status ?? 1;
}

function isDirectRun() {
	try {
		return (
			process.argv[1] !== undefined && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
		);
	} catch {
		return false;
	}
}

if (isDirectRun()) {
	process.exit(main());
}
