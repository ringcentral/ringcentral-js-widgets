import { afterEach, describe, expect, it, vi } from 'vitest';

import { createSharedApp } from '../../src/createSharedApp';

const { createAppMock } = vi.hoisted(() => ({ createAppMock: vi.fn() }));

vi.mock('reactant-share', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  createSharedApp: createAppMock,
}));

describe('createSharedApp development timing', () => {
  afterEach(() => {
    createAppMock.mockReset();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it.each([
    { duration: 5000, rejected: false },
    { duration: 5001, rejected: true },
  ])(
    'checks the duration threshold at $duration ms',
    async ({ duration, rejected }) => {
      vi.stubEnv('NODE_ENV', 'development');
      vi.stubGlobal('app', undefined);
      vi.spyOn(console, 'log').mockImplementation(() => {});
      vi.spyOn(Date, 'now')
        .mockReturnValueOnce(1000)
        .mockReturnValueOnce(1000 + duration);
      const root = { destroy: vi.fn() };
      const underlyingDestroy = vi.fn();
      const app = {
        destroy: underlyingDestroy,
        container: { got: vi.fn().mockReturnValue(root) },
      };
      createAppMock.mockResolvedValueOnce(app);
      const pending = createSharedApp({
        main: class TestMain {},
        modules: [],
        share: { name: 'timing-test', type: 'Base' },
      });

      if (rejected) {
        await expect(pending).rejects.toThrow(
          'createSharedApp execution time is too long(5001ms)',
        );
        expect(globalThis.app).toBeUndefined();
      } else {
        await expect(pending).resolves.toBe(app);
        expect(globalThis.app).toBe(app);
        app.destroy();
        expect(root.destroy).toHaveBeenCalledOnce();
        expect(underlyingDestroy).toHaveBeenCalledOnce();
      }
    },
  );
});
