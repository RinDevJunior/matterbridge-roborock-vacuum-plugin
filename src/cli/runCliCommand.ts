import { writeFileSync } from 'node:fs';

import { AnsiLogger } from 'matterbridge/logger';

import { RoborockIoTApi } from '../roborockCommunication/api/iotClient.js';
import type { Device } from '../roborockCommunication/models/index.js';
import type { DeviceConnection } from '../roborockCommunication/routing/deviceConnection.js';
import { connectDevice } from './connection.js';
import type { CliSession } from './types.js';
import type { VacuumCommand } from './vacuumCommands.js';

export async function runCliCommand(
	command: VacuumCommand,
	device: Device,
	session: CliSession,
	options: Record<string, string>,
	logger: AnsiLogger,
): Promise<void> {
	const opened: DeviceConnection[] = [];
	try {
		await command.run({
			device,
			options,
			output: console,
			saveFile: writeFileSync,
			readScenes: () => new RoborockIoTApi(session.userData, logger).getScenes(device.rrHomeId),
			connect: async () => {
				const connection = await connectDevice(device.duid, session, logger, options['local'] === 'true');
				opened.push(connection);
				return connection;
			},
		});
	} finally {
		for (const { clientRouter } of opened) {
			await clientRouter.disconnect();
		}
	}
}
