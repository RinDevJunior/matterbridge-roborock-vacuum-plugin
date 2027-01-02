import { type Mock, vi } from 'vitest';

import type { CommandOutput, VacuumCommandContext } from '../../cli/vacuumCommands.js';
import type { Dps } from '../../roborockCommunication/models/dps.js';
import type { HeaderMessage } from '../../roborockCommunication/models/headerMessage.js';
import type { Device } from '../../roborockCommunication/models/index.js';
import { ResponseBody } from '../../roborockCommunication/models/responseBody.js';
import { ResponseMessage } from '../../roborockCommunication/models/responseMessage.js';
import type { AbstractMessageDispatcher } from '../../roborockCommunication/protocol/dispatcher/abstractMessageDispatcher.js';
import type { ClientRouter } from '../../roborockCommunication/routing/clientRouter.js';
import type { AbstractMessageListener } from '../../roborockCommunication/routing/listeners/abstractMessageListener.js';
import { makeDevice } from './statusSources.js';
import { asPartial, asType } from './testUtils.js';

/** A client router that only keeps listeners, so that a test can push vacuum messages to them. */
export interface FakeRouter {
	router: Record<'registerMessageListener' | 'deregisterMessageListener' | 'disconnect' | 'getSerializeNonce', Mock>;
	clientRouter: ClientRouter;
	listeners: Set<AbstractMessageListener>;
	push: (duid: string, data: Record<number, unknown>) => void;
}

export function createFakeRouter(nonce: Buffer = Buffer.alloc(16, 7)): FakeRouter {
	const listeners = new Set<AbstractMessageListener>();
	const router = {
		registerMessageListener: vi.fn((listener: AbstractMessageListener) => void listeners.add(listener)),
		deregisterMessageListener: vi.fn((listener: AbstractMessageListener) => void listeners.delete(listener)),
		disconnect: vi.fn().mockResolvedValue(undefined),
		getSerializeNonce: vi.fn(() => nonce),
	};
	const push = (duid: string, data: Record<number, unknown>): void => {
		const message = new ResponseMessage(duid, asPartial<HeaderMessage>({}), new ResponseBody(asType<Dps>(data)));
		for (const listener of [...listeners]) void listener.onMessage(message);
	};
	return { router, clientRouter: asType<ClientRouter>(router), listeners, push };
}

export interface ContextOptions {
	device?: Device;
	options?: Record<string, string>;
	dispatcher?: Partial<AbstractMessageDispatcher>;
	clientRouter?: ClientRouter;
	readScenes?: VacuumCommandContext['readScenes'];
	saveFile?: VacuumCommandContext['saveFile'];
}

export function makeCommandContext(overrides: ContextOptions = {}) {
	const output = { log: vi.fn<CommandOutput['log']>(), error: vi.fn<CommandOutput['error']>() };
	const dispatcher = asPartial<AbstractMessageDispatcher>(overrides.dispatcher ?? {});
	const clientRouter = overrides.clientRouter ?? createFakeRouter().clientRouter;
	const connect = vi.fn<VacuumCommandContext['connect']>().mockResolvedValue({ clientRouter, dispatcher });
	const context: VacuumCommandContext = {
		device: overrides.device ?? makeDevice('duid-1'),
		options: overrides.options ?? {},
		output,
		connect,
		readScenes: overrides.readScenes ?? vi.fn().mockResolvedValue([]),
		saveFile: overrides.saveFile,
	};
	const printed = (): string => [...output.log.mock.calls, ...output.error.mock.calls].flat().join('\n');
	return { context, output, connect, printed };
}
