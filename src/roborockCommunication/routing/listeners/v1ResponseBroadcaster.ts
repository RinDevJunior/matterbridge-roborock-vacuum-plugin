import { ResponseMessage } from '../../models/index.js';
import { AbstractResponseBroadcaster } from './abstractResponseBroadcaster.js';

export class V1ResponseBroadcaster extends AbstractResponseBroadcaster {
	public readonly name = 'V1ResponseBroadcaster';

	protected override shouldIgnore(message: ResponseMessage): boolean {
		return message.isSimpleOkResponse();
	}
}
