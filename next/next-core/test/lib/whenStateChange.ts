import { act } from '@ringcentral-integration/test-utils';
import { waitUntilTo } from '@ringcentral-integration/utils';
import type { ThisService } from 'reactant';
import {
  concatAll,
  concatMap,
  defer,
  filter,
  finalize,
  firstValueFrom,
  last,
  map,
  merge,
  Observable,
  of,
  switchMap,
  timer,
} from 'rxjs';
import { vi } from 'vitest';

import { fromSubscribe, logger } from '../../src';

// Date can be mocked while timeout callbacks still use the real scheduler.
const hasFakeTimeouts = () =>
  vi.isFakeTimers() &&
  Object.prototype.hasOwnProperty.call(setTimeout, 'clock');

type MaybePromise<T> = T | Promise<T>;

let pendingReactFlush: Promise<void> | undefined;

const runCheckAfterReactFlush = async <T>(
  cb: () => MaybePromise<T>,
): Promise<T> => {
  if (!hasFakeTimeouts()) {
    // State notifications and polling can arrive together. Share their render
    // flush so React never has overlapping asynchronous act scopes.
    pendingReactFlush ??= (async () => {
      await act(() => Promise.resolve());
    })().finally(() => {
      pendingReactFlush = undefined;
    });
    await pendingReactFlush;
  }
  return cb();
};

/**
 * ### ⚠️⚠️⚠️ this method only be used in test environment
 *
 * wait subscribe emit one value until an timer
 * if timer exceeded, throw timeout error
 *
 * and also support `Vitest fake timers`, that will run each timer in next tick with fake `100ms` with custom timeout
 *
 * @default timeout 5000ms
 */
const waitSubscribeSuccess$ = <R, K, T extends Observable<R>>(
  obs$: T,
  cb: (value?: R) => MaybePromise<K>,
  options: {
    timeout?: number;
  } = {},
) => {
  let lastResult: K;
  let lastErr: unknown;

  const { timeout = 5000 } = options;

  const usingFakeTimers = hasFakeTimeouts();

  const timeout$ = usingFakeTimers
    ? defer(async () => {
        const eachPeriod = 100;
        const times = timeout / eachPeriod;
        // eslint-disable-next-line no-console
        console.warn(
          `waitSubscribeSuccess in fake timer mode will only take ${times} times of vi.advanceTimersByTime with ${eachPeriod}ms each`,
        );

        // when be in fake timer mode, we should use `vi.advanceTimersByTime` to trigger `setTimeout` callback
        // and trigger each with next tick to let async event be executed
        const array = Array.from({ length: times }, (_, index) => {
          return defer(async () => {
            vi.advanceTimersByTime(eachPeriod);
            await act(() => Promise.resolve());
            return 0;
          });
        });

        return of(...array);
      }).pipe(
        switchMap((obs) => obs),
        concatAll(),
        // only get the last result, that means all timer be executed, timeout!
        last(),
      )
    : timer(timeout);

  return merge(
    obs$.pipe(
      concatMap(async (value) => {
        try {
          const result = await runCheckAfterReactFlush(() => cb(value));

          lastResult = result;
          return true;
        } catch (error) {
          lastErr = error;
          return false;
        }
      }),
      filter((ready) => !!ready),
      map(() => lastResult),
    ),
    timeout$.pipe(
      concatMap(async () => {
        try {
          const result = await runCheckAfterReactFlush(() => cb());
          // when timeout but success, also emit that as success to make that pass-rate more higher
          logger.warn(
            'you use timer to pass the check, should use fakeTimer or other timer base api instead',
            result,
          );

          return result;
        } catch (error) {
          lastErr = error;
          throw lastErr;
        }
      }),
    ),
  );
};

/**
 * ### ⚠️⚠️⚠️ this method only be used in test environment
 *
 * wait subscribe emit one value until an timer
 * if timer exceeded, throw timeout error
 *
 * and also support `Vitest fake timers`, that will run each timer in next tick with fake `100ms` with custom timeout
 *
 * @default timeout 5000ms
 */
export const waitSubscribeSuccess = <R, K, T extends Observable<R>>(
  obs$: T,
  cb: (value?: R) => MaybePromise<K>,
  options: {
    timeout?: number;
  } = {},
) => {
  return firstValueFrom(waitSubscribeSuccess$(obs$, cb, options));
};

/**
 * subscribe to redux to check value be expected
 *
 * ```ts
 * try {
 *   const result = await subscribeWaitUntilTo(
 *     this,
 *     () => {
 *       if (this._home.enable) {
 *         return true;
 *       }
 *       throw new Error('EE');
 *     },
 *     {
 *       timeout: 1000, // wait timeout, default be 5000
 *     },
 *   );

 *   console.log(result); // to be true when `this._home.enable` be true
 * } catch (error) {
 *   console.log(error); // to be latest error `new Error('EE')`
 * }
 * ```
 *
 * that be useful in test environment, like
 */
export const subscribeWaitUntilTo = async <T>(
  target: ThisService,
  cb: () => MaybePromise<T>,
  options: {
    timeout?: number;
  } = {},
) => {
  try {
    const value = await runCheckAfterReactFlush(cb);
    return value;
  } catch (error) {
    const obs$ = fromSubscribe(target);

    return waitSubscribeSuccess(obs$, (v) => cb(), options);
  }
};

/**
 * when redux state change, trigger `callback` to check value be expected
 *
 * with `subscribeWaitUntilTo` method
 *
 * ### ⚠️⚠️⚠️ this method only be used in test environment
 */
export const whenStateChange = <T>(
  cb: () => MaybePromise<T>,
  options?: {
    timeout?: number;
  },
) => {
  if (process.env.NODE_ENV !== 'test') {
    throw new Error('waitStateChange can only be used in the test environment');
  }

  return subscribeWaitUntilTo<T>(global.app.instance, cb, options);
};

/**
 * combine with `waitUntilTo` method to polling check also `whenStateChange` method with redux state change
 *
 * ### ⚠️⚠️⚠️ this method only be used in test environment
 */
export const whenStateOrTimerChange = async <T>(
  cb: () => MaybePromise<T>,
  options?: {
    timeout?: number;
  },
) => {
  if (process.env.NODE_ENV !== 'test') {
    throw new Error('waitStateChange can only be used in the test environment');
  }

  // Finish the initial React/async check before arming fallback deadlines.
  // Otherwise a busy render can time out before the first assertion runs,
  // leaving waitUntilTo without an error and rejecting with undefined.
  try {
    return await runCheckAfterReactFlush(cb);
  } catch {
    // Retry failed assertions on state notifications and the polling fallback.
  }

  const pollingCheck = waitUntilTo(() => runCheckAfterReactFlush(cb), options);

  const obs$ = fromSubscribe(global.app.instance);

  const result = await firstValueFrom(
    merge(
      waitSubscribeSuccess$(obs$, (v) => cb(), options),
      pollingCheck,
    ).pipe(
      finalize(() => {
        pollingCheck.cancel(true);
      }),
    ),
  );

  return result;
};
