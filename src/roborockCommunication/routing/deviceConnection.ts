import type { AbstractMessageDispatcher } from '../protocol/dispatcher/abstractMessageDispatcher.js';
import type { ClientRouter } from './clientRouter.js';

export interface DeviceConnection {
	clientRouter: ClientRouter;
	dispatcher: AbstractMessageDispatcher;
}
