import { AnsiLogger } from 'matterbridge/logger';

import { CleanModeSetting } from '../../../core/domain/entities/CleanModeSetting.js';
import { CleanModeSettings } from '../../../model/RoborockPluginPlatformConfig.js';
import { RoborockService } from '../../../services/roborockService.js';

export interface ModeHandler {
	canHandle(mode: number, activity: string): boolean;
	handle(duid: string, mode: number, activity: string, context: HandlerContext): Promise<void>;
}

export interface HandlerContext {
	roborockService: RoborockService;
	logger: AnsiLogger;

	enableCleanModeMapping: boolean;
	cleanModeSettings?: CleanModeSettings;
	cleanSettings: Record<number, CleanModeSetting>;
	behaviorName: string;
	onCleaningStart?: () => void | Promise<void>;
}
