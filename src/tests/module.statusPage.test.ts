import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
	createDefaultSettingsSections,
	type RoborockPluginPlatformConfig,
} from '../model/RoborockPluginPlatformConfig.js';
import { RoborockMatterbridgePlatform } from '../module.js';
import {
	asPartial,
	createMockLocalStorage,
	createMockLogger,
	createMockMatterbridge,
	setReadOnlyProperty,
} from './helpers/testUtils.js';

describe('RoborockMatterbridgePlatform - start finished flag', () => {
	let platform: RoborockMatterbridgePlatform;

	beforeEach(() => {
		vi.clearAllMocks();
		const config = asPartial<RoborockPluginPlatformConfig>({
			name: 'Test',
			authentication: {
				username: 'u@example.com',
				password: 'pass',
				region: 'US',
				authenticationMethod: 'Password',
			},
			...createDefaultSettingsSections(),
		});
		platform = new RoborockMatterbridgePlatform(createMockMatterbridge(), createMockLogger(), config);
		setReadOnlyProperty(platform, 'ready', Promise.resolve());
		setReadOnlyProperty(platform, 'persist', createMockLocalStorage({ getItem: vi.fn().mockReturnValue(undefined) }));
		vi.spyOn(platform, 'getSchema').mockResolvedValue(undefined);
	});

	afterEach(async () => {
		await platform.onShutdown();
	});

	it('should reject with the same error and still count the start as finished', async () => {
		const error = new Error('start broke');
		vi.spyOn(platform.discovery, 'discoverDevices').mockRejectedValue(error);

		await expect(platform.onStart()).rejects.toBe(error);

		expect(platform.state.isStartFinished).toBe(true);
	});

	it('should be unfinished while the start waits and finished after it', async () => {
		let release: (value: boolean) => void = () => undefined;
		const discover = vi.spyOn(platform.discovery, 'discoverDevices').mockReturnValue(
			new Promise<boolean>((resolve) => {
				release = resolve;
			}),
		);

		const start = platform.onStart();
		await vi.waitFor(() => expect(discover).toHaveBeenCalled());
		const whileWaiting = platform.state.isStartFinished;
		release(false);
		await start;

		expect(whileWaiting).toBe(false);
		expect(platform.state.isStartFinished).toBe(true);
	});

	it('should reset the flag on shutdown', async () => {
		vi.spyOn(platform.discovery, 'discoverDevices').mockResolvedValue(false);
		await platform.onStart();

		await platform.onShutdown();

		expect(platform.state.isStartFinished).toBe(false);
	});
});
