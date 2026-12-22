import {
  Initiator,
  injectable,
  SharedAppOptions,
  testBed,
} from '@ringcentral-integration/next-core';
import { firstValueFrom } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { LoggerBase } from '../../src/app/services/LoggerBase/LoggerBase';

@injectable({ name: 'TestLogger' })
class TestLogger extends LoggerBase<string> {
  constructor() {
    super();
  }

  _readyCheckFunction = () => true;
  _logFunction = vi.fn().mockResolvedValue('logged');
}

async function createLogger() {
  const app = testBed({
    main: TestLogger,
    devOptions: { autoComputed: true },
    modules: [
      {
        provide: SharedAppOptions,
        useValue: { name: 'logger-base-test', type: 'Base' },
      },
      {
        provide: Initiator,
        useValue: { shouldActivate: true, beforeInitialize: vi.fn() },
      },
    ],
  });
  app.instance.setLoggingList('initialize');
  await firstValueFrom(app.instance.ready$);
  app.instance.filterLoggingListById('initialize');
  return app;
}

function deferred() {
  let resolve!: (value: string) => void;
  const promise = new Promise<string>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe('LoggerBase', () => {
  it('serializes logs for the same item and returns each result', async () => {
    const app = await createLogger();
    const firstResult = deferred();
    const secondResult = deferred();
    const logger = app.instance;
    logger._logFunction
      .mockReturnValueOnce(firstResult.promise)
      .mockReturnValueOnce(secondResult.promise);
    const first = logger.log({ item: { id: 'call-1' } });
    const second = logger.log({ item: { id: 'call-1' } });

    try {
      await vi.waitFor(() =>
        expect(logger._logFunction).toHaveBeenCalledTimes(1),
      );
      expect(logger.loggingMap).toEqual({ 'call-1': true });

      firstResult.resolve('first');
      await expect(first).resolves.toBe('first');
      await vi.waitFor(() =>
        expect(logger._logFunction).toHaveBeenCalledTimes(2),
      );
      expect(logger.loggingMap).toEqual({ 'call-1': true });

      secondResult.resolve('second');
      await expect(second).resolves.toBe('second');
      expect(logger.loggingMap).toEqual({});
    } finally {
      firstResult.resolve('cleanup');
      secondResult.resolve('cleanup');
      await Promise.allSettled([first, second]);
      app.destroy();
    }
  });

  it('clears the logging state after a failure so the item can be retried', async () => {
    const app = await createLogger();
    const logger = app.instance;
    const error = new Error('Log request failed');
    logger._logFunction.mockRejectedValueOnce(error);
    try {
      await expect(logger.log({ item: { id: 'call-1' } })).rejects.toBe(error);
      expect(logger.loggingMap).toEqual({});
      await expect(logger.log({ item: { id: 'call-1' } })).resolves.toBe(
        'logged',
      );
      expect(logger.loggingMap).toEqual({});
    } finally {
      app.destroy();
    }
  });
});
