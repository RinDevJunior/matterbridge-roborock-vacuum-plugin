import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { RoborockPluginPlatformConfig } from '../../model/RoborockPluginPlatformConfig.js';
import { normalizeSettings } from '../../platform/settingsNormalizer.js';
import { asType, createMockLogger } from '../helpers/testUtils.js';

function createConfig(
	refreshInterval: unknown,
	deviceNaming?: { matterVendorId?: unknown; matterProductId?: unknown },
): RoborockPluginPlatformConfig {
	return asType<RoborockPluginPlatformConfig>({
		name: 'matterbridge-roborock-vacuum-plugin',
		advanced: { refreshInterval },
		deviceNaming,
	});
}

function firstWarnText(logger: ReturnType<typeof createMockLogger>): string {
	return vi.mocked(logger.warn).mock.calls[0]?.[0] ?? '';
}

describe('normalizeSettings', () => {
	let mockLogger: ReturnType<typeof createMockLogger>;

	beforeEach(() => {
		vi.clearAllMocks();
		mockLogger = createMockLogger();
	});

	describe('advanced.refreshInterval', () => {
		it('should raise refreshInterval to 30 and warn once when value is 10', () => {
			// Arrange
			const config = createConfig(10);
			// Act
			normalizeSettings(config, mockLogger);
			// Assert
			expect(config.advanced.refreshInterval).toBe(30);
			expect(mockLogger.warn).toHaveBeenCalledOnce();
		});

		it('should raise refreshInterval to 30 when value is 29.9', () => {
			// Arrange
			const config = createConfig(29.9);
			// Act
			normalizeSettings(config, mockLogger);
			// Assert
			expect(config.advanced.refreshInterval).toBe(30);
			expect(mockLogger.warn).toHaveBeenCalledOnce();
		});

		it.each([30, 60])('should keep refreshInterval %s unchanged and not warn', (value) => {
			// Arrange
			const config = createConfig(value);
			// Act
			normalizeSettings(config, mockLogger);
			// Assert
			expect(config.advanced.refreshInterval).toBe(value);
			expect(mockLogger.warn).not.toHaveBeenCalled();
		});

		it('should leave refreshInterval undefined and not warn', () => {
			// Arrange
			const config = createConfig(undefined);
			// Act
			normalizeSettings(config, mockLogger);
			// Assert
			expect(config.advanced.refreshInterval).toBeUndefined();
			expect(mockLogger.warn).not.toHaveBeenCalled();
		});

		it.each(['abc', NaN, Infinity, -5, 0])(
			'should set refreshInterval to 30 and warn once when value is %s',
			(value) => {
				// Arrange
				const config = createConfig(value);
				// Act
				normalizeSettings(config, mockLogger);
				// Assert
				expect(config.advanced.refreshInterval).toBe(30);
				expect(mockLogger.warn).toHaveBeenCalledOnce();
			},
		);

		it('should name "Check for updates every (seconds)" in the warning', () => {
			// Arrange
			const config = createConfig(5);
			// Act
			normalizeSettings(config, mockLogger);
			// Assert
			expect(firstWarnText(mockLogger)).toContain('Check for updates every (seconds)');
		});

		it('should not include the raw bad value in the warning text', () => {
			// Arrange
			const config = createConfig('abc');
			// Act
			normalizeSettings(config, mockLogger);
			// Assert
			expect(firstWarnText(mockLogger)).not.toContain('abc');
		});
	});

	describe('deviceNaming ids', () => {
		it.each([0, 65536, 1.5, 'abc', NaN, -1])(
			'should set matterVendorId to 65521 and warn naming Vendor Id when value is %s',
			(value) => {
				// Arrange
				const config = createConfig(60, { matterVendorId: value });
				// Act
				normalizeSettings(config, mockLogger);
				// Assert
				expect(config.deviceNaming.matterVendorId).toBe(65521);
				expect(mockLogger.warn).toHaveBeenCalledOnce();
				expect(firstWarnText(mockLogger)).toContain('Vendor Id');
			},
		);

		it.each([1, 65535, 65521, 123])('should keep matterVendorId %s unchanged and not warn', (value) => {
			// Arrange
			const config = createConfig(60, { matterVendorId: value });
			// Act
			normalizeSettings(config, mockLogger);
			// Assert
			expect(config.deviceNaming.matterVendorId).toBe(value);
			expect(mockLogger.warn).not.toHaveBeenCalled();
		});

		it.each([0, 65536, 1.5, 'abc', NaN, -1])(
			'should set matterProductId to 32768 and warn naming Product Id when value is %s',
			(value) => {
				// Arrange
				const config = createConfig(60, { matterProductId: value });
				// Act
				normalizeSettings(config, mockLogger);
				// Assert
				expect(config.deviceNaming.matterProductId).toBe(32768);
				expect(mockLogger.warn).toHaveBeenCalledOnce();
				expect(firstWarnText(mockLogger)).toContain('Product Id');
			},
		);

		it.each([1, 65535, 32768, 456])('should keep matterProductId %s unchanged and not warn', (value) => {
			// Arrange
			const config = createConfig(60, { matterProductId: value });
			// Act
			normalizeSettings(config, mockLogger);
			// Assert
			expect(config.deviceNaming.matterProductId).toBe(value);
			expect(mockLogger.warn).not.toHaveBeenCalled();
		});

		it('should leave the ids undefined and not warn when they are missing', () => {
			// Arrange
			const config = createConfig(60, {});
			// Act
			normalizeSettings(config, mockLogger);
			// Assert
			expect(config.deviceNaming.matterVendorId).toBeUndefined();
			expect(config.deviceNaming.matterProductId).toBeUndefined();
			expect(mockLogger.warn).not.toHaveBeenCalled();
		});

		it('should warn once per field when vendor and product are both invalid', () => {
			// Arrange
			const config = createConfig(60, { matterVendorId: 0, matterProductId: 70000 });
			// Act
			normalizeSettings(config, mockLogger);
			// Assert
			expect(mockLogger.warn).toHaveBeenCalledTimes(2);
		});

		it('should warn exactly three times when refresh interval and both ids are bad', () => {
			// Arrange
			const config = createConfig(5, { matterVendorId: 0, matterProductId: 70000 });
			// Act
			normalizeSettings(config, mockLogger);
			// Assert
			expect(mockLogger.warn).toHaveBeenCalledTimes(3);
		});

		it.each(['abc', 99999])('should not include raw value %s in any warning text', (value) => {
			// Arrange
			const config = createConfig(60, { matterVendorId: value, matterProductId: value });
			// Act
			normalizeSettings(config, mockLogger);
			// Assert
			const warnings = vi.mocked(mockLogger.warn).mock.calls.map((call) => call[0]);
			expect(warnings.length).toBeGreaterThan(0);
			for (const message of warnings) {
				expect(message).not.toContain(`${value}`);
			}
		});
	});

	describe('missing sections', () => {
		it('should not throw or warn when deviceNaming and advanced are both missing', () => {
			// Arrange
			const config = asType<RoborockPluginPlatformConfig>({ name: 'matterbridge-roborock-vacuum-plugin' });
			// Act
			const act = (): void => normalizeSettings(config, mockLogger);
			// Assert
			expect(act).not.toThrow();
			expect(mockLogger.warn).not.toHaveBeenCalled();
		});

		it('should not throw or warn when deviceNaming is missing but advanced is valid', () => {
			// Arrange
			const config = asType<RoborockPluginPlatformConfig>({
				name: 'matterbridge-roborock-vacuum-plugin',
				advanced: { refreshInterval: 60 },
			});
			// Act
			const act = (): void => normalizeSettings(config, mockLogger);
			// Assert
			expect(act).not.toThrow();
			expect(mockLogger.warn).not.toHaveBeenCalled();
		});
	});
});
