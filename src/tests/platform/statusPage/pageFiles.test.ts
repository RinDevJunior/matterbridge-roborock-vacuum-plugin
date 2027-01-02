import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import { VACUUM_COMMANDS } from '../../../cli/vacuumCommands.js';
import { PluginCommands } from '../../../platform/pluginCommands/pluginCommands.js';
import { makeRobot, makeService, makeSources } from '../../helpers/statusSources.js';
import { asType } from '../../helpers/testUtils.js';

const PAGE_DIR = path.join(process.cwd(), 'apps/frontend/build');
const REPO_URL = 'https://github.com/RinDevJunior/matterbridge-roborock-vacuum-plugin';
const read = (file: string): string => readFileSync(path.join(PAGE_DIR, file), 'utf8');

const html = read('index.html');
const script = read('page.js');
const style = read('style.css');

const attributeValues = (tag: string, attribute: string): string[] =>
	[...html.matchAll(new RegExp(`<${tag}\\b[^>]*?\\s${attribute}="([^"]*)"`, 'g'))].map((match) => match[1]);

const loadedFiles = [
	...attributeValues('script', 'src'),
	...attributeValues('link', 'href'),
	...attributeValues('img', 'src'),
];

describe('status page files', () => {
	it('should set a security rule that only allows its own files', () => {
		expect(html).toContain('http-equiv="Content-Security-Policy"');
		expect(html).toContain("default-src 'none'; script-src 'self'");
		expect(html).toContain("connect-src 'self'");
	});

	it('should have no inline script and no style with an address', () => {
		const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)];

		expect(scripts).toHaveLength(1);
		expect(scripts[0][1]).toContain('src=');
		expect(scripts[0][2].trim()).toBe('');
		expect(html).not.toMatch(/style="[^"]*url\(/);
		expect(html).not.toMatch(/\son[a-z]+=/);
	});

	it('should load every file with a relative path that exists', () => {
		expect(loadedFiles).toEqual(['./page.js', './style.css', './logo.png', './logo.png']);
		expect(loadedFiles.filter((file) => !existsSync(path.join(PAGE_DIR, file)))).toEqual([]);
	});

	it.each(['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'document.write', 'eval('])(
		'should not use %s in the script',
		(forbidden) => {
			expect(script).not.toContain(forbidden);
		},
	);

	it('should load nothing from another website', () => {
		// A comment may name a scheme; only code can load something
		expect(script.replace(/^\s*(\/\/.*|\/\*\*(?:(?!\*\/).)*\*\/)$/gm, '')).not.toMatch(/https?:|['"`]\/\//);
		expect(style).not.toMatch(/https?:|@import|url\(/);
		expect(html.replace(/<a\b[^>]*>/g, '')).not.toMatch(/https?:|(src|href)="\/\//);
	});

	it('should link only to the GitHub repository', () => {
		const links = attributeValues('a', 'href');

		expect(links.length).toBeGreaterThan(0);
		expect(links.filter((link) => !link.startsWith(REPO_URL))).toEqual([]);
	});

	it('should be part of the published package', () => {
		const manifest = asType<{ files: string[] }>(
			JSON.parse(readFileSync(path.join(process.cwd(), 'package.json'), 'utf8')),
		);

		expect(manifest.files).toContain('apps/frontend/build');
	});
});

describe('status page terminal tab', () => {
	const panels = [...html.matchAll(/<section\b([^>]*role="tabpanel"[^>]*)>/g)].map((match) => match[1]);
	const commands = attributeValues('button', 'data-command');

	it('should have a terminal tab button and panel', () => {
		expect(attributeValues('button', 'aria-controls')).toContain('terminal');
		expect(attributeValues('section', 'id')).toContain('terminal');
	});

	it('should point every aria-controls to an existing id', () => {
		const ids = [...html.matchAll(/\sid="([^"]*)"/g)].map((match) => match[1]);
		const controlled = attributeValues('button', 'aria-controls');

		expect(controlled.length).toBeGreaterThan(0);
		expect(controlled.filter((id) => !ids.includes(id))).toEqual([]);
	});

	it('should hide every panel except Vacuums', () => {
		const shown = panels.filter((attributes) => !/\shidden(\s|=|$)/.test(attributes));

		expect(panels.length).toBeGreaterThan(1);
		expect(shown).toHaveLength(1);
		expect(shown[0]).toContain('id="vacuums"');
	});

	it('should offer a button for each command', () => {
		expect(commands).toEqual(['help', 'diagnose', 'devices', 'consumable']);
	});

	it('should offer no button that acts on a vacuum', () => {
		expect(commands.filter((command) => VACUUM_COMMANDS.get(command)?.actsOnVacuum)).toEqual([]);
	});

	it('should allow a command of 2000 characters', () => {
		expect(attributeValues('input', 'maxlength')).toEqual(['2000']);
	});

	it('should say which commands act on the vacuum and not that commands only read', () => {
		expect(html).toContain('start, stop, pause, resume, ping and custom act on your vacuum.');
		expect(html).not.toMatch(/commands? (here )?only read|read-only/i);
	});

	it.each(commands)('should have a plugin answer for the button %s', async (command) => {
		const roborockService = makeService({
			getSupportedAreas: vi.fn().mockReturnValue([]),
			getConsumableStatus: vi.fn().mockResolvedValue({ filterWorkTimeSec: 0 }),
		});
		const sources = makeSources({ robots: [makeRobot()], roborockService });

		const answer = await new PluginCommands(sources).run(command);

		expect(answer.failed).toBeUndefined();
	});

	it('should post commands as JSON to the command address', () => {
		expect(script).toMatch(/fetch\('\.\/api\/command', \{\s*method: 'POST',/);
		expect(script).toContain("'content-type': 'application/json'");
		expect(script).toContain('body: JSON.stringify({ command })');
	});

	it.each([
		['index.html', html],
		['page.js', script],
		['style.css', style],
	])('should have no mockup leftovers in %s', (_file, content) => {
		expect(content).not.toMatch(/mock|fake/i);
		expect(content).not.toContain('Example');
	});
});

describe('status page turned off view', () => {
	it('should have a hidden off section without a role, and an id on the tab list', () => {
		const off = html.match(/<section\b[^>]*\sid="off"[^>]*>/)?.[0];

		expect(off).toMatch(/\shidden(\s|=|>)/);
		expect(off).not.toContain('role=');
		expect(attributeValues('div', 'id')).toContain('tabs');
	});

	it('should check for a turned off answer before it draws the report', () => {
		const load = script.slice(script.indexOf('async function load()'), script.indexOf('async function refresh()'));

		expect(load.indexOf('data.disabled')).toBeGreaterThan(-1);
		expect(load.indexOf('data.disabled')).toBeLessThan(load.indexOf('drawReport(data.report)'));
		expect(load).toContain('showTurnedOff(data.notice)');
	});

	it('should have an element for every id the script asks for', () => {
		const ids = [...html.matchAll(/\sid="([^"]*)"/g)].map((match) => match[1]);
		const asked = [...script.matchAll(/byId\('([^']+)'\)/g)].map((match) => match[1]);

		expect(asked).toContain('off');
		expect(asked.filter((id) => !ids.includes(id))).toEqual([]);
	});
});
