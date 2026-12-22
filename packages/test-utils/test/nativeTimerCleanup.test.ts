import {
  clearTimeout as clearCachedTimeout,
  setInterval as cachedInterval,
  setTimeout as cachedTimeout,
} from 'node:timers';
import { expect, it, vi } from 'vitest';

import { createVitestTimerHandler } from '../scripts/utils/vitestTeardownTimer.mjs';

it('clears callbacks scheduled through cached Node setters and window timers', async () => {
  const handler = createVitestTimerHandler();
  const callback = vi.fn();
  handler.start();
  cachedTimeout(callback, 10);
  cachedInterval(callback, 10);
  window.setTimeout(callback, 10);
  window.setInterval(callback, 10);
  handler.clear();
  await new Promise((resolve) => cachedTimeout(resolve, 30));
  expect(callback).not.toHaveBeenCalled();
});

it('preserves earlier timers and tracks a fresh scope after cleanup', async () => {
  const handler = createVitestTimerHandler();
  const earlier = vi.fn();
  const later = vi.fn();
  cachedTimeout(earlier, 10);
  handler.start();
  cachedTimeout(later, 10);
  handler.clear();
  await new Promise((resolve) => cachedTimeout(resolve, 30));
  expect(earlier).toHaveBeenCalledOnce();
  expect(later).not.toHaveBeenCalled();
  handler.start();
  cachedTimeout(later, 10);
  handler.clear();
  await new Promise((resolve) => cachedTimeout(resolve, 30));
  expect(later).not.toHaveBeenCalled();
});

it('keeps JSDOM frame dispatch working after native timer cleanup', async () => {
  const handler = createVitestTimerHandler();
  const earlier = vi.fn();
  handler.start();
  const earlierFrame = window.requestAnimationFrame(earlier);
  handler.clear();

  let laterFrame: number | undefined;
  const later = vi.fn();
  try {
    await new Promise<void>((resolve, reject) => {
      const timeout = cachedTimeout(
        () => reject(new Error('JSDOM stopped dispatching animation frames')),
        500,
      );
      laterFrame = window.requestAnimationFrame((timestamp) => {
        clearCachedTimeout(timeout);
        later(timestamp);
        resolve();
      });
    });

    expect(earlier).toHaveBeenCalledOnce();
    expect(later).toHaveBeenCalledOnce();
    expect(later).toHaveBeenCalledWith(expect.any(Number));

    await new Promise<void>((resolve, reject) => {
      const timeout = cachedTimeout(
        () => reject(new Error('JSDOM could not restart animation frames')),
        500,
      );
      laterFrame = window.requestAnimationFrame((timestamp) => {
        clearCachedTimeout(timeout);
        later(timestamp);
        resolve();
      });
    });
    expect(later).toHaveBeenCalledTimes(2);
  } finally {
    window.cancelAnimationFrame(earlierFrame);
    if (laterFrame !== undefined) window.cancelAnimationFrame(laterFrame);
  }
});
