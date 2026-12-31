// Tests for guard-subagent-git.mjs. Kept out of src/tests so GitHub CI only checks the plugin.
// Run by hand after changing the hook: npm run test:hooks
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const HOOK_PATH = fileURLToPath(new URL('./guard-subagent-git.mjs', import.meta.url));

let releaseRepo;
let devRepo;

function createRepo(branch) {
	const dir = mkdtempSync(join(tmpdir(), 'guard-git-'));
	spawnSync('git', ['init', '-q'], { cwd: dir });
	spawnSync('git', ['symbolic-ref', 'HEAD', `refs/heads/${branch}`], { cwd: dir });
	return dir;
}

/** Run the hook and return the deny reason, or null when the command is allowed. */
function runHook(command, agentType, cwd) {
	const agent = agentType === null ? {} : { agent_id: 'agent-1', agent_type: agentType };
	return runRaw(JSON.stringify({ cwd, tool_name: 'Bash', tool_input: { command }, ...agent }));
}

function runRaw(input) {
	const result = spawnSync(process.execPath, [HOOK_PATH], { input, encoding: 'utf8' });
	if (result.status !== 0) {
		throw new Error(`hook failed: ${result.stderr}`);
	}
	if (result.stdout.trim() === '') {
		return null;
	}
	const { hookSpecificOutput } = JSON.parse(result.stdout);
	return `${hookSpecificOutput.permissionDecision}: ${hookSpecificOutput.permissionDecisionReason}`;
}

describe('guard-subagent-git.mjs', () => {
	before(() => {
		releaseRepo = createRepo('release/1.2.0-rc11');
		devRepo = createRepo('dev');
	});

	after(() => {
		rmSync(releaseRepo, { recursive: true, force: true });
		rmSync(devRepo, { recursive: true, force: true });
	});

	for (const command of ['git commit -m "x"', 'git push origin dev']) {
		it(`should allow the main session to run ${command}`, () => {
			assert.equal(runHook(command, null, devRepo), null);
		});
	}

	for (const command of [
		'git commit -m "x"',
		'git push',
		'npm test && git commit -am x',
		'git -C /some/repo commit -m x',
		'git -C "/path with space" push',
		'git -c user.name=x --no-pager commit -m x',
		'sh -c "git commit -m x"',
		'/usr/bin/git push',
		'git \\\n  commit -m x',
	]) {
		it(`should block other subagents from running ${JSON.stringify(command)}`, () => {
			assert.match(runHook(command, 'implementer', releaseRepo) ?? '', /^deny: Subagents must not run/);
		});
	}

	for (const command of [
		'git status',
		'git diff HEAD --stat',
		'git log --oneline -10',
		'git add src/a.ts',
		'git stash push',
		'git show HEAD:commit.txt',
		'git commit-graph verify',
		'npm run precommit:ci',
	]) {
		it(`should allow other subagents to run ${command}`, () => {
			assert.equal(runHook(command, 'finalizer', devRepo), null);
		});
	}

	it('should allow release-manager to commit when on a release branch', () => {
		const command = 'git commit -m "chore: bump version to 1.2.0-rc11" -- package.json CHANGELOG.md';
		assert.equal(runHook(command, 'release-manager', releaseRepo), null);
	});

	it('should block release-manager from committing when on another branch', () => {
		assert.match(runHook('git commit -m x', 'release-manager', devRepo) ?? '', /\(current: dev\)/);
	});

	it('should block release-manager from committing when the branch cannot be read', () => {
		const reason = runHook('git commit -m x', 'release-manager', join(devRepo, 'missing'));
		assert.match(reason ?? '', /\(current: unknown\)/);
	});

	for (const { command, reason } of [
		{ command: 'git push origin release/1.2.0-rc11', reason: /must not push/ },
		{ command: 'git commit -m x && git push', reason: /must not push/ },
		{ command: 'git commit --amend --no-edit', reason: /must not amend/ },
		{ command: 'git -C ../other commit -m x', reason: /Run a plain/ },
		{ command: 'git checkout dev && git commit -m x', reason: /Run a plain/ },
		{ command: 'cd ../other && git commit -m x', reason: /Run a plain/ },
	]) {
		it(`should block release-manager on a release branch from running ${command}`, () => {
			assert.match(runHook(command, 'release-manager', releaseRepo) ?? '', reason);
		});
	}

	it('should deny when the hook input is not valid JSON', () => {
		assert.match(runRaw('not json') ?? '', /^deny: .*could not read the hook input/);
	});
});
