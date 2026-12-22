import {
  clearTimeout as nativeClearTimeout,
  setImmediate as nativeSetImmediate,
  setTimeout as nativeSetTimeout,
} from 'node:timers';
import { BehaviorSubject } from 'rxjs';
import { afterEach, expect, it, vi } from 'vitest';

import { waitSubscribeSuccess } from '../../test/lib/whenStateChange';

const realSetTimeout = nativeSetTimeout;
const realClearTimeout = nativeClearTimeout;
const realSetImmediate = nativeSetImmediate;
const realTimers: ReturnType<typeof nativeSetTimeout>[] = [];
const referenceTime = new Date('2025-08-05T00:00:00Z').getTime();

afterEach(async () => {
  realTimers.splice(0).forEach((timer) => realClearTimeout(timer));
  vi.clearAllTimers();
  vi.useRealTimers();
  await new Promise<void>((resolve) => realSetImmediate(resolve));
});

function readiness() {
  let ready = false;
  const state = new BehaviorSubject(false);
  return {
    state,
    markReady: () => {
      ready = true;
      state.next(true);
    },
    check: () => {
      expect(ready).toBe(true);
      return 'ready';
    },
  };
}

function useDateOnlyClock() {
  vi.useFakeTimers({
    toFake: ['Date', 'nextTick', 'performance', 'hrtime'],
  });
  vi.setSystemTime(referenceTime);
}

it('waits for readiness scheduled by a real timeout', async () => {
  vi.useRealTimers();
  const { state, markReady, check } = readiness();
  realTimers.push(realSetTimeout(markReady, 50));

  await expect(waitSubscribeSuccess(state, check)).resolves.toBe('ready');
});

it('keeps a Date-only clock frozen while waiting for real timeout readiness', async () => {
  useDateOnlyClock();
  const { state, markReady, check } = readiness();
  realTimers.push(realSetTimeout(markReady, 50));

  await expect(waitSubscribeSuccess(state, check)).resolves.toBe('ready');
  expect(Date.now()).toBe(referenceTime);
  expect(vi.isFakeTimers()).toBe(true);
});

it('keeps a Date-only clock frozen while waiting for native immediate readiness', async () => {
  useDateOnlyClock();
  const { state, markReady, check } = readiness();
  realSetImmediate(markReady);

  await expect(waitSubscribeSuccess(state, check)).resolves.toBe('ready');
  expect(Date.now()).toBe(referenceTime);
  expect(vi.isFakeTimers()).toBe(true);
});

it('advances a fully fake timeout clock until readiness', async () => {
  vi.useFakeTimers({ now: referenceTime });
  const { state, markReady, check } = readiness();
  setTimeout(markReady, 500);

  await expect(waitSubscribeSuccess(state, check)).resolves.toBe('ready');
  expect(vi.isFakeTimers()).toBe(true);
});
