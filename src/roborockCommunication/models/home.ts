import type { RoomEntity } from '../../core/domain/entities/Room.js';
import type { Device } from './device.js';
import type { Product } from './product.js';

export interface Home {
	id: number;
	name: string;
	products: Product[];
	devices: Device[];
	receivedDevices: Device[];
	rooms: RoomEntity[];
}
