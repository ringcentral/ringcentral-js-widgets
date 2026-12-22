import { vi } from 'vitest';

import { spyOnWebphone } from '../../test/utils/spyOnWebphone';

describe('spyOnWebphone', () => {
  test('observes a virtual facade command without bypassing runtime routing', async () => {
    const mute = vi.fn().mockResolvedValue(undefined);
    const facade = new Proxy(
      { isFacade: true },
      {
        get(target, key, receiver) {
          if (Reflect.has(target, key)) {
            return Reflect.get(target, key, receiver);
          }
          if (key === 'mute') return (id: string) => mute(id);
          return undefined;
        },
      },
    );
    const app = { container: { got: () => facade } };
    expect(Object.getOwnPropertyDescriptor(facade, 'mute')).toBeUndefined();

    const spy = spyOnWebphone(app, 'mute');
    const webphone = facade as unknown as { mute(id: string): Promise<void> };
    await webphone.mute('first-session');
    expect(spy).toHaveBeenCalledWith('first-session');
    expect(mute).toHaveBeenCalledWith('first-session');

    spy.mockRestore();
    await webphone.mute('second-session');
    expect(mute).toHaveBeenCalledWith('second-session');
  });

  test('also supports an existing direct V1 command', () => {
    const webphone = { hold: vi.fn() };
    const spy = spyOnWebphone({ container: { got: () => webphone } }, 'hold');
    webphone.hold('test-session');
    expect(spy).toHaveBeenCalledWith('test-session');
    spy.mockRestore();
  });
});
