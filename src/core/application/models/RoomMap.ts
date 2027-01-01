import { RoomMapping } from './RoomMapping.js';

export interface MapReference {
	id: number;
	name: string | undefined;
}

export class RoomMap {
	constructor(private readonly roomMappings: RoomMapping[]) {}

	public get hasRooms(): boolean {
		return this.roomMappings.length > 0;
	}

	public get rooms(): RoomMapping[] {
		return this.roomMappings;
	}

	public getRooms(map_info: MapReference[], enableMultipleMap = false): RoomMapping[] {
		const mapid = map_info[0]?.id ?? 0;
		return enableMultipleMap
			? this.roomMappings
			: this.roomMappings.filter((room) => room.iot_map_id === undefined || room.iot_map_id === mapid);
	}

	public static empty(): RoomMap {
		return new RoomMap([]);
	}
}
