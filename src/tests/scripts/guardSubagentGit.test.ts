import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const HOOK_PATH = resolve(dirname(fileURLToPath(import.meta.url)), '../../../.claude/hooks/guard-subagent-git.mjs');

interface HookOutput {
	hookSpecificOutput: { permissionDecision: string; permissionDecisionReason: string };
}

let releaseRepo: string;
let devRepo: string;

function createRepo(branch: string): string {
	const dir = mkdtempSync(join(tmpdir(), 'guard-git-'));
	spawnSync('git', ['init', '-q'], { cwd: dir });
	spawnSync('git', ['symbolic-ref', 'HEAD', `refs/heads/${branch}`], { cwd: dir });
	return dir;
}

/** Run the hook and return the deny reason, or null when the command is allowed. */
function runHook(command: string, agentType: string | null, cwd: string): string | null {
	const agent = agentType === null ? {} : { agent_id: 'agent-1', agent_type: agentType };
	return runRaw(JSON.stringify({ cwd, tool_name: 'Bash', tool_input: { command }, ...agent }));
}

function runRaw(input: string): string | null {
	const result = spawnSync(process.execPath, [HOOK_PATH], { input, encoding: 'utf8' });
	if (result.status !== 0) {
		throw new Error(`hook failed: ${result.stderr}`);
	}
	if (result.stdout.trim() === '') {
		return null;
	}
	const { hookSpecificOutput } = JSON.parse(result.stdout) as HookOutput;
	return `${hookSpecificOutput.permissionDecision}: ${hookSpecificOutput.permissionDecisionReason}`;
}

describe('guard-subagent-git.mjs', () => {
	beforeAll(() => {
		releaseRepo = createRepo('release/1.2.0-rc11');
		devRepo = createRepo('dev');
	});

	afterAll(() => {
		rmSync(releaseRepo, { recursive: true, force: true });
		rmSync(devRepo, { recursive: true, force: true });
	});

	it.each(['git commit -m "x"', 'git push origin dev'])('should allow the main session to run %s', (command) => {
		expect(runHook(command, null, devRepo)).toBeNull();
	});

	it.each([
		'git commit -m "x"',
		'git push',
		'npm test && git commit -am x',
		'git -C /some/repo commit -m x',
		'git -C "/path with space" push',
		'git -c user.name=x --no-pager commit -m x',
		'sh -c "git commit -m x"',
		'/usr/bin/git push',
		'git \\\n  commit -m x',
	])('should block other subagents from running %j', (command) => {
		expect(runHook(command, 'implementer', releaseRepo)).toMatch(/^deny: Subagents must not run/);
	});

	it.each([
		'git status',
		'git diff HEAD --stat',
		'git log --oneline -10',
		'git add src/a.ts',
		'git stash push',
		'git show HEAD:commit.txt',
		'git commit-graph verify',
		'npm run precommit:ci',
	])('should allow other subagents to run %s', (command) => {
		expect(runHook(command, 'finalizer', devRepo)).toBeNull();
	});

	it('should allow release-manager to commit when on a release branch', () => {
		const command = 'git commit -m "chore: bump version to 1.2.0-rc11" -- package.json CHANGELOG.md';
		expect(runHook(command, 'release-manager', releaseRepo)).toBeNull();
	});

	it('should block release-manager from committing when on another branch', () => {
		expect(runHook('git commit -m x', 'release-manager', devRepo)).toContain('(current: dev)');
	});

	it('should block release-manager from committing when the branch cannot be read', () => {
		expect(runHook('git commit -m x', 'release-manager', join(devRepo, 'missing'))).toContain('(current: unknown)');
	});

	it.each([
		{ command: 'git push origin release/1.2.0-rc11', reason: 'must not push' },
		{ command: 'git commit -m x && git push', reason: 'must not push' },
		{ command: 'git commit --amend --no-edit', reason: 'must not amend' },
		{ command: 'git -C ../other commit -m x', reason: 'Run a plain' },
		{ command: 'git checkout dev && git commit -m x', reason: 'Run a plain' },
		{ command: 'cd ../other && git commit -m x', reason: 'Run a plain' },
	])('should block release-manager on a release branch from running $command', ({ command, reason }) => {
		expect(runHook(command, 'release-manager', releaseRepo)).toContain(reason);
	});

	it('should deny when the hook input is not valid JSON', () => {
		expect(runRaw('not json')).toMatch(/^deny: .*could not read the hook input/);
	});
});
