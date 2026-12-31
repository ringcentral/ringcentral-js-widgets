import type { IMiddlewares } from '@ringcentral/mfe-logger';

import { sanitizeLogParams, sanitizeLogText } from './piiSanitizer';
import { UNAVAILABLE_MARKER_V2 } from './piiV2';
import { safeStringify } from './safeStringify';

export const canTogglePiiSanitization = () =>
  process.env.BUILD_ENVIRONMENT !== 'prod' &&
  (Boolean(process.env.BUILD_ENVIRONMENT) ||
    process.env.NODE_ENV === 'development');

export class PiiLoggerMiddlewares implements IMiddlewares {
  handleContext(messageContext: Parameters<IMiddlewares['handleContext']>[0]) {
    return messageContext;
  }

  handleParams(params: unknown[] | string) {
    try {
      const sanitized =
        typeof params === 'string'
          ? sanitizeLogText(params)
          : sanitizeLogParams(params);

      return safeStringify(sanitized);
    } catch {
      return safeStringify(
        typeof params === 'string'
          ? sanitizeLogText(params)
          : [UNAVAILABLE_MARKER_V2],
      );
    }
  }
}
