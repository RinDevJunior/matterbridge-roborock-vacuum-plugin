import type { VacuumCommandContext } from '../vacuumCommands.js';

function tryParseDeep(value: unknown): unknown {
	if (Array.isArray(value)) return value.map(tryParseDeep);
	if (typeof value === 'object' && value !== null) {
		return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, tryParseDeep(v)]));
	}
	if (typeof value === 'string') {
		try {
			const parsed: unknown = JSON.parse(value);
			return tryParseDeep(parsed);
		} catch {
			return value;
		}
	}
	return value;
}

export async function cmdScenes({ device, options, output, readScenes }: VacuumCommandContext): Promise<void> {
	const detail = options['detail'] === 'true';
	const scenes = await readScenes();

	if (!scenes || scenes.length === 0) {
		output.log('No scenes found.');
		return;
	}

	output.log(`Scenes for device ${device.duid}:\n`);
	scenes.forEach((scene, i) => {
		output.log(`  [${i + 1}] id:      ${scene.id}`);
		output.log(`      name:    ${scene.name}`);
		output.log(`      type:    ${scene.type}`);
		output.log(`      enabled: ${scene.enabled}`);
		output.log(`      extra: 	${scene.extra}`);
		if (detail) {
			const parsed = tryParseDeep(scene.param);
			const formatted = parsed !== undefined ? JSON.stringify(parsed) : (scene.param ?? '(none)');
			output.log(`      param:   ${formatted}`);
		}
		output.log('');
	});
}
