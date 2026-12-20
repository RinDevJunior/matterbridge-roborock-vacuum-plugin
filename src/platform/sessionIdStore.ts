import crypto from 'node:crypto';

import type { AnsiLogger } from 'matterbridge/logger';
import NodePersist from 'node-persist';

export async function getOrCreateSessionId(persist: NodePersist.LocalStorage, log: AnsiLogger): Promise<string> {
	const cached = (await persist.getItem('sessionId')) as string | undefined;
	if (cached) {
		log.debug('Using cached sessionId:', cached);
		return cached;
	}
	const sessionId = crypto.randomUUID();
	await persist.setItem('sessionId', sessionId);
	log.debug('Generated new sessionId:', sessionId);
	return sessionId;
}
