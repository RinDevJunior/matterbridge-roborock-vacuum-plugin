import { ResponseMessage } from '../roborockCommunication/models/index.js';
import { ClientRouter } from '../roborockCommunication/routing/clientRouter.js';
import { OneShotResponseListener } from '../roborockCommunication/routing/listeners/oneShotResponseListener.js';

const DEFAULT_TIMEOUT_MS = 6000;

export async function waitForPush<T>(
	clientRouter: ClientRouter,
	duid: string,
	parser: (message: ResponseMessage) => T | undefined,
	timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<T | undefined> {
	const listener = new OneShotResponseListener<T>(duid, parser, timeoutMs);
	clientRouter.registerMessageListener(listener);
	try {
		return await listener.waitFor();
	} catch {
		// No answer in time
		return undefined;
	} finally {
		clientRouter.deregisterMessageListener(listener);
	}
}
