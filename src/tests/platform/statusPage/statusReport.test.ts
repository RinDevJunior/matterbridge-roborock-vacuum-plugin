import { describe, expect, it } from 'vitest';

import { buildStatusReport } from '../../../platform/statusPage/statusReport.js';
import type { StatusSnapshot, StatusSources } from '../../../platform/statusPage/statusSnapshot.js';
import { asPartial, asType } from '../../helpers/testUtils.js';

describe('buildStatusReport', () => {
	it('should count no floors and no rooms when a vacuum has no room entry', () => {
		// Arrange
		const snapshot = asPartial<StatusSnapshot>({
			vacuums: [
				{
					name: 'Robby',
					model: 'roborock.vacuum.a51',
					state: 'Docked',
					stateTone: 'normal',
					battery: 50,
					connection: { label: 'Local', tone: 'ok' },
					lastHeard: 'just now',
				},
			],
			rooms: [],
			missing: [],
		});
		const sources = asType<StatusSources>({ configManager: {}, matterbridge: {} });

		// Act
		const report = buildStatusReport(snapshot, sources);

		// Assert
		expect(report).toContain('  Floors: 0\n  Rooms: 0');
	});
});
