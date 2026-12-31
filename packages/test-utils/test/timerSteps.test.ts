import { afterEach, expect, it, vi } from 'vitest';

import {
  AdvanceTimersByTime,
  CheckTimerCounts,
  ClearAllTimers,
  RunAllTimers,
  RunOnlyPendingTimers,
  UseFakeTimers,
  UseRealTimers,
} from '../steps/timer';

const originalJest = Object.getOwnPropertyDescriptor(globalThis, 'jest');

afterEach(() => {
  vi.useRealTimers();
  if (originalJest) {
    Object.defineProperty(globalThis, 'jest', originalJest);
  }
});

it('advances timers scheduled by promise continuations without a Jest global', async () => {
  delete (globalThis as any).jest;
  const context = {} as any;
  await UseFakeTimers({}, context);
  const completed = vi.fn();
  setTimeout(() => {
    Promise.resolve().then(() => setTimeout(completed, 50));
  }, 100);

  await AdvanceTimersByTime({ ms: 150 }, context);

  expect(completed).toHaveBeenCalledOnce();
  await CheckTimerCounts({ count: 0 }, context);
  await UseRealTimers({}, context);
  expect(vi.isFakeTimers()).toBe(false);
});

it('runs pending timers once and clears their rescheduled work', async () => {
  const context = {} as any;
  await UseFakeTimers({}, context);
  const completed = vi.fn();
  setInterval(completed, 100);

  await RunOnlyPendingTimers({}, context);

  expect(completed).toHaveBeenCalledOnce();
  await CheckTimerCounts({ count: 1 }, context);
  await ClearAllTimers({}, context);
  await CheckTimerCounts({ count: 0 }, context);
});

it('runs timers created by earlier timer callbacks', async () => {
  const context = {} as any;
  await UseFakeTimers({}, context);
  const completed = vi.fn();
  setTimeout(() => setTimeout(completed, 50), 100);

  await RunAllTimers({}, context);

  expect(completed).toHaveBeenCalledOnce();
  await CheckTimerCounts({ count: 0 }, context);
});
