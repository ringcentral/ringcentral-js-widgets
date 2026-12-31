/**
 * Vitest counterpart of `legacy-jest.setupAfterEnv.js`.
 */
/* eslint-disable no-undef */
import { WS } from 'jest-websocket-mock';
import { vi } from 'vitest';

import { vitestFakeTimersAreEnabled } from '../lib/vitestFakeTimersAreEnabled';

import { createVitestTimerHandler } from './utils/vitestTeardownTimer.mjs';

// RETRY only work in CI
if (globalThis.__CI__ && process.env.RETRY) {
  vi.setConfig({ retry: Number(process.env.RETRY) });
}

vi.setConfig({ testTimeout: 30 * 1000, hookTimeout: 30 * 1000 });

const timerHandler = createVitestTimerHandler();
beforeEach(() => {
  timerHandler.start();
});

afterEach(async () => {
  // always reset fake timer to real timer to avoid vitest not throw error
  if (vitestFakeTimersAreEnabled()) {
    vi.useRealTimers();
  }

  if (global.instance) {
    const { phone = {}, app, rcMock, autoLogout = true } = global.instance;

    phone.webphone?._webphone?.userAgent.removeAllListeners();
    if (phone.auth?.loggedIn && autoLogout) {
      await phone.auth.logout();
      // TODO: same issue with next teardown, should find way to fix this
      // wait for logout success or vitest timeout
      await new Promise((resolve) => {
        const timerId = setInterval(() => {
          if (!phone.auth.loggedIn) {
            clearInterval(timerId);
            resolve(null);
          }
        }, 100);
      });
    }

    rcMock?.reset();
    app?.unmount?.();
  }
  if (typeof window !== 'undefined' && window.analytics) {
    window.analytics.invoked = false;
  }

  if (typeof window === 'undefined' || !window.wsCleanDisabled) {
    WS.clean();
  }

  timerHandler.clear();

  global.instance = {};
});
