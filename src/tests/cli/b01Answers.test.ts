import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { askB01Fields, parseB01MapList, readB01Fields } from '../../cli/b01Answers.js';
import { Q7RequestCode } from '../../roborockCommunication/enums/Q7RequestCode.js';
import { Q10RequestCode } from '../../roborockCommunication/enums/Q10RequestCode.js';
import type { Dps } from '../../roborockCommunication/models/dps.js';
import type { HeaderMessage } from '../../roborockCommunication/models/headerMessage.js';
import { Protocol } from '../../roborockCommunication/models/index.js';
import { ResponseBody } from '../../roborockCommunication/models/responseBody.js';
import { ResponseMessage } from '../../roborockCommunication/models/responseMessage.js';
import type { AbstractMessageDispatcher } from '../../roborockCommunication/protocol/dispatcher/abstractMessageDispatcher.js';
import type { DeviceConnection } from '../../roborockCommunication/routing/deviceConnection.js';
import { createFakeRouter } from '../helpers/commandContext.js';
import { asPartial, asType } from '../helpers/testUtils.js';

const message = (data: Record<number, unknown>): ResponseMessage =>
	new ResponseMessage('duid-1', asPartial<HeaderMessage>({}), new ResponseBody(asType<Dps>(data)));
const q7 = (value: unknown) => message({ [Q7RequestCode.query_response]: value });

const BROKEN: [string, ResponseMessage][] = [
	['the JSON is broken', q7('{"method":')],
	['the body is missing', new ResponseMessage('duid-1', asPartial<HeaderMessage>({}), undefined)],
	['the method is wrong', q7({ method: 'service.other', data: { status: 1, map_list: [] } })],
	['the method is not a string', q7({ method: 5, data: { status: 1 } })],
	['data is a list', q7({ method: 'prop.get', data: [1] })],
	['the answer is a number', q7(5)],
	['it is a V1 message', message({ [Protocol.rpc_response]: { result: [{ state: 8 }] } })],
];

describe('readB01Fields', () => {
	it('should read Q10 values under their names and leave out keys outside the list', () => {
		const fields = readB01Fields(
			message({
				[Q10RequestCode.state]: 5,
				[Q10RequestCode.battery]: 0,
				[Q10RequestCode.clean_area]: 12,
				[Q10RequestCode.networkinfo]: { ssid: 'HomeNet' },
			}),
		);

		expect(fields).toEqual({ state: 5, battery: 0, clean_area: 12 });
	});

	it.each(['prop.get', 'prop.post'])('should read a Q7 answer to %s and drop unknown names', (method) => {
		const value = { method, data: { status: 1, quantity: 90, ssid: 'HomeNet' } };

		expect(readB01Fields(q7(value))).toEqual({ status: 1, quantity: 90 });
		expect(readB01Fields(q7(JSON.stringify(value)))).toEqual({ status: 1, quantity: 90 });
	});

	it.each(BROKEN)('should return nothing when %s', (_case, broken) => {
		expect(readB01Fields(broken)).toEqual({});
	});
});

describe('parseB01MapList', () => {
	it('should read a Q7 list with the current floor', () => {
		const data = { map_list: [{ id: 3, name: 'Up', cur: true }, { id: 'x' }, null] };

		expect(parseB01MapList(q7(JSON.stringify({ method: 'service.get_map_list', data })))).toEqual([
			{ id: 3, name: 'Up', isActive: true },
			{ id: 0, name: '', isActive: false },
		]);
	});

	it('should read a Q10 list with mapFlag or id', () => {
		const multimap = { data: [{ mapFlag: 2, id: 9, name: 'Up' }, { id: 4 }, 'junk'] };

		expect(parseB01MapList(message({ [Q10RequestCode.multimap]: multimap }))).toEqual([
			{ id: 2, name: 'Up', isActive: false },
			{ id: 4, name: '', isActive: false },
		]);
	});

	it('should return an empty list when there are no floors', () => {
		expect(parseB01MapList(message({ [Q10RequestCode.multimap]: { data: [] } }))).toEqual([]);
	});

	it.each([...BROKEN, ['the Q10 data is not a list', message({ [Q10RequestCode.multimap]: { data: 1 } })] as const])(
		'should return undefined when %s',
		(_case, broken) => {
			expect(parseB01MapList(broken)).toBeUndefined();
		},
	);
});

describe('askB01Fields', () => {
	let fake: ReturnType<typeof createFakeRouter>;

	beforeEach(() => {
		vi.useFakeTimers();
		fake = createFakeRouter();
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	function connectionWith(getDeviceStatus: () => Promise<void>): DeviceConnection {
		return asType<DeviceConnection>({
			clientRouter: fake.clientRouter,
			dispatcher: asPartial<AbstractMessageDispatcher>({ getDeviceStatus }),
		});
	}

	const isComplete = (fields: Readonly<Record<string, unknown>>) => 'state' in fields && 'battery' in fields;

	it('should merge two messages and stop as soon as it is complete', async () => {
		const connection = connectionWith(async () => {
			fake.push('duid-1', { [Q10RequestCode.state]: 5 });
			fake.push('duid-1', { [Q10RequestCode.battery]: 70 });
		});

		await expect(askB01Fields(connection, 'duid-1', isComplete)).resolves.toEqual({ state: 5, battery: 70 });
		expect(fake.listeners.size).toBe(0);
	});

	it('should return the part that arrived after the timeout', async () => {
		const connection = connectionWith(async () => fake.push('duid-1', { [Q10RequestCode.state]: 5 }));

		const asking = askB01Fields(connection, 'duid-1', isComplete);
		await vi.advanceTimersByTimeAsync(6_000);

		await expect(asking).resolves.toEqual({ state: 5 });
		expect(fake.listeners.size).toBe(0);
	});

	it('should return undefined when nothing arrives', async () => {
		const asking = askB01Fields(
			connectionWith(async () => undefined),
			'duid-1',
			isComplete,
		);
		await vi.advanceTimersByTimeAsync(6_000);

		await expect(asking).resolves.toBeUndefined();
		expect(fake.listeners.size).toBe(0);
	});

	it('should reject and remove the listener after the timeout when the send fails', async () => {
		const connection = connectionWith(async () => {
			throw new Error('send failed');
		});

		await expect(askB01Fields(connection, 'duid-1', isComplete)).rejects.toThrow('send failed');
		await vi.advanceTimersByTimeAsync(6_000);

		expect(fake.listeners.size).toBe(0);
	});
});
