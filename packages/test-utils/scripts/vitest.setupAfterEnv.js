/**
 * Vitest counterpart of `jest.setupAfterEnv.js`.
 *
 * `vi.mock` calls here are hoisted to the top of this setup file, matching the
 * `jest.mock` behavior of the Jest version.
 */

/* eslint-disable no-undef */

import { vi } from 'vitest';

// jest.setTimeout parity: 120s in CI, 30s locally (also set via testTimeout in
// getBaseVitestConfig, kept here for explicitness when configs are overridden)
vi.setConfig({
  testTimeout: globalThis.__CI__ ? 120 * 1000 : 30 * 1000,
  hookTimeout: globalThis.__CI__ ? 120 * 1000 : 30 * 1000,
});

// jest.retryTimes parity: RETRY only works in CI
if (globalThis.__CI__ && process.env.RETRY) {
  vi.setConfig({ retry: Number(process.env.RETRY) });
}

const { getMixpanelState } = vi.hoisted(() => {
  const state = { identify: null };
  return { getMixpanelState: () => state };
});

vi.mock('mixpanel-browser', () => {
  const state = getMixpanelState();
  const mock = {
    identify: vi.fn((id) => {
      state.identify = id;
    }),
    reset: vi.fn(() => {
      state.identify = null;
    }),
    init: vi.fn(),
    set_config: vi.fn(),
    get_config: vi.fn(),
    get_distinct_id: vi.fn(() => state.identify),
    track: vi.fn(),
  };
  return { ...mock, default: mock };
});

beforeEach(() => {
  if (globalThis.log) {
    const testName = expect.getState().currentTestName;
    globalThis.log(`[🧪] ${testName}`);
    globalThis.log('------------------------------------------');
  }
});

afterEach(() => {
  if (globalThis.log) {
    globalThis.log(`----------------teardown------------------`);

    if (globalThis.consoleMessages) {
      globalThis.consoleMessages.forEach((args) => {
        globalThis.__log(...args);
      });
      globalThis.consoleMessages.length = 0;
    }
  }
});
