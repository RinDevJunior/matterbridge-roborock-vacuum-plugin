import { DockType } from '../enums/index.js';

export class DockInfo {
	public readonly dockType: DockType | number;

	constructor(dockType: DockType | number) {
		this.dockType = dockType;
	}
}
