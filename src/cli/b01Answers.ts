import { Q7PropRequestCode, Q7RequestCode, Q7RequestMethod } from '../roborockCommunication/enums/Q7RequestCode.js';
import { Q10RequestCode } from '../roborockCommunication/enums/Q10RequestCode.js';
import type { ResponseMessage } from '../roborockCommunication/models/index.js';
import type { DeviceConnection } from '../roborockCommunication/routing/deviceConnection.js';
import { waitForPush } from './waitForPush.js';

export interface B01Floor {
	id: number;
	name: string;
	isActive: boolean;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

// Only these: a full Q10 message can hold network data
const Q10_STATUS_CODES: readonly Q10RequestCode[] = [
	Q10RequestCode.state,
	Q10RequestCode.error_code,
	Q10RequestCode.battery,
	Q10RequestCode.charge_status,
	Q10RequestCode.fan_power,
	Q10RequestCode.water_box_mode,
	Q10RequestCode.cleaning_reference,
	Q10RequestCode.clean_task_type,
	Q10RequestCode.clean_time,
	Q10RequestCode.clean_area,
	Q10RequestCode.clean_progress,
];
const Q7_STATUS_NAMES: readonly string[] = Object.values(Q7PropRequestCode);

/** The data of a Q7 answer to one of these methods. */
function readQ7Data(message: ResponseMessage, methods: readonly string[]): Record<string, unknown> | undefined {
	const raw: unknown = message.body?.get(Q7RequestCode.query_response);
	let value: unknown = raw;
	if (typeof raw === 'string') {
		try {
			value = JSON.parse(raw);
		} catch {
			return undefined;
		}
	}
	if (!isRecord(value)) return undefined;

	const { method, data } = value;
	if (typeof method !== 'string' || !methods.includes(method)) return undefined;
	return isRecord(data) ? data : undefined;
}

/** Status values of a Q7 or Q10 message, under the names of their own protocol. */
export function readB01Fields(message: ResponseMessage): Record<string, unknown> {
	const fields: Record<string, unknown> = {};
	for (const code of Q10_STATUS_CODES) {
		const value: unknown = message.body?.get(code);
		if (value !== undefined) fields[Q10RequestCode[code]] = value;
	}

	const data = readQ7Data(message, [Q7RequestMethod.get_prop, 'prop.post']);
	if (data) {
		for (const name of Q7_STATUS_NAMES) {
			if (data[name] !== undefined) fields[name] = data[name];
		}
	}
	return fields;
}

function toFloor(id: unknown, name: unknown, isActive: boolean): B01Floor {
	return { id: typeof id === 'number' ? id : 0, name: typeof name === 'string' ? name : '', isActive };
}

export function parseB01MapList(message: ResponseMessage): B01Floor[] | undefined {
	const mapList = readQ7Data(message, [Q7RequestMethod.get_map_list])?.['map_list'];
	if (Array.isArray(mapList)) {
		return mapList.filter(isRecord).map((entry) => toFloor(entry['id'], entry['name'], entry['cur'] === true));
	}

	const multimap: unknown = message.body?.get(Q10RequestCode.multimap);
	if (!isRecord(multimap) || !Array.isArray(multimap['data'])) return undefined;
	return multimap['data']
		.filter(isRecord)
		.map((entry) => toFloor(entry['mapFlag'] ?? entry['id'], entry['name'], false));
}

/** Asks a Q7 or Q10 vacuum for its status. Its messages can each hold a part, so they are collected. */
export async function askB01Fields(
	connection: DeviceConnection,
	duid: string,
	isComplete: (fields: Readonly<Record<string, unknown>>) => boolean,
): Promise<Record<string, unknown> | undefined> {
	const fields: Record<string, unknown> = {};
	const collected = waitForPush(connection.clientRouter, duid, (message) => {
		Object.assign(fields, readB01Fields(message));
		return isComplete(fields) ? fields : undefined;
	});
	await connection.dispatcher.getDeviceStatus(duid);
	await collected;
	return Object.keys(fields).length > 0 ? fields : undefined;
}
