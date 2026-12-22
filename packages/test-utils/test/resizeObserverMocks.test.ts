import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const originalResizeObserver = globalThis.ResizeObserver;
const mockedModules = [
  'lodash/debounce',
  'lodash/throttle',
  'resize-observer-polyfill',
];

const clearMockModules = () => {
  for (const module of mockedModules) vi.doUnmock(module);
  vi.resetModules();
};

beforeEach(clearMockModules);
afterEach(() => {
  clearMockModules();
  globalThis.ResizeObserver = originalResizeObserver;
});

it.each([
  [
    'Juno',
    () => import('../../../next/app-demo-test/mocks/resizeObserver.mock'),
  ],
] as const)(
  '%s resize mock keeps throttle callbacks callable',
  async (_, loadMock) => {
    await loadMock();
    const { default: throttle } = await import('lodash/throttle');
    const callback = vi.fn(
      (value: string, count: number) => `${value}:${count}`,
    );

    const throttled = throttle(callback, 200);

    expect(typeof throttled).toBe('function');
    expect(vi.isMockFunction(throttled)).toBe(true);
    expect(callback).not.toHaveBeenCalled();
    expect(throttled('value', 2)).toBe('value:2');
    expect(callback).toHaveBeenCalledExactlyOnceWith('value', 2);
  },
);
