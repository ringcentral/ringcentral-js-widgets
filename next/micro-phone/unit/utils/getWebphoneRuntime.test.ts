import { vi } from 'vitest';

import type { WebphoneLike } from '../../src/app/services/Webphone';
import {
  getWebphoneFacade,
  getWebphoneRuntime,
} from '../../test/utils/getWebphoneRuntime';

describe('webphone test runtime helpers', () => {
  const runtime = {} as WebphoneLike;

  test('resolves the application-facing string token', () => {
    const got = vi.fn().mockReturnValue(runtime);
    expect(getWebphoneFacade({ container: { got } })).toBe(runtime);
    expect(got).toHaveBeenCalledWith('Webphone');
  });

  test('preserves direct V1 providers for consumers not using the facade', () => {
    const app = { container: { got: () => runtime } };
    expect(getWebphoneRuntime(app, 'v1')).toBe(runtime);
    for (const runtimeVersion of ['v2'] as const) {
      expect(() => getWebphoneRuntime(app, runtimeVersion)).toThrow(
        'Expected app to expose WebphoneFacade',
      );
    }
  });

  test.each(['v1', 'v2'] as const)(
    'returns the same concrete %s instance for private-method spies',
    (runtimeVersion) => {
      const facade = {
        isFacade: true,
        runtimeVersion,
        getRuntime: () => runtime,
      };
      const app = { container: { got: () => facade } };
      expect(getWebphoneFacade(app)).toBe(facade);
      expect(getWebphoneRuntime(app, runtimeVersion)).toBe(runtime);
      expect(getWebphoneRuntime(app, runtimeVersion)).toBe(runtime);
    },
  );

  test('rejects a runtime-specific assertion against the wrong backend', () => {
    const app = {
      container: {
        got: () => ({
          isFacade: true,
          runtimeVersion: 'v2',
          getRuntime: () => runtime,
        }),
      },
    };
    expect(() => getWebphoneRuntime(app, 'v1')).toThrow(
      'Expected Webphone v1, got v2',
    );
  });
});
