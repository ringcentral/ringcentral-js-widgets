/* global __CI__ */
/**
 * Vitest counterpart of `jest.setup.ts`. Runs before every test file.
 */
import debug from 'debug';
import preview from 'jest-preview';
import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import {
  clearImmediate as cancelImmediate,
  setImmediate as scheduleImmediate,
} from 'node:timers';
import { TextDecoder, TextEncoder } from 'util';
import { v4 as uuidv4 } from 'uuid';
import { vi } from 'vitest';

// jest `globals` config parity: __CI__ / EXEC_ROOT_DIR injected as globals
// also expose `vi` on globalThis so CJS shared helpers (testRunnerMock) can
// find the current runner's mock API
globalThis.vi = globalThis.vi ?? vi;
globalThis.__CI__ = globalThis.__CI__ ?? process.env.VITEST_CI === '1';

// Jest's jsdom environment had no native fetch, so isomorphic-fetch installed
// its node-fetch implementation. Vitest inherits undici from Node; its body
// streams cannot close while queueMicrotask is controlled by the fake clock.
// Restore the original jsdom fetch and constructors before app setup runs.
if (typeof window !== 'undefined') {
  const vendorRequire = createRequire(import.meta.url);
  const fetchPackage = vendorRequire.resolve('isomorphic-fetch');
  const fetchClasses = vendorRequire(
    vendorRequire.resolve('node-fetch', { paths: [dirname(fetchPackage)] }),
  );
  Object.assign(globalThis, {
    fetch: vendorRequire('isomorphic-fetch'),
    Headers: fetchClasses.Headers,
    Request: fetchClasses.Request,
    Response: fetchClasses.Response,
  });
}

// fetch-mock-jest uses jest.fn and Testing Library 14 uses Jest timer advancement.
// Keep their adapter separate from vi; module mocks always use native Vitest APIs.
Object.assign(globalThis, {
  jest: { fn: vi.fn, advanceTimersByTime: vi.advanceTimersByTime },
});
globalThis.EXEC_ROOT_DIR =
  globalThis.EXEC_ROOT_DIR ?? process.env.EXEC_ROOT_DIR;

// jest globalSetup parity: tests always run with UTC timezone
process.env.TZ = 'UTC';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const isPreviewMode =
  process.env.PREVIEW === 'true' ||
  process.env.DEBUG?.split(',').includes('preview');

// use roarr logger and disable roarr mock logger
// doc: https://github.com/gajus/roarr?tab=readme-ov-file#nodejs
// @ts-ignore
process.env.ROARR_LOG = true;
if (typeof window !== 'undefined') {
  window.HTMLMediaElement.prototype.pause = () => {};
  window.HTMLMediaElement.prototype.play = async () => {};
  window.HTMLMediaElement.prototype.load = async () => {};
  // jsdom's setSinkId is not always thenable; Webphone AudioHelper always calls .catch()
  window.HTMLMediaElement.prototype.setSinkId = async () => {};
  window.matchMedia = () =>
    ({
      matches: false,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
    }) as any;
  // @ts-ignore

  // Fake timers capture this scheduler for their async advancement. A shim
  // delegating to the current setTimeout would enqueue that advancement on
  // the fake clock itself and deadlock.
  window.setImmediate = scheduleImmediate;
  window.clearImmediate = cancelImmediate;
  // @ts-ignore
  window.authData = null;

  Element.prototype.scrollIntoView = () => {};
}

// @ts-ignore
if (__CI__ || process.env.DEBUG) {
  const log = debug('log');

  // * the printer is use for different logger in CI mode, the CI mode will show all tests once
  const printer = (...args) => {
    // in CI only print the messages when all tests are done
    if (globalThis.__CI__) {
      globalThis.consoleMessages.push([new Date().toJSON(), ...args]);
    } else {
      // @ts-ignore
      log(...args);
    }
  };

  // * that __log only for inner use, so not add into global type
  globalThis.__log = log;
  globalThis.log = printer;
  globalThis.consoleMessages = [];

  // in CI not show any log, only show logger logs
  ['debug', 'info', 'warn', 'log', 'error'].forEach((key) => {
    console[key] = () => {};
  });
}

const debugPreview = () => {
  preview.debug();
};

globalThis.debugPreview = debugPreview;

if (isPreviewMode && typeof MutationObserver !== 'undefined') {
  let previewDebugScheduled = false;
  const schedulePreviewDebug = () => {
    if (previewDebugScheduled) {
      return;
    }
    previewDebugScheduled = true;
    setTimeout(() => {
      previewDebugScheduled = false;
      debugPreview();
    }, 0);
  };

  schedulePreviewDebug();

  const previewObserver = new MutationObserver(() => {
    schedulePreviewDebug();
  });

  const previewRoot = document.body ?? document.documentElement;

  if (previewRoot) {
    previewObserver.observe(previewRoot, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
    });
  }
}

// vitest related (parity with the jest.fn stubs in jest.setup.ts)
if (typeof window !== 'undefined') {
  window.open = vi.fn();
  window.URL.createObjectURL = vi.fn();
  window.URL.revokeObjectURL = vi.fn();
}
// mock performance optimization
globalThis.performance.mark = vi.fn();
globalThis.performance.measure = vi.fn().mockReturnValue({ duration: '' });

// vitest rejects mockReturnValue-style implementations constructed with
// `new`; use function implementations so `new ResizeObserver(cb)` gets an
// instance with observe/unobserve/disconnect (matching jest's `new mockFn()`
// behavior of returning the instance)
globalThis.ResizeObserver = vi.fn(function ResizeObserver(this: any) {
  this.observe = vi.fn();
  this.unobserve = vi.fn();
  this.disconnect = vi.fn();
}) as unknown as typeof ResizeObserver;

globalThis.IntersectionObserver = vi.fn(
  function IntersectionObserver(this: any) {
    this.observe = vi.fn();
    this.unobserve = vi.fn();
    this.disconnect = vi.fn();
  },
) as unknown as typeof IntersectionObserver;

// @ts-ignore
globalThis.CSSAnimation = class CSSAnimation {
  constructor() {
    // @ts-ignore
    this.currentTime = Math.random();
  }
};

if (typeof Element !== 'undefined') {
  Element.prototype.getAnimations = vi.fn(function () {
    // eslint-disable-next-line no-undef
    const ani = new CSSAnimation();
    ani.currentTime = Math.random();
    // @ts-ignore
    ani.animationName = this.style.animation.split(' ')[0];
    return [ani];
  });
}

Object.assign(globalThis, { TextDecoder, TextEncoder });

// Mock DOMRect if not available in test environment
if (!globalThis.DOMRect) {
  class DOMRect {
    get left() {
      return this.x;
    }
    get top() {
      return this.y;
    }
    get right() {
      return this.x + this.width;
    }
    get bottom() {
      return this.y + this.height;
    }
    constructor(
      public x: number = 0,
      public y: number = 0,
      public width: number = 0,
      public height: number = 0,
    ) {}
  }
  globalThis.DOMRect = DOMRect as any;
}

if (typeof globalThis.crypto?.randomUUID !== 'function') {
  globalThis.crypto = globalThis.crypto || ({} as Crypto);
  globalThis.crypto.randomUUID = vi.fn().mockImplementation(uuidv4);
}
