import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { expect, it, vi } from 'vitest';

import { getTestRunnerMock } from '../lib/testRunnerMock';

const source = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '../lib/testRunnerMock.js'),
  'utf8',
);

it('uses native Vitest APIs alongside the vendor jest.fn bridge', () => {
  const bridge = Reflect.get(globalThis, 'jest');
  expect(bridge).not.toBe(vi);
  expect(Object.keys(bridge)).toEqual(['fn', 'advanceTimersByTime']);
  expect(bridge.advanceTimersByTime).toBe(vi.advanceTimersByTime);
  expect(bridge.fn).toBe(vi.fn);
  expect(getTestRunnerMock()).toBe(vi);
  expect(vi).not.toHaveProperty('requireActual');
  expect(vi).not.toHaveProperty('requireMock');
});

it('preserves the excluded Jest runner when vi is an inert compatibility stub', () => {
  const jest = { fn: () => {} };
  const context = {
    exports: {} as { getTestRunnerMock(): unknown },
    jest,
    vi: { mock: () => {} },
  };
  runInNewContext(source, context);
  expect(context.exports.getTestRunnerMock()).toBe(jest);
});

it('retains Jest injected into a CJS module without a global Jest value', () => {
  const injectedJest = { fn: () => {} };
  const context = {
    exports: {} as { getTestRunnerMock(): unknown },
    injectedJest,
    vi: { mock: () => {} },
  };
  runInNewContext(`(function(jest) { ${source} })(injectedJest);`, context);
  expect(context).not.toHaveProperty('jest');
  expect(context.exports.getTestRunnerMock()).toBe(injectedJest);
});

it('rejects a runtime without either runner', () => {
  const context = {
    exports: {} as { getTestRunnerMock(): unknown },
  };
  runInNewContext(source, context);
  expect(() => context.exports.getTestRunnerMock()).toThrow(
    'No test runner mock API',
  );
});
