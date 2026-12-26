// PreToolUse hook: stop subagents from running `git commit` or `git push`.
//
// - Main session: not affected (its hook input has no agent_id).
// - release-manager: may `git commit` the version bump on a release/* branch. Never push or amend.
// - Every other subagent: both are blocked.
//
// This catches mistakes; it is not a security boundary. It matches the command text, so a
// command that only mentions `git commit` inside a string is blocked too.

import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const VALUE = `(?:"[^"]*"|'[^']*'|[^\\s"']+)`;
const OPTION = `(?:(?:-[cC]|--git-dir|--work-tree|--namespace)(?:\\s+|=)${VALUE}|--?[\\w-]+(?:=${VALUE})?)`;
const GIT_WRITE = new RegExp(`(?<![\\w.-])git(?:\\.exe)?((?:\\s+${OPTION})*)\\s+(commit|push)(?![\\w-])`, 'g');
const CHANGES_REPO = /(?<![\w.-])(?:git\s+(?:checkout|switch)|cd|pushd)(?![\w-])/;

function deny(reason) {
	console.log(
		JSON.stringify({
			hookSpecificOutput: {
				hookEventName: 'PreToolUse',
				permissionDecision: 'deny',
				permissionDecisionReason: reason,
			},
		}),
	);
	process.exit(0);
}

let input;
try {
	input = JSON.parse(readFileSync(0, 'utf8'));
} catch {
	deny('guard-subagent-git: could not read the hook input.');
}

if (!input.agent_id) process.exit(0);

const command = String(input.tool_input?.command ?? '').replace(/\\\r?\n/g, ' ');
const matches = [...command.matchAll(GIT_WRITE)];
if (matches.length === 0) process.exit(0);

if (input.agent_type !== 'release-manager') {
	deny('Subagents must not run git commit or git push. Leave the changes uncommitted and report to the main session.');
}
if (matches.some((m) => m[2] === 'push')) {
	deny('release-manager may commit the version bump but must not push. The user pushes.');
}
if (/\s--amend(?![\w-])/.test(command)) {
	deny('release-manager must not amend commits. Create a new commit.');
}
if (matches.some((m) => m[1].trim() !== '') || CHANGES_REPO.test(command)) {
	deny('Run a plain `git commit` from the project folder: no git options before "commit", no cd or branch switch.');
}

const branch = spawnSync('git', ['symbolic-ref', '--short', 'HEAD'], { cwd: input.cwd, encoding: 'utf8' });
const name = String(branch.stdout ?? '').trim();
if (!name.startsWith('release/')) {
	deny(`release-manager may commit only on a release/* branch (current: ${name || 'unknown'}). Leave the bump uncommitted.`);
}
