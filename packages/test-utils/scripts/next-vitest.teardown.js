/**
 * Vitest counterpart of `next-jest.teardown.js`.
 */
/* eslint-disable no-undef */
import { WS } from 'jest-websocket-mock';
import { vi } from 'vitest';

import { vitestFakeTimersAreEnabled } from '../lib/vitestFakeTimersAreEnabled';

import { createVitestTimerHandler } from './utils/vitestTeardownTimer.mjs';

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
    const {
      app,
      rcMock,
      autoLogout = true,
      autoFlush = true,
      autoPurge = true,
    } = global.instance;
    if (app?.modules) {
      app.modules.Webphone?._webphone?.userAgent.removeAllListeners();
      if (app.modules.Auth?.loggedIn && autoLogout) {
        try {
          await app.modules.Auth.logout({ reason: 'teardown' });
          // wait for logout success or vitest timeout
          await new Promise((resolve) => {
            let timeoutId;
            const timerId = setInterval(() => {
              if (!app.modules.Auth.loggedIn) {
                clearTimeout(timeoutId);
                clearInterval(timerId);
                resolve(null);
              }
            }, 100);
            timeoutId = setTimeout(() => {
              clearInterval(timerId);
              resolve(null);
            }, 5000);
          });
        } catch (error) {
          // ignore any error
          global.log?.(error);
        }
      }
      // make sure all storage write done
      if (autoFlush) {
        await app.modules.Storage?.flush();
      }

      // Clear all storage module data
      if (autoPurge) {
        await app.modules.Storage?.purge();
        global.localStorage.clear();
      }
      app?.unmount?.();
      app.destroy();
    } else {
      app?.unmount?.();
    }

    rcMock?.reset();
  }

  if (typeof window !== 'undefined' && window.analytics) {
    window.analytics.invoked = false;
  }

  if (typeof window === 'undefined' || !window.wsCleanDisabled) {
    WS.clean();
  }

  if (typeof document !== 'undefined') {
    document
      .querySelectorAll(
        '#theme-plugin-host, [data-sui-theme-scope], video, audio',
      )
      .forEach((element) => {
        element.remove();
      });
  }

  global.destroyApp?.();
  timerHandler.clear();
  global.instance = {};
});
