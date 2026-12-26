import { DockType } from '../enums/index.js';

export class DockInfo {
	private readonly dockType: DockType | number;

	constructor(dockType: DockType | number) {
		this.dockType = dockType;
	}
}
