import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { asType } from '../../helpers/testUtils.js';

const PAGE_DIR = path.join(process.cwd(), 'apps/frontend/build');
const REPO_URL = 'https://github.com/RinDevJunior/matterbridge-roborock-vacuum-plugin';
const read = (file: string): string => readFileSync(path.join(PAGE_DIR, file), 'utf8');

const html = read('index.html');
const script = read('page.js');
const style = read('style.css');

const attributeValues = (tag: string, attribute: string): string[] =>
	[...html.matchAll(new RegExp(`<${tag}\\b[^>]*?\\s${attribute}="([^"]*)"`, 'g'))].map((match) => match[1]);

const loadedFiles = [...attributeValues('script', 'src'), ...attributeValues('link', 'href')];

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
		expect(loadedFiles).toEqual(['./page.js', './style.css']);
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
		expect(script.replace(/^\s*\/\/.*$/gm, '')).not.toMatch(/https?:|['"`]\/\//);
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
