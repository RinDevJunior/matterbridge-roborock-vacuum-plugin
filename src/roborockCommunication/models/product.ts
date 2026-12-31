import type { DeviceCategory } from './deviceCategory.js';
import type { DeviceModel } from './deviceModel.js';
import { DeviceSchema } from './deviceSchema.js';

export interface Product {
	id: string;
	name: string;
	model: DeviceModel;
	category: DeviceCategory;
	schema: DeviceSchema[];
}
