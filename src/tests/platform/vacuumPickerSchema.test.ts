import fs from 'node:fs';
import path from 'node:path';

import type { MatterbridgeDynamicPlatform } from 'matterbridge';
import type { AnsiLogger } from 'matterbridge/logger';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { PlatformSchema } from '../../platform/schemaWatcher.js';
import {
	buildVacuumPickerSchema,
	type PickerSettings,
	type PickerVacuum,
	publishVacuumPicker,
} from '../../platform/vacuumPickerSchema.js';
import { DeviceModel } from '../../roborockCommunication/models/deviceModel.js';
import type { DeviceSpecs } from '../../roborockCommunication/models/index.js';
import { asPartial, asType, createMockLogger } from '../helpers/testUtils.js';

interface PickerOption {
	const: string;
	title: string;
}

type PickerPlatform = Pick<MatterbridgeDynamicPlatform, 'getSchema' | 'setSchema'>;

type SectionKey = 'homeApp' | 'advanced';

const MODEL_KEYS: readonly { section: SectionKey; key: string }[] = [
	{ section: 'homeApp', key: 'enableFilterMonitoring' },
	{ section: 'advanced', key: 'enableEstimatedEndTime' },
	{ section: 'advanced', key: 'enablePersistCleaningState' },
];

function createShippedSchema(): PlatformSchema {
	return asType<PlatformSchema>({
		title: 'Roborock test',
		properties: {
			devices: {
				title: 'Your vacuums',
				description: 'To choose vacuums, log in and restart Matterbridge first.',
				type: 'object',
				properties: {
					whiteList: {
						title: 'Only use these vacuums',
						description: 'Only use these vacuums. Add each vacuum as its own Matter device to use more than one.',
						type: 'array',
						items: { type: 'string' },
						uniqueItems: true,
						'ui:widget': 'hidden',
						selectFrom: 'serial',
					},
					enableServerMode: { title: 'Add each vacuum as its own Matter device', type: 'boolean' },
				},
			},
		},
	});
}

/** The schema file shipped in the repository root, read the same way as the tests in `src/tests/schema/`. */
function loadShippedSchema(): PlatformSchema {
	const raw: unknown = JSON.parse(
		fs.readFileSync(path.join(process.cwd(), 'matterbridge-roborock-vacuum-plugin.schema.json'), 'utf8'),
	);
	return asType<PlatformSchema>(raw);
}

function makeVacuum(name: string, duid: string, sn: string, model: string = DeviceModel.S7, pv?: string): PickerVacuum {
	return asPartial<PickerVacuum>({
		name,
		duid,
		sn,
		pv,
		specs: asPartial<DeviceSpecs>({ model: asType<DeviceModel>(model) }),
	});
}

function whiteListOf(schema: PlatformSchema): Record<string, unknown> {
	const root = asType<{ properties: { devices: { properties: { whiteList: Record<string, unknown> } } } }>(schema);
	return root.properties.devices.properties.whiteList;
}

function devicesOf(schema: PlatformSchema): Record<string, unknown> {
	return asType<{ properties: { devices: Record<string, unknown> } }>(schema).properties.devices;
}

function propertiesOf(schema: PlatformSchema): Record<string, unknown> {
	return asType<{ properties: Record<string, unknown> }>(schema).properties;
}

/** Zips the vacuum list enum with its `ui:enumNames` titles. */
function optionsOf(schema: PlatformSchema): PickerOption[] {
	const whiteList = whiteListOf(schema);
	const values = asType<{ enum: string[] }>(whiteList['items']).enum;
	const titles = asType<string[]>(whiteList['ui:enumNames']);
	return values.map((value, index) => ({ const: value, title: titles[index] }));
}

interface NameRowSchema {
	properties: {
		deviceNaming: {
			dependencies: {
				overrideMatterConfiguration: {
					then: {
						properties: {
							deviceProductNames: {
								items: { properties: Record<string, unknown>; required: unknown };
							};
						};
					};
				};
			};
		};
	};
}

function rowItemOf(schema: PlatformSchema): { properties: Record<string, unknown>; required: unknown } {
	return asType<NameRowSchema>(schema).properties.deviceNaming.dependencies.overrideMatterConfiguration.then.properties
		.deviceProductNames.items;
}

function serialFieldOf(schema: PlatformSchema): Record<string, unknown> {
	return asType<Record<string, unknown>>(rowItemOf(schema).properties['serialNumber']);
}

function serialOptionsOf(schema: PlatformSchema): PickerOption[] {
	return asType<{ oneOf: PickerOption[] }>(serialFieldOf(schema)).oneOf;
}

/** Lists which of the three model-specific settings are still in the schema. */
function shownSettings(schema: PlatformSchema): string[] {
	const root = asType<{ properties: Record<SectionKey, { properties: Record<string, unknown> }> }>(schema);
	return MODEL_KEYS.filter(({ section, key }) => Object.hasOwn(root.properties[section].properties, key)).map(
		({ section, key }) => `${section}.${key}`,
	);
}

function namePickerSettings(rows: unknown, overrideMatterConfiguration = true): PickerSettings {
	return asType<PickerSettings>({ deviceNaming: { overrideMatterConfiguration, deviceProductNames: rows } });
}

function pickerOptionsFor(
	vacuums: readonly PickerVacuum[],
	rows: unknown,
	overrideMatterConfiguration = true,
): PickerOption[] {
	return serialOptionsOf(
		buildVacuumPickerSchema(loadShippedSchema(), vacuums, [], namePickerSettings(rows, overrideMatterConfiguration)),
	);
}

const alpha = makeVacuum('Alpha', 'duid-alpha', 'SN-ALPHA');
const beta = makeVacuum('Beta', 'duid-beta', 'SN-BETA');
const unsupportedGamma = makeVacuum('Gamma', 'duid-gamma', 'SN-GAMMA', 'other.device.model');

const q7 = makeVacuum('Kitchen', 'duid-q7', 'SN-Q7', 'roborock.vacuum.sc05', 'B01');
const v1 = makeVacuum('Hall', 'duid-v1', 'SN-V1', DeviceModel.S7, '1.0');
const q10 = makeVacuum('Den', 'duid-q10', 'SN-Q10', DeviceModel.Q10_S5_PLUS, 'B01');
const l01 = makeVacuum('Study', 'duid-l01', 'SN-L01', DeviceModel.S7, 'L01');
const noProtocol = makeVacuum('Attic', 'duid-attic', 'SN-ATTIC', DeviceModel.S7, '');

const NOTHING_ON = asType<PickerSettings>({});

describe('buildVacuumPickerSchema', () => {
	describe('when there is nothing to offer', () => {
		it('should return the same reference when no vacuums are listed', () => {
			// Arrange
			const shipped = createShippedSchema();
			// Act
			const result = buildVacuumPickerSchema(shipped, [], []);
			// Assert
			expect(result).toBe(shipped);
		});

		it('should return the same reference when only unsupported vacuums are listed', () => {
			// Arrange
			const shipped = createShippedSchema();
			// Act
			const result = buildVacuumPickerSchema(shipped, [unsupportedGamma], ['SN-GAMMA']);
			// Assert
			expect(result).toBe(shipped);
		});

		it('should return the same reference when the schema has no whiteList', () => {
			// Arrange
			const shipped = createShippedSchema();
			delete devicesOf(shipped).properties;
			// Act
			const result = buildVacuumPickerSchema(shipped, [alpha], []);
			// Assert
			expect(result).toBe(shipped);
		});

		it('should return the same reference when the schema has no devices section', () => {
			// Arrange
			const shipped = asType<PlatformSchema>({ properties: {} });
			// Act
			const result = buildVacuumPickerSchema(shipped, [alpha], []);
			// Assert
			expect(result).toBe(shipped);
		});
	});

	describe('option list', () => {
		it('should offer each supported vacuum by serial number with its name as title', () => {
			// Act
			const result = buildVacuumPickerSchema(createShippedSchema(), [alpha, beta], []);
			// Assert
			expect(optionsOf(result)).toEqual([
				{ const: 'SN-ALPHA', title: 'Alpha' },
				{ const: 'SN-BETA', title: 'Beta' },
			]);
		});

		it('should use the DUID as the value when the serial number is empty', () => {
			// Arrange
			const noSerial = makeVacuum('Alpha', 'duid-alpha', '');
			// Act
			const result = buildVacuumPickerSchema(createShippedSchema(), [noSerial], []);
			// Assert
			expect(optionsOf(result)).toEqual([{ const: 'duid-alpha', title: 'Alpha' }]);
		});

		it('should not offer an unsupported vacuum', () => {
			// Act
			const result = buildVacuumPickerSchema(createShippedSchema(), [alpha, unsupportedGamma], []);
			// Assert
			expect(optionsOf(result)).toEqual([{ const: 'SN-ALPHA', title: 'Alpha' }]);
		});

		it('should use Vacuum as the title when the name is blank', () => {
			// Arrange
			const blank = makeVacuum('   ', 'duid-blank', 'SN-BLANK');
			// Act
			const result = buildVacuumPickerSchema(createShippedSchema(), [blank], []);
			// Assert
			expect(optionsOf(result)).toEqual([{ const: 'SN-BLANK', title: 'Vacuum' }]);
		});

		it('should title a supported vacuum with no name as Vacuum without throwing', () => {
			// Arrange
			const nameless = asPartial<PickerVacuum>({
				duid: 'duid-nameless',
				sn: 'SN-NAMELESS',
				specs: asPartial<DeviceSpecs>({ model: asType<DeviceModel>(DeviceModel.S7) }),
			});
			// Act
			const result = buildVacuumPickerSchema(createShippedSchema(), [nameless], []);
			// Assert
			expect(optionsOf(result)).toEqual([{ const: 'SN-NAMELESS', title: 'Vacuum' }]);
		});

		it('should add the model in brackets when two vacuums share a name and have different models', () => {
			// Arrange
			const kitchenS7 = makeVacuum('Kitchen', 'duid-k1', 'SN-K1', DeviceModel.S7);
			const kitchenS5 = makeVacuum('Kitchen', 'duid-k2', 'SN-K2', DeviceModel.S5);
			// Act
			const result = buildVacuumPickerSchema(createShippedSchema(), [kitchenS7, kitchenS5], []);
			// Assert
			expect(optionsOf(result)).toEqual([
				{ const: 'SN-K1', title: 'Kitchen (S7)' },
				{ const: 'SN-K2', title: 'Kitchen (S5)' },
			]);
		});

		it('should use the text after the last dot as the model when the model is not known', () => {
			// Arrange
			const unknownA = makeVacuum('Kitchen', 'duid-k1', 'SN-K1', 'roborock.vacuum.zz1');
			const unknownB = makeVacuum('Kitchen', 'duid-k2', 'SN-K2', 'roborock.vacuum.zz2');
			// Act
			const result = buildVacuumPickerSchema(createShippedSchema(), [unknownA, unknownB], []);
			// Assert
			expect(optionsOf(result).map((option) => option.title)).toEqual(['Kitchen (zz1)', 'Kitchen (zz2)']);
		});

		it('should number every vacuum when two share a name and a model', () => {
			// Arrange
			const first = makeVacuum('Kitchen', 'duid-k1', 'SN-K1', DeviceModel.S7);
			const second = makeVacuum('Kitchen', 'duid-k2', 'SN-K2', DeviceModel.S7);
			// Act
			const result = buildVacuumPickerSchema(createShippedSchema(), [first, second], []);
			// Assert
			expect(optionsOf(result).map((option) => option.title)).toEqual(['Kitchen (S7) #1', 'Kitchen (S7) #2']);
		});
	});

	describe('schema shape', () => {
		it('should remove ui:widget, selectFrom and devices.description', () => {
			// Act
			const result = buildVacuumPickerSchema(createShippedSchema(), [alpha], []);
			// Assert
			expect(Object.hasOwn(whiteListOf(result), 'ui:widget')).toBe(false);
			expect(Object.hasOwn(whiteListOf(result), 'selectFrom')).toBe(false);
			expect(Object.hasOwn(devicesOf(result), 'description')).toBe(false);
		});

		it('should keep title, description, type and uniqueItems on the whiteList', () => {
			// Arrange
			const shipped = createShippedSchema();
			const before = whiteListOf(shipped);
			// Act
			const result = buildVacuumPickerSchema(shipped, [alpha], []);
			// Assert
			expect(whiteListOf(result)).toEqual(
				expect.objectContaining({
					title: before['title'],
					description: before['description'],
					type: 'array',
					uniqueItems: true,
				}),
			);
		});

		it('should give items a plain string enum with no oneOf', () => {
			// Act
			const result = buildVacuumPickerSchema(createShippedSchema(), [alpha], []);
			// Assert
			expect(whiteListOf(result)['items']).toEqual({ type: 'string', enum: ['SN-ALPHA'] });
			expect(Object.hasOwn(asType<Record<string, unknown>>(whiteListOf(result)['items']), 'oneOf')).toBe(false);
		});

		it('should put ui:enumNames on the list property in the same order as enum', () => {
			// Arrange
			const vacuums = [alpha, beta, unsupportedGamma];
			const saved = ['duid-beta', '', 'SN-GAMMA', 'SN-NEW'];
			// Act
			const result = buildVacuumPickerSchema(createShippedSchema(), vacuums, saved);
			// Assert
			expect(whiteListOf(result)['items']).toEqual({
				type: 'string',
				enum: ['SN-ALPHA', 'duid-beta', '', 'SN-GAMMA', 'SN-NEW'],
			});
			expect(whiteListOf(result)['ui:enumNames']).toEqual([
				'Alpha',
				'Beta',
				'Empty entry (untick to remove)',
				'Gamma (not supported)',
				'Unknown vacuum 1 (not in your account)',
			]);
			expect(Object.hasOwn(asType<Record<string, unknown>>(whiteListOf(result)['items']), 'ui:enumNames')).toBe(false);
		});

		it('should keep enum free of duplicates for a saved DUID, an old duplicate, an unknown and an empty entry', () => {
			// Act
			const result = buildVacuumPickerSchema(
				createShippedSchema(),
				[alpha],
				['duid-alpha', 'SN-ALPHA', 'SN-X', '', 'SN-X'],
			);
			// Assert
			expect(whiteListOf(result)['items']).toEqual({ type: 'string', enum: ['SN-ALPHA', 'duid-alpha', 'SN-X', ''] });
			expect(whiteListOf(result)['ui:enumNames']).toEqual([
				'Alpha',
				'Alpha (old duplicate entry)',
				'Unknown vacuum 1 (not in your account)',
				'Empty entry (untick to remove)',
			]);
		});
	});

	describe('saved entries', () => {
		it('should show a saved DUID of a known vacuum as one option with the name as title', () => {
			// Act
			const result = buildVacuumPickerSchema(createShippedSchema(), [alpha], ['duid-alpha']);
			// Assert
			expect(optionsOf(result)).toEqual([{ const: 'duid-alpha', title: 'Alpha' }]);
		});

		it.each([
			{ label: 'serial first', saved: ['SN-ALPHA', 'duid-alpha'] },
			{ label: 'DUID first', saved: ['duid-alpha', 'SN-ALPHA'] },
		])('should keep the serial as the name option and mark the DUID as old duplicate when $label', ({ saved }) => {
			// Act
			const result = buildVacuumPickerSchema(createShippedSchema(), [alpha], saved);
			// Assert
			expect(optionsOf(result)).toEqual([
				{ const: 'SN-ALPHA', title: 'Alpha' },
				{ const: 'duid-alpha', title: 'Alpha (old duplicate entry)' },
			]);
		});

		it('should name an unknown saved entry with a counter starting at 1', () => {
			// Act
			const result = buildVacuumPickerSchema(createShippedSchema(), [alpha], ['SN-OLD']);
			// Assert
			expect(optionsOf(result)).toEqual([
				{ const: 'SN-ALPHA', title: 'Alpha' },
				{ const: 'SN-OLD', title: 'Unknown vacuum 1 (not in your account)' },
			]);
		});

		it('should number a second unknown saved entry as 2', () => {
			// Act
			const result = buildVacuumPickerSchema(createShippedSchema(), [alpha], ['SN-OLD-1', 'duid-old-2']);
			// Assert
			expect(optionsOf(result).map((option) => option.title)).toEqual([
				'Alpha',
				'Unknown vacuum 1 (not in your account)',
				'Unknown vacuum 2 (not in your account)',
			]);
		});

		it('should label a saved serial of an unsupported vacuum as not supported', () => {
			// Act
			const result = buildVacuumPickerSchema(createShippedSchema(), [alpha, unsupportedGamma], ['SN-GAMMA']);
			// Assert
			expect(optionsOf(result)).toEqual([
				{ const: 'SN-ALPHA', title: 'Alpha' },
				{ const: 'SN-GAMMA', title: 'Gamma (not supported)' },
			]);
		});

		it('should label a saved DUID of an unsupported vacuum as not supported', () => {
			// Act
			const result = buildVacuumPickerSchema(createShippedSchema(), [alpha, unsupportedGamma], ['duid-gamma']);
			// Assert
			expect(optionsOf(result)).toContainEqual({ const: 'duid-gamma', title: 'Gamma (not supported)' });
		});

		it('should offer an empty saved entry as an option to untick', () => {
			// Act
			const result = buildVacuumPickerSchema(createShippedSchema(), [alpha], ['']);
			// Assert
			expect(optionsOf(result)).toEqual([
				{ const: 'SN-ALPHA', title: 'Alpha' },
				{ const: '', title: 'Empty entry (untick to remove)' },
			]);
		});

		it('should not add a second option for a saved entry that is repeated', () => {
			// Act
			const result = buildVacuumPickerSchema(createShippedSchema(), [alpha], ['SN-ALPHA', 'SN-ALPHA']);
			// Assert
			expect(optionsOf(result)).toEqual([{ const: 'SN-ALPHA', title: 'Alpha' }]);
		});

		it('should offer a vacuum once when its serial is empty and the saved entry is its DUID', () => {
			// Arrange
			const noSerial = makeVacuum('Alpha', 'duid-alpha', '');
			// Act
			const result = buildVacuumPickerSchema(createShippedSchema(), [noSerial], ['duid-alpha', 'duid-alpha']);
			// Assert
			expect(optionsOf(result)).toEqual([{ const: 'duid-alpha', title: 'Alpha' }]);
		});
	});

	describe('invariants', () => {
		const cases = [
			{ label: 'serials only', vacuums: [alpha, beta], saved: ['SN-ALPHA', 'SN-BETA'] },
			{ label: 'saved DUID of a known vacuum', vacuums: [alpha], saved: ['duid-alpha'] },
			{ label: 'serial and DUID of one vacuum', vacuums: [alpha], saved: ['SN-ALPHA', 'duid-alpha'] },
			{ label: 'unknown entries', vacuums: [alpha], saved: ['SN-X', 'duid-y', 'SN-Z'] },
			{
				label: 'unsupported serial and DUID',
				vacuums: [alpha, unsupportedGamma],
				saved: ['SN-GAMMA', 'duid-gamma'],
			},
			{ label: 'empty entry', vacuums: [alpha], saved: ['', 'SN-ALPHA'] },
			{ label: 'repeated entries', vacuums: [alpha, beta], saved: ['SN-BETA', 'SN-BETA', 'duid-beta'] },
			{
				label: 'same name and model',
				vacuums: [makeVacuum('Kitchen', 'duid-k1', 'SN-K1'), makeVacuum('Kitchen', 'duid-k2', 'SN-K2')],
				saved: ['duid-k2', 'SN-K1', 'SN-K2'],
			},
			{
				label: 'everything mixed',
				vacuums: [alpha, beta, unsupportedGamma],
				saved: ['duid-beta', '', 'SN-GAMMA', 'SN-NEW', 'SN-ALPHA', 'duid-alpha', 'duid-beta'],
			},
		];

		it.each(cases)(
			'should give every saved entry exactly one option and keep option values unique when $label',
			({ vacuums, saved }) => {
				// Act
				const options = optionsOf(buildVacuumPickerSchema(createShippedSchema(), vacuums, saved));
				const values = options.map((option) => option.const);
				// Assert
				expect(new Set(values).size).toBe(values.length);
				for (const entry of new Set(saved)) {
					expect(values.filter((value) => value === entry)).toHaveLength(1);
				}
			},
		);
	});

	describe('input and repeat calls', () => {
		it('should not mutate the input schema', () => {
			// Arrange
			const shipped = createShippedSchema();
			const snapshot = structuredClone(shipped);
			// Act
			const result = buildVacuumPickerSchema(shipped, [alpha, beta], ['SN-OLD', 'duid-beta']);
			// Assert
			expect(shipped).toEqual(snapshot);
			expect(result).not.toBe(shipped);
		});

		it('should give the same result when the builder runs on its own output', () => {
			// Arrange
			const vacuums = [alpha, beta];
			const saved = ['duid-alpha', 'SN-OLD'];
			const once = buildVacuumPickerSchema(createShippedSchema(), vacuums, saved);
			// Act
			const twice = buildVacuumPickerSchema(once, vacuums, saved);
			// Assert
			expect(twice).toEqual(once);
		});
	});

	describe('model name picker', () => {
		it('should apply the name picker to the deviceProductNames serialNumber of the shipped schema file', () => {
			// Arrange
			const shipped = loadShippedSchema();
			// Act
			const result = buildVacuumPickerSchema(shipped, [alpha], [], namePickerSettings([]));
			// Assert
			expect(serialFieldOf(shipped)).not.toHaveProperty('oneOf');
			expect(serialFieldOf(result)).toEqual({
				type: 'string',
				title: 'Vacuum',
				description: 'Pick the vacuum this model name is for.',
				oneOf: [{ const: 'SN-ALPHA', title: 'Alpha' }],
			});
		});

		it('should add no ui:* key to the serial field', () => {
			// Act
			const result = buildVacuumPickerSchema(loadShippedSchema(), [alpha], [], namePickerSettings([]));
			// Assert
			expect(Object.keys(serialFieldOf(result)).filter((key) => key.startsWith('ui:'))).toEqual([]);
		});

		it('should keep productName and required on the row unchanged', () => {
			// Arrange
			const shipped = loadShippedSchema();
			// Act
			const result = buildVacuumPickerSchema(shipped, [alpha], [], namePickerSettings([]));
			// Assert
			expect(rowItemOf(result).properties['productName']).toEqual(rowItemOf(shipped).properties['productName']);
			expect(rowItemOf(result).required).toEqual(rowItemOf(shipped).required);
		});

		it('should offer each supported vacuum by serial number with its name as title', () => {
			// Act
			const result = pickerOptionsFor([alpha, beta], []);
			// Assert
			expect(result).toEqual([
				{ const: 'SN-ALPHA', title: 'Alpha' },
				{ const: 'SN-BETA', title: 'Beta' },
			]);
		});

		it('should value a vacuum with no serial number by its DUID', () => {
			// Arrange
			const noSerial = makeVacuum('Alpha', 'duid-alpha', '');
			// Act
			const result = pickerOptionsFor([noSerial], []);
			// Assert
			expect(result).toEqual([{ const: 'duid-alpha', title: 'Alpha' }]);
		});

		it('should not offer an unsupported vacuum', () => {
			// Act
			const result = pickerOptionsFor([alpha, unsupportedGamma], []);
			// Assert
			expect(result).toEqual([{ const: 'SN-ALPHA', title: 'Alpha' }]);
		});

		it('should add no extra option for a saved serial that is the current serial number', () => {
			// Act
			const result = pickerOptionsFor([alpha], [{ serialNumber: 'SN-ALPHA', productName: 'Kitchen' }]);
			// Assert
			expect(result).toEqual([{ const: 'SN-ALPHA', title: 'Alpha' }]);
		});

		it('should keep the serial option and offer a saved DUID as an old entry that is not used', () => {
			// Act
			const result = pickerOptionsFor([alpha], [{ serialNumber: 'duid-alpha', productName: 'Kitchen' }]);
			// Assert
			expect(result).toEqual([
				{ const: 'SN-ALPHA', title: 'Alpha' },
				{ const: 'duid-alpha', title: 'Alpha (old entry by device ID, not used)' },
			]);
		});

		it('should label a saved serial of an unsupported vacuum as not supported', () => {
			// Act
			const result = pickerOptionsFor([alpha, unsupportedGamma], [{ serialNumber: 'SN-GAMMA', productName: 'Old' }]);
			// Assert
			expect(result).toEqual([
				{ const: 'SN-ALPHA', title: 'Alpha' },
				{ const: 'SN-GAMMA', title: 'Gamma (not supported)' },
			]);
		});

		it('should name an unknown saved serial with a counter', () => {
			// Act
			const result = pickerOptionsFor(
				[alpha],
				[
					{ serialNumber: 'SN-OLD-1', productName: 'One' },
					{ serialNumber: 'SN-OLD-2', productName: 'Two' },
				],
			);
			// Assert
			expect(result).toEqual([
				{ const: 'SN-ALPHA', title: 'Alpha' },
				{ const: 'SN-OLD-1', title: 'Unknown vacuum 1 (not in your account)' },
				{ const: 'SN-OLD-2', title: 'Unknown vacuum 2 (not in your account)' },
			]);
		});

		it('should offer an empty saved serial as an option to pick a vacuum', () => {
			// Act
			const result = pickerOptionsFor([alpha], [{ serialNumber: '', productName: 'Blank' }]);
			// Assert
			expect(result).toEqual([
				{ const: 'SN-ALPHA', title: 'Alpha' },
				{ const: '', title: 'Empty entry (pick a vacuum)' },
			]);
		});

		it('should give each repeated saved serial exactly one option', () => {
			// Arrange
			const rows = [
				{ serialNumber: 'SN-OLD', productName: 'One' },
				{ serialNumber: 'SN-OLD', productName: 'Two' },
				{ serialNumber: 'SN-ALPHA', productName: 'Three' },
				{ serialNumber: 'SN-ALPHA', productName: 'Four' },
			];
			// Act
			const values = pickerOptionsFor([alpha], rows).map((option) => option.const);
			// Assert
			expect(new Set(values).size).toBe(values.length);
			expect(values.filter((value) => value === 'SN-OLD')).toHaveLength(1);
			expect(values.filter((value) => value === 'SN-ALPHA')).toHaveLength(1);
		});

		it('should keep the picker with only the supported options when deviceProductNames is not a list', () => {
			// Act
			const result = pickerOptionsFor([alpha], 'not a list');
			// Assert
			expect(result).toEqual([{ const: 'SN-ALPHA', title: 'Alpha' }]);
		});

		it('should skip rows that are not objects or have no string serialNumber without throwing', () => {
			// Act
			const result = pickerOptionsFor([alpha], [null, 'SN-ALPHA', { productName: 'No serial' }, { serialNumber: 42 }]);
			// Assert
			expect(result).toEqual([{ const: 'SN-ALPHA', title: 'Alpha' }]);
		});

		it('should still build the options when overrideMatterConfiguration is off', () => {
			// Act
			const result = pickerOptionsFor([alpha], [{ serialNumber: 'SN-OLD', productName: 'Old' }], false);
			// Assert
			expect(result).toEqual([
				{ const: 'SN-ALPHA', title: 'Alpha' },
				{ const: 'SN-OLD', title: 'Unknown vacuum 1 (not in your account)' },
			]);
		});

		it('should leave the serial field as shipped when settings are omitted', () => {
			// Arrange
			const shipped = loadShippedSchema();
			// Act
			const result = buildVacuumPickerSchema(shipped, [alpha], []);
			// Assert
			expect(serialFieldOf(result)).toEqual(serialFieldOf(shipped));
			expect(serialFieldOf(result)).not.toHaveProperty('oneOf');
		});
	});

	describe('model-specific settings', () => {
		const rows: { label: string; vacuums: PickerVacuum[]; settings: PickerSettings; shown: string[] }[] = [
			{ label: 'a Q7 only with all settings off', vacuums: [q7], settings: NOTHING_ON, shown: [] },
			{
				label: 'a Q10 only',
				vacuums: [q10],
				settings: NOTHING_ON,
				shown: ['homeApp.enableFilterMonitoring', 'advanced.enableEstimatedEndTime'],
			},
			{
				label: 'a V1 only',
				vacuums: [v1],
				settings: NOTHING_ON,
				shown: [...MODEL_KEYS].map(({ section, key }) => `${section}.${key}`),
			},
			{
				label: 'an L01 only',
				vacuums: [l01],
				settings: NOTHING_ON,
				shown: ['homeApp.enableFilterMonitoring', 'advanced.enableEstimatedEndTime'],
			},
			{
				label: 'a Q7 and a V1',
				vacuums: [q7, v1],
				settings: NOTHING_ON,
				shown: [...MODEL_KEYS].map(({ section, key }) => `${section}.${key}`),
			},
			{
				label: 'a Q7 with filter monitoring on',
				vacuums: [q7],
				settings: asType<PickerSettings>({ homeApp: { enableFilterMonitoring: true } }),
				shown: ['homeApp.enableFilterMonitoring'],
			},
			{
				label: 'a Q7 with estimated finish time on',
				vacuums: [q7],
				settings: asType<PickerSettings>({ advanced: { enableEstimatedEndTime: true } }),
				shown: ['advanced.enableEstimatedEndTime'],
			},
			{
				label: 'a Q7 with room progress on',
				vacuums: [q7],
				settings: asType<PickerSettings>({ advanced: { enablePersistCleaningState: true } }),
				shown: ['advanced.enablePersistCleaningState'],
			},
			{
				label: 'a Q7 and an unsupported V1 vacuum',
				vacuums: [q7, makeVacuum('Gamma', 'duid-g', 'SN-G', 'other.device.model', '1.0')],
				settings: NOTHING_ON,
				shown: [],
			},
			{
				label: 'a vacuum with an empty protocol',
				vacuums: [noProtocol],
				settings: NOTHING_ON,
				shown: [...MODEL_KEYS].map(({ section, key }) => `${section}.${key}`),
			},
		];

		it.each(rows)(
			'should show only the settings the listed vacuums can use when $label',
			({ vacuums, settings, shown }) => {
				// Act
				const result = buildVacuumPickerSchema(loadShippedSchema(), vacuums, [], settings);
				// Assert
				expect(shownSettings(result)).toEqual(shown);
			},
		);

		it('should return the same reference and show everything when no supported vacuum is listed', () => {
			// Arrange
			const shipped = loadShippedSchema();
			// Act
			const result = buildVacuumPickerSchema(shipped, [unsupportedGamma], [], NOTHING_ON);
			// Assert
			expect(result).toBe(shipped);
			expect(shownSettings(result)).toHaveLength(MODEL_KEYS.length);
		});

		it('should show every setting when settings are omitted', () => {
			// Act
			const result = buildVacuumPickerSchema(loadShippedSchema(), [q7], []);
			// Assert
			expect(shownSettings(result)).toHaveLength(MODEL_KEYS.length);
		});

		it('should not mutate the shipped schema when hiding settings', () => {
			// Arrange
			const shipped = loadShippedSchema();
			const snapshot = structuredClone(shipped);
			// Act
			buildVacuumPickerSchema(shipped, [q7], [], NOTHING_ON);
			// Assert
			expect(shipped).toEqual(snapshot);
		});

		it('should give the same result when hiding runs on its own output', () => {
			// Arrange
			const once = buildVacuumPickerSchema(loadShippedSchema(), [q7, q10], [], NOTHING_ON);
			// Act
			const twice = buildVacuumPickerSchema(once, [q7, q10], [], NOTHING_ON);
			// Assert
			expect(twice).toEqual(once);
		});
	});

	describe('newer schema parts survive on the shipped file', () => {
		it.each(['authentication', 'cleanModes', 'email', 'troubleshooting'])(
			'should keep %s exactly as shipped when only a Q7 vacuum is listed',
			(section) => {
				// Arrange
				const shipped = loadShippedSchema();
				// Act
				const result = buildVacuumPickerSchema(shipped, [q7], [], NOTHING_ON);
				// Assert
				expect(propertiesOf(result)[section]).toEqual(propertiesOf(shipped)[section]);
			},
		);

		it('should keep advanced ui:order and the enableReachability dependency as shipped', () => {
			// Arrange
			const shipped = loadShippedSchema();
			// Act
			const result = buildVacuumPickerSchema(shipped, [q7], [], NOTHING_ON);
			// Assert
			const advanced = asType<Record<string, unknown>>(propertiesOf(result)['advanced']);
			const shippedAdvanced = asType<Record<string, unknown>>(propertiesOf(shipped)['advanced']);
			expect(advanced['ui:order']).toEqual(shippedAdvanced['ui:order']);
			expect(advanced['dependencies']).toEqual(shippedAdvanced['dependencies']);
		});
	});
});

describe('buildVacuumPickerSchema with unusual input', () => {
	it('should offer one option when two vacuums share a serial number', () => {
		// Arrange
		const twin = makeVacuum('Twin', 'duid-twin', 'SN-ALPHA');
		// Act
		const result = buildVacuumPickerSchema(createShippedSchema(), [alpha, twin], []);
		// Assert
		expect(optionsOf(result)).toEqual([{ const: 'SN-ALPHA', title: 'Alpha' }]);
	});

	it('should still build the list and add no sections when the schema has no naming or model settings', () => {
		// Arrange
		const settings = asType<PickerSettings>({ deviceNaming: { overrideMatterConfiguration: true } });
		// Act
		const result = buildVacuumPickerSchema(createShippedSchema(), [q7], [], settings);
		// Assert
		expect(optionsOf(result)).toEqual([{ const: 'SN-Q7', title: 'Kitchen' }]);
		expect(Object.keys(propertiesOf(result))).toEqual(['devices']);
	});
});

describe('publishVacuumPicker', () => {
	let log: AnsiLogger;

	function createPlatform(overrides: Partial<PickerPlatform> = {}): PickerPlatform {
		return asPartial<PickerPlatform>({
			getSchema: vi.fn().mockResolvedValue(createShippedSchema()),
			setSchema: vi.fn(),
			...overrides,
		});
	}

	beforeEach(() => {
		vi.clearAllMocks();
		log = createMockLogger();
	});

	it('should call setSchema once with the dropdown when getSchema resolves', async () => {
		// Arrange
		const platform = createPlatform();
		// Act
		await publishVacuumPicker(platform, [alpha], [], log);
		// Assert
		expect(platform.setSchema).toHaveBeenCalledTimes(1);
		expect(optionsOf(vi.mocked(platform.setSchema).mock.calls[0][0])).toEqual([{ const: 'SN-ALPHA', title: 'Alpha' }]);
		expect(log.warn).not.toHaveBeenCalled();
	});

	it('should publish the schema with the settings hidden when settings are passed', async () => {
		// Arrange
		const platform = createPlatform({ getSchema: vi.fn().mockResolvedValue(loadShippedSchema()) });
		// Act
		await publishVacuumPicker(platform, [q7], [], log, NOTHING_ON);
		// Assert
		expect(platform.setSchema).toHaveBeenCalledTimes(1);
		expect(shownSettings(vi.mocked(platform.setSchema).mock.calls[0][0])).toEqual([]);
	});

	it('should not call getSchema or setSchema when no supported vacuum is listed', async () => {
		// Arrange
		const platform = createPlatform();
		// Act
		await publishVacuumPicker(platform, [unsupportedGamma], [], log);
		// Assert
		expect(platform.getSchema).not.toHaveBeenCalled();
		expect(platform.setSchema).not.toHaveBeenCalled();
	});

	it('should resolve, call getSchema three times and warn once when getSchema rejects every time', async () => {
		// Arrange
		const platform = createPlatform({ getSchema: vi.fn().mockRejectedValue(new Error('no response')) });
		// Act
		await expect(publishVacuumPicker(platform, [alpha], [], log)).resolves.toBeUndefined();
		// Assert
		expect(platform.getSchema).toHaveBeenCalledTimes(3);
		expect(platform.setSchema).not.toHaveBeenCalled();
		expect(log.warn).toHaveBeenCalledTimes(1);
		expect(log.warn).toHaveBeenCalledWith(expect.stringContaining('no response'));
	});

	it('should warn once with no schema returned when getSchema returns undefined every time', async () => {
		// Arrange
		const platform = createPlatform({ getSchema: vi.fn().mockResolvedValue(undefined) });
		// Act
		await expect(publishVacuumPicker(platform, [alpha], [], log)).resolves.toBeUndefined();
		// Assert
		expect(platform.getSchema).toHaveBeenCalledTimes(3);
		expect(platform.setSchema).not.toHaveBeenCalled();
		expect(log.warn).toHaveBeenCalledTimes(1);
		expect(log.warn).toHaveBeenCalledWith(expect.stringContaining('no schema returned'));
	});

	it('should resolve and warn once when getSchema throws synchronously on every try', async () => {
		// Arrange
		const platform = createPlatform({
			getSchema: vi.fn(() => {
				throw new Error('sync failure');
			}),
		});
		// Act
		await expect(publishVacuumPicker(platform, [alpha], [], log)).resolves.toBeUndefined();
		// Assert
		expect(platform.getSchema).toHaveBeenCalledTimes(3);
		expect(log.warn).toHaveBeenCalledTimes(1);
	});

	it('should succeed without a warning when getSchema rejects once and then resolves', async () => {
		// Arrange
		const getSchema = vi.fn().mockRejectedValueOnce(new Error('slow')).mockResolvedValue(createShippedSchema());
		const platform = createPlatform({ getSchema });
		// Act
		await publishVacuumPicker(platform, [alpha], [], log);
		// Assert
		expect(getSchema).toHaveBeenCalledTimes(2);
		expect(platform.setSchema).toHaveBeenCalledTimes(1);
		expect(log.warn).not.toHaveBeenCalled();
	});

	it('should succeed without a warning when getSchema returns undefined once and then a schema', async () => {
		// Arrange
		const getSchema = vi.fn().mockResolvedValueOnce(undefined).mockResolvedValue(createShippedSchema());
		const platform = createPlatform({ getSchema });
		// Act
		await publishVacuumPicker(platform, [alpha], [], log);
		// Assert
		expect(getSchema).toHaveBeenCalledTimes(2);
		expect(platform.setSchema).toHaveBeenCalledTimes(1);
		expect(log.warn).not.toHaveBeenCalled();
	});

	it('should resolve and warn once without retrying when setSchema throws', async () => {
		// Arrange
		const platform = createPlatform({
			setSchema: vi.fn(() => {
				throw new Error('publish failed');
			}),
		});
		// Act
		await expect(publishVacuumPicker(platform, [alpha], [], log)).resolves.toBeUndefined();
		// Assert
		expect(platform.getSchema).toHaveBeenCalledTimes(1);
		expect(log.warn).toHaveBeenCalledTimes(1);
		expect(log.warn).toHaveBeenCalledWith(expect.stringContaining('publish failed'));
	});

	it('should not put vacuum names, serials or DUIDs in the warning', async () => {
		// Arrange
		const secret = makeVacuum('Secret Kitchen', 'duid-secret-1', 'SN-SECRET-1');
		const platform = createPlatform({
			setSchema: vi.fn(() => {
				throw new Error('publish failed');
			}),
		});
		// Act
		await publishVacuumPicker(platform, [secret], ['SN-SECRET-1', 'duid-secret-1'], log);
		// Assert
		const warning = vi.mocked(log.warn).mock.calls[0][0];
		expect(warning).not.toContain('Secret Kitchen');
		expect(warning).not.toContain('SN-SECRET-1');
		expect(warning).not.toContain('duid-secret-1');
	});
});
