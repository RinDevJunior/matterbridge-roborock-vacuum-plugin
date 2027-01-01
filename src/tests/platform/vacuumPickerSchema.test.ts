import type { MatterbridgeDynamicPlatform } from 'matterbridge';
import type { AnsiLogger } from 'matterbridge/logger';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { PlatformSchema } from '../../platform/schemaWatcher.js';
import { buildVacuumPickerSchema, type PickerVacuum, publishVacuumPicker } from '../../platform/vacuumPickerSchema.js';
import { DeviceModel } from '../../roborockCommunication/models/deviceModel.js';
import type { DeviceSpecs } from '../../roborockCommunication/models/index.js';
import { asPartial, asType, createMockLogger } from '../helpers/testUtils.js';

interface PickerOption {
	const: string;
	title: string;
}

type PickerPlatform = Pick<MatterbridgeDynamicPlatform, 'getSchema' | 'setSchema'>;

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

function makeVacuum(name: string, duid: string, sn: string, model: string = DeviceModel.S7): PickerVacuum {
	return asPartial<PickerVacuum>({
		name,
		duid,
		sn,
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

function optionsOf(schema: PlatformSchema): PickerOption[] {
	return asType<{ oneOf: PickerOption[] }>(whiteListOf(schema)['items']).oneOf;
}

const alpha = makeVacuum('Alpha', 'duid-alpha', 'SN-ALPHA');
const beta = makeVacuum('Beta', 'duid-beta', 'SN-BETA');
const unsupportedGamma = makeVacuum('Gamma', 'duid-gamma', 'SN-GAMMA', 'other.device.model');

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

		it('should not add enum to items so the form shows titles', () => {
			// Act
			const result = buildVacuumPickerSchema(createShippedSchema(), [alpha], []);
			// Assert
			expect(Object.hasOwn(asType<Record<string, unknown>>(whiteListOf(result)['items']), 'enum')).toBe(false);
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
