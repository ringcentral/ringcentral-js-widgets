import { Subject } from 'rxjs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { whenStateOrTimerChange } from '../../test/lib/whenStateChange';

const { fromSubscribe } = vi.hoisted(() => ({ fromSubscribe: vi.fn() }));

vi.mock('../../src', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src')>()),
  fromSubscribe,
}));

const originalApp = global.app;
let changes: Subject<void>;

beforeEach(() => {
  changes = new Subject<void>();
  fromSubscribe.mockReset().mockReturnValue(changes);
  global.app = { instance: {} } as typeof global.app;
  vi.useFakeTimers();
});

afterEach(() => {
  changes.complete();
  vi.clearAllTimers();
  vi.useRealTimers();
  global.app = originalApp;
});

it('awaits the initial async check before starting fallback polling', async () => {
  let complete!: (value: string) => void;
  const initialCheck = new Promise<string>((resolve) => {
    complete = resolve;
  });
  const check = vi.fn(() => initialCheck);
  const result = whenStateOrTimerChange(check, { timeout: 100 }).then(
    (value) => ({ value }),
    (error) => ({ error }),
  );

  await vi.advanceTimersByTimeAsync(200);
  complete('rendered');

  expect(await result).toEqual({ value: 'rendered' });
  expect(check).toHaveBeenCalledOnce();
  expect(fromSubscribe).not.toHaveBeenCalled();
});

it('still fails with the assertion error when state never becomes ready', async () => {
  const error = new Error('state is not ready');
  const result = whenStateOrTimerChange(
    () => {
      throw error;
    },
    { timeout: 100 },
  ).catch((reason) => reason);

  await vi.advanceTimersByTimeAsync(200);

  expect(await result).toBe(error);
  expect(changes.observers).toHaveLength(0);
});

it('retries on a state notification and releases the subscription', async () => {
  vi.useRealTimers();
  const consoleError = vi.spyOn(console, 'error');
  let ready = false;
  fromSubscribe.mockImplementation(() => {
    queueMicrotask(() => {
      ready = true;
      changes.next();
    });
    return changes;
  });

  const result = await whenStateOrTimerChange(() => {
    expect(ready).toBe(true);
    return 'ready';
  });

  expect(result).toBe('ready');
  expect(fromSubscribe).toHaveBeenCalledOnce();
  expect(changes.observers).toHaveLength(0);
  expect(
    consoleError.mock.calls.filter(([message]) =>
      String(message).includes('overlapping act()'),
    ),
  ).toHaveLength(0);
  consoleError.mockRestore();
});
