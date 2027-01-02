import fs from 'node:fs';
import path from 'node:path';

import { beforeAll, describe, expect, it } from 'vitest';

interface Node {
	description?: string;
	properties?: Record<string, Node>;
	dependencies?: Record<string, Node>;
	allOf?: Node[];
	if?: Node;
	then?: Node;
	else?: Node;
	items?: Node;
	'ui:help'?: string;
}

const HINTED_SECTIONS = ['cleanModes', 'email'];

/** Finds a field declared under a section, directly or in a conditional branch. */
function findField(node: Node | undefined, name: string): Node | undefined {
	if (node === undefined) {
		return undefined;
	}
	const direct = node.properties?.[name];
	if (direct !== undefined) {
		return direct;
	}
	const branches = [...Object.values(node.dependencies ?? {}), ...(node.allOf ?? []), node.then, node.else];
	for (const branch of branches) {
		const found = findField(branch, name);
		if (found !== undefined) {
			return found;
		}
	}
	return undefined;
}

/** Returns the dotted path of every `ui:*` hint in a section's `items` block. */
function hintPaths(node: Node, prefix: string[] = []): string[][] {
	return Object.entries(node.properties ?? {}).flatMap(([name, child]) => {
		const fieldPath = [...prefix, name];
		const own = Object.keys(child).some((key) => key.startsWith('ui:')) ? [fieldPath] : [];
		return [...own, ...hintPaths(child, fieldPath)];
	});
}

describe('settings hints and warnings schema', () => {
	let sections: Record<string, Node>;

	beforeAll(() => {
		const raw = fs.readFileSync(path.join(process.cwd(), 'matterbridge-roborock-vacuum-plugin.schema.json'), 'utf8');
		sections = (JSON.parse(raw) as { properties: Record<string, Node> }).properties;
	});

	it.each(HINTED_SECTIONS)('should only put %s hints on fields the section declares', (sectionKey) => {
		// Arrange
		const section = sections[sectionKey];
		const paths = hintPaths(section?.items ?? {});
		// Act
		const unknown = paths.filter((fieldPath) => fieldPath.reduce(findField, section) === undefined);
		// Assert
		expect(paths.length).toBeGreaterThan(0);
		expect(unknown).toEqual([]);
	});

	it.each([
		['devices', 'whiteList'],
		['troubleshooting', 'sanitizeSensitiveLogs'],
	])('should keep the %s.%s description and add a warning on the section itself', (sectionKey, fieldKey) => {
		// Arrange
		const section = sections[sectionKey];
		const base = section?.properties?.[fieldKey]?.description ?? '';
		// Act
		const warning = section?.then?.properties?.[fieldKey]?.description ?? '';
		// Assert
		expect(section?.if).toBeDefined();
		expect(warning).toContain(base);
		expect(warning).toContain('Warning:');
	});

	it('should keep the smtpSecure description and add a warning inside the server-settings then branch', () => {
		// Arrange
		const branch = sections['email']?.dependencies?.['enableEmailNotification']?.then;
		const base = branch?.then?.properties?.['smtpSecure']?.description ?? '';
		// Act
		const warning = branch?.then?.then?.properties?.['smtpSecure']?.description ?? '';
		// Assert
		expect(branch?.then?.if).toBeDefined();
		expect(base).toContain('465');
		expect(warning).toContain(base);
		expect(warning).toContain('Warning:');
	});

	it('should explain the app password requirement in the smtpPassword help', () => {
		// Arrange
		const help = sections['email']?.items?.properties?.['smtpPassword']?.['ui:help'] ?? '';
		// Act
		const contains = help.includes('app password');
		// Assert
		expect(contains).toBe(true);
	});
});
