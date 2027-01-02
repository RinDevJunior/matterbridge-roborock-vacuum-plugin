import { describe, expect, it } from 'vitest';

import { DEFAULT_SMTP_PORT, MAX_SMTP_PORT, MIN_SMTP_PORT, SMTP_PROVIDER_PRESETS } from '../../constants/index.js';

describe('email constants', () => {
	it('should export SMTP port limits from the constants barrel', () => {
		expect(DEFAULT_SMTP_PORT).toBe(587);
		expect(MIN_SMTP_PORT).toBe(1);
		expect(MAX_SMTP_PORT).toBe(65535);
	});

	describe('SMTP_PROVIDER_PRESETS', () => {
		it.each([
			{ provider: 'gmail', host: 'smtp.gmail.com' },
			{ provider: 'icloud', host: 'smtp.mail.me.com' },
		])('should return the STARTTLS 587 preset for $provider', ({ provider, host }) => {
			// Arrange
			// Act
			const preset = SMTP_PROVIDER_PRESETS.get(provider);
			// Assert
			expect(preset).toEqual({ smtpHost: host, smtpPort: 587, smtpSecure: false });
		});

		it.each(['other', 'outlook', ''])('should have no preset for %j', (provider) => {
			// Arrange
			// Act
			const preset = SMTP_PROVIDER_PRESETS.get(provider);
			// Assert
			expect(preset).toBeUndefined();
		});

		it('should list exactly the gmail and icloud presets', () => {
			// Arrange
			// Act
			const providers = [...SMTP_PROVIDER_PRESETS.keys()];
			// Assert
			expect(providers).toEqual(['gmail', 'icloud']);
		});
	});
});
