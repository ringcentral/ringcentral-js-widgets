import { Initiator, testBed } from '@ringcentral-integration/next-core';
import { describe, expect, it, vi } from 'vitest';

import { ErrorLogger } from './ErrorLogger';

const sentry = vi.hoisted(() => ({
  captureException: vi.fn(),
  captureMessage: vi.fn(),
}));

vi.mock('@sentry/browser', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  captureException: sentry.captureException,
  captureMessage: sentry.captureMessage,
}));

describe('ErrorLogger', () => {
  it('returns the event ID and preserves exception context for reporting', () => {
    sentry.captureException.mockReturnValueOnce('exception-event');
    sentry.captureMessage.mockReturnValueOnce('message-event');
    const { instance, destroy } = testBed({
      main: ErrorLogger,
      modules: [
        {
          provide: Initiator,
          useValue: { shouldActivate: false, beforeInitialize: vi.fn() },
        },
        { provide: 'ErrorLoggerOptions', useValue: {} },
      ],
    });
    try {
      const failure = new Error('Operation failed');
      const context = { tags: { operation: 'sync' }, extra: { attempt: 2 } };

      expect(instance.logError(failure, context)).toBe('exception-event');
      expect(sentry.captureException).toHaveBeenCalledExactlyOnceWith(
        failure,
        context,
      );
      expect(instance.log('Background sync failed', 'warning')).toBe(
        'message-event',
      );
      expect(sentry.captureMessage).toHaveBeenCalledExactlyOnceWith(
        'Background sync failed',
        'warning',
      );
    } finally {
      destroy();
      sentry.captureException.mockReset();
      sentry.captureMessage.mockReset();
    }
  });
});
