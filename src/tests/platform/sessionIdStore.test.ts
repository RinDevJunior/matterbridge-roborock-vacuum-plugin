import crypto from 'node:crypto';

import type { AnsiLogger } from 'matterbridge/logger';
import type NodePersist from 'node-persist';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getOrCreateSessionId } from '../../platform/sessionIdStore.js';
import { createMockLocalStorage, createMockLogger } from '../helpers/testUtils.js';

describe('getOrCreateSessionId', () => {
	let log: AnsiLogger;
	let persist: NodePersist.LocalStorage;

	beforeEach(() => {
		vi.clearAllMocks();
		log = createMockLogger();
		persist = createMockLocalStorage({
			getItem: vi.fn().mockResolvedValue(undefined),
			setItem: vi.fn().mockResolvedValue(undefined),
		});
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('should generate, persist and return a new id when no cached sessionId exists', async () => {
		// Arrange
		const randomUUIDSpy = vi.spyOn(crypto, 'randomUUID').mockReturnValue('11111111-2222-3333-4444-555555555555');
		// Act
		const result = await getOrCreateSessionId(persist, log);
		// Assert
		expect(randomUUIDSpy).toHaveBeenCalledTimes(1);
		expect(result).toBe('11111111-2222-3333-4444-555555555555');
		expect(persist.setItem).toHaveBeenCalledWith('sessionId', '11111111-2222-3333-4444-555555555555');
		expect(log.debug).toHaveBeenCalledWith('Generated new sessionId:', '11111111-2222-3333-4444-555555555555');
	});

	it('should return the cached sessionId without persisting when one already exists', async () => {
		// Arrange
		persist = createMockLocalStorage({
			getItem: vi.fn().mockResolvedValue('cached-session'),
			setItem: vi.fn().mockResolvedValue(undefined),
		});
		const randomUUIDSpy = vi.spyOn(crypto, 'randomUUID');
		// Act
		const result = await getOrCreateSessionId(persist, log);
		// Assert
		expect(result).toBe('cached-session');
		expect(persist.setItem).not.toHaveBeenCalled();
		expect(randomUUIDSpy).not.toHaveBeenCalled();
		expect(log.debug).toHaveBeenCalledWith('Using cached sessionId:', 'cached-session');
	});

	it('should generate a new id when the cached sessionId is an empty string', async () => {
		// Arrange
		persist = createMockLocalStorage({
			getItem: vi.fn().mockResolvedValue(''),
			setItem: vi.fn().mockResolvedValue(undefined),
		});
		vi.spyOn(crypto, 'randomUUID').mockReturnValue('aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee');
		// Act
		const result = await getOrCreateSessionId(persist, log);
		// Assert
		expect(result).toBe('aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee');
		expect(persist.setItem).toHaveBeenCalledWith('sessionId', 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee');
	});
});
