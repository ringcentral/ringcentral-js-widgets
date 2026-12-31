import { vi } from 'vitest';
vi.mock('lodash/debounce', () => ({
  __esModule: true,
  default: vi.fn((fn) => {
    fn.cancel = vi.fn();
    return fn;
  }),
}));

vi.mock('lodash/throttle', () => ({
  __esModule: true,
  default: vi.fn,
}));

vi.mock('resize-observer-polyfill', () => ({
  __esModule: true,
  default: (cb: any) => {
    return {
      observe: (elm: HTMLElement) => {
        cb([
          {
            contentRect: {
              width: elm.dataset.testWidth || 200,
              height: elm.dataset.testHeight || 200,
            },
          },
        ]);
      },
      disconnect: vi.fn(),
    };
  },
}));
