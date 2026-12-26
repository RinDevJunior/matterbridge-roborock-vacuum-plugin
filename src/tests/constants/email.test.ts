import { describe, expect, it } from 'vitest';

import { DEFAULT_SMTP_PORT, MAX_SMTP_PORT, MIN_SMTP_PORT } from '../../constants/index.js';

describe('email constants', () => {
	it('should export SMTP port limits from the constants barrel', () => {
		expect(DEFAULT_SMTP_PORT).toBe(587);
		expect(MIN_SMTP_PORT).toBe(1);
		expect(MAX_SMTP_PORT).toBe(65535);
	});
});
