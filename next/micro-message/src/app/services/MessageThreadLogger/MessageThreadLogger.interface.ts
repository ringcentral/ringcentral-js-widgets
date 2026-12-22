import type { LogOptions as BaseLogOptions } from '@ringcentral-integration/micro-core/src/app/services';

import type { ConversationLogItem } from '../ConversationLogger/ConversationLogger.interface';

export interface MessageThreadLoggerOptions<TResult = void> {
  logFunction: <P, S>(options: BaseLogOptions<P, S>) => Promise<TResult>;
  readyCheckFunction: () => boolean;
}

export type ThreadLogItem = ConversationLogItem;

export type ThreadMessageLogMap = Record<string, ThreadLogItem>;
