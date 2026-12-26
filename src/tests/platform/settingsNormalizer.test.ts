import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { RoborockPluginPlatformConfig } from '../../model/RoborockPluginPlatformConfig.js';
import { normalizeSettings } from '../../platform/settingsNormalizer.js';
import { asType, createMockLogger } from '../helpers/testUtils.js';

function createConfig(
	refreshInterval: unknown,
	matterOverrideSettings?: { matterVendorId?: unknown; matterProductId?: unknown },
): RoborockPluginPlatformConfig {
	return asType<RoborockPluginPlatformConfig>({
		name: 'matterbridge-roborock-vacuum-plugin',
		pluginConfiguration: { refreshInterval },
		advancedFeature: { settings: { matterOverrideSettings } },
	});
}

describe('normalizeSettings', () => {
	let mockLogger: ReturnType<typeof createMockLogger>;

	beforeEach(() => {
		mockLogger = createMockLogger();
	});

	describe('refreshInterval', () => {
		it('should raise refreshInterval to 30 and warn once when value is 10', () => {
			// Arrange
			const config = createConfig(10);
			// Act
			normalizeSettings(config, mockLogger);
			// Assert
			expect(config.pluginConfiguration.refreshInterval).toBe(30);
			expect(mockLogger.warn).toHaveBeenCalledOnce();
		});

		it('should raise refreshInterval to 30 when value is 29.9', () => {
			// Arrange
			const config = createConfig(29.9);
			// Act
			normalizeSettings(config, mockLogger);
			// Assert
			expect(config.pluginConfiguration.refreshInterval).toBe(30);
			expect(mockLogger.warn).toHaveBeenCalledOnce();
		});

		it.each([30, 60])('should keep refreshInterval %s unchanged and not warn', (value) => {
			// Arrange
			const config = createConfig(value);
			// Act
			normalizeSettings(config, mockLogger);
			// Assert
			expect(config.pluginConfiguration.refreshInterval).toBe(value);
			expect(mockLogger.warn).not.toHaveBeenCalled();
		});

		it('should leave refreshInterval undefined and not warn', () => {
			// Arrange
			const config = createConfig(undefined);
			// Act
			normalizeSettings(config, mockLogger);
			// Assert
			expect(config.pluginConfiguration.refreshInterval).toBeUndefined();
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
				expect(config.pluginConfiguration.refreshInterval).toBe(30);
				expect(mockLogger.warn).toHaveBeenCalledOnce();
			},
		);

		it('should not include the raw bad value in the warning text', () => {
			// Arrange
			const config = createConfig('abc');
			// Act
			normalizeSettings(config, mockLogger);
			// Assert
			const message = firstWarnText(mockLogger);
			expect(message).not.toContain('abc');
		});
	});

	describe('matterOverrideSettings', () => {
		it.each([0, 65536, 1.5, 'abc', NaN, -1])(
			'should set matterVendorId to 65521 and warn naming Vendor Id when value is %s',
			(value) => {
				// Arrange
				const config = createConfig(60, { matterVendorId: value });
				// Act
				normalizeSettings(config, mockLogger);
				// Assert
				expect(config.advancedFeature?.settings?.matterOverrideSettings?.matterVendorId).toBe(65521);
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
			expect(config.advancedFeature?.settings?.matterOverrideSettings?.matterVendorId).toBe(value);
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
				expect(config.advancedFeature?.settings?.matterOverrideSettings?.matterProductId).toBe(32768);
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
			expect(config.advancedFeature?.settings?.matterOverrideSettings?.matterProductId).toBe(value);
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

		it('should not throw or warn when matterOverrideSettings is missing', () => {
			// Arrange
			const config = asType<RoborockPluginPlatformConfig>({
				pluginConfiguration: { refreshInterval: 60 },
				advancedFeature: {},
			});
			// Act
			const act = (): void => normalizeSettings(config, mockLogger);
			// Assert
			expect(act).not.toThrow();
			expect(mockLogger.warn).not.toHaveBeenCalled();
		});

		it('should not throw or warn when advancedFeature is missing', () => {
			// Arrange
			const config = asType<RoborockPluginPlatformConfig>({ pluginConfiguration: { refreshInterval: 60 } });
			// Act
			const act = (): void => normalizeSettings(config, mockLogger);
			// Assert
			expect(act).not.toThrow();
			expect(mockLogger.warn).not.toHaveBeenCalled();
		});

		it('should not throw or warn when settings is missing', () => {
			// Arrange
			const config = asType<RoborockPluginPlatformConfig>({
				pluginConfiguration: { refreshInterval: 60 },
				advancedFeature: { settings: undefined },
			});
			// Act
			const act = (): void => normalizeSettings(config, mockLogger);
			// Assert
			expect(act).not.toThrow();
			expect(mockLogger.warn).not.toHaveBeenCalled();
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
				expect(message).not.toContain(String(value));
			}
		});
	});
});

function firstWarnText(logger: ReturnType<typeof createMockLogger>): string {
	return vi.mocked(logger.warn).mock.calls[0]?.[0] ?? '';
}
