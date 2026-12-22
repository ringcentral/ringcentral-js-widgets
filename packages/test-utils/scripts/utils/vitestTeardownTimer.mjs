import { createHook } from 'node:async_hooks';
import { clearTimeout as clearNativeTimeout } from 'node:timers';

import { createTimerHandler } from './teardownTimer.js';

function isJSDOMAnimationFrameDispatcher(timer) {
  // JSDOM owns this interval and its pending RAF callback counter. Canceling
  // the native interval directly leaves that counter populated, so a later
  // requestAnimationFrame cannot restart the dispatcher. Let the pending
  // frames drain; JSDOM closes its dispatcher when the environment is disposed.
  return (
    timer._repeat === 1000 / 60 &&
    typeof timer._onTimeout === 'function' &&
    Function.prototype.toString
      .call(timer._onTimeout)
      .includes(
        'runAnimationFrameCallbacks(performance.now() - windowInitialized)',
      )
  );
}

/** Track timers even when a vendor cached Node's setter before test setup. */
export function createVitestTimerHandler() {
  const windowTimers = createTimerHandler();
  const nativeTimers = new Map();
  let active = false;
  const hook = createHook({
    init(id, type, _triggerId, resource) {
      if (
        active &&
        type === 'Timeout' &&
        !isJSDOMAnimationFrameDispatcher(resource)
      ) {
        nativeTimers.set(id, resource);
      }
    },
    destroy(id) {
      nativeTimers.delete(id);
    },
  });

  return {
    start() {
      active = true;
      hook.enable();
      windowTimers.start();
    },
    clear() {
      active = false;
      hook.disable();
      windowTimers.clear();
      for (const timer of nativeTimers.values()) clearNativeTimeout(timer);
      nativeTimers.clear();
    },
  };
}
