/* oxlint-disable no-console, unicorn/no-process-exit */
import { spawnSync } from 'node:child_process';

const MAX_LINES = 25;

function run(command) {
	return spawnSync(command, {
		shell: true,
		encoding: 'utf8',
		stdio: ['ignore', 'pipe', 'pipe'],
	});
}

function compactLintErrors(output) {
	const lines = output
		.split(/\r?\n/)
		.map((line) => line.trimEnd())
		.filter((line) => line !== '');
	const matched = lines.filter((line) => /\[(Error|Warning)(\/[^\]]*)?\]$/.test(line));
	return [...new Set(matched.length > 0 ? matched : lines)].slice(0, MAX_LINES).join('\n');
}

const fix = run('npx oxlint --fix -f unix');
const fixCode = fix.status ?? 1;
if (fixCode !== 0) {
	console.log('LINT FIX FAIL');
	const detail = compactLintErrors(`${fix.stdout ?? ''}\n${fix.stderr ?? ''}`);
	console.log(detail || 'oxlint --fix failed');
	process.exit(1);
}

const verify = run('npm run lint -- -f unix');
const verifyCode = verify.status ?? 1;
if (verifyCode !== 0) {
	console.log('LINT FIX FAIL');
	const detail = compactLintErrors(`${verify.stdout ?? ''}\n${verify.stderr ?? ''}`);
	console.log(detail || 'oxlint verify failed after --fix');
	process.exit(1);
}

console.log('LINT FIX PASS');
