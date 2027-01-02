import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { waitForPush } from '../../cli/waitForPush.js';
import { Protocol, type ResponseMessage } from '../../roborockCommunication/models/index.js';
import { createFakeRouter } from '../helpers/commandContext.js';

const parse = (message: ResponseMessage): unknown => message.get(Protocol.rpc_response);

describe('waitForPush', () => {
	let fake: ReturnType<typeof createFakeRouter>;

	beforeEach(() => {
		vi.clearAllMocks();
		vi.useFakeTimers();
		fake = createFakeRouter();
	});

	afterEach(() => {
		vi.clearAllTimers();
		vi.useRealTimers();
	});

	it('should return the value and leave no listener or timer when a message matches', async () => {
		const waiting = waitForPush(fake.clientRouter, 'duid-1', parse);

		fake.push('duid-1', { [Protocol.rpc_response]: { result: 'yes' } });

		await expect(waiting).resolves.toEqual({ result: 'yes' });
		expect(fake.listeners.size).toBe(0);
		expect(vi.getTimerCount()).toBe(0);
	});

	it.each([
		['another vacuum', 'duid-2', { [Protocol.rpc_response]: { result: 'yes' } }],
		['a message the parser does not know', 'duid-1', { [Protocol.general_response]: { result: 'yes' } }],
	])('should keep waiting when the message is from %s', async (_case, duid, data) => {
		const settled = vi.fn();
		const waiting = waitForPush(fake.clientRouter, 'duid-1', parse).then(settled);

		fake.push(duid, data);
		await vi.advanceTimersByTimeAsync(5999);

		expect(settled).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(1);
		await waiting;
		expect(settled).toHaveBeenCalledWith(undefined);
	});

	it('should resolve undefined and remove the listener when nothing arrives in time', async () => {
		const waiting = waitForPush(fake.clientRouter, 'duid-1', parse, 100);

		await vi.advanceTimersByTimeAsync(100);

		await expect(waiting).resolves.toBeUndefined();
		expect(fake.listeners.size).toBe(0);
		expect(vi.getTimerCount()).toBe(0);
	});
});
