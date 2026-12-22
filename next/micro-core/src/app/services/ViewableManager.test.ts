import { BehaviorSubject, defer, finalize, Subject } from 'rxjs';
import { vi } from 'vitest';

import { ViewableManager } from './ViewableManager';

describe('ViewableManager listener enablement', () => {
  const createManager = (enable?: BehaviorSubject<boolean>) => {
    let activeClientListeners = 0;
    let activeServerListeners = 0;
    const onViewable = vi.fn();
    const clientListener$ = new Subject<void>();
    const serverListener$ = new Subject<void>();
    const fromClientListener = vi.fn(() =>
      defer(() => {
        activeClientListeners += 1;
        return clientListener$.pipe(
          finalize(() => {
            activeClientListeners -= 1;
          }),
        );
      }),
    );
    const fromServerListener = vi.fn(
      (_onViewable: (items: Map<string, string[]>) => unknown) =>
        defer(() => {
          activeServerListeners += 1;
          return serverListener$.pipe(
            finalize(() => {
              activeServerListeners -= 1;
            }),
          );
        }),
    );
    const manager = Object.create(ViewableManager.prototype) as ViewableManager<
      Record<string, unknown>
    > & {
      _options: {
        enable?: BehaviorSubject<boolean>;
        onViewable: typeof onViewable;
      };
      _portManager: { shared: boolean };
      viewableManager: {
        fromClientListener: typeof fromClientListener;
        fromServerListener: typeof fromServerListener;
      };
      setupViewableManager: () => Promise<void>;
    };

    Object.assign(manager, {
      _options: { enable, onViewable },
      _portManager: { shared: false },
      viewableManager: { fromClientListener, fromServerListener },
    });

    return {
      manager,
      fromClientListener,
      fromServerListener,
      clientListener$,
      serverListener$,
      getActiveListeners: () => ({
        client: activeClientListeners,
        server: activeServerListeners,
      }),
    };
  };

  it('starts and stops both listeners as the enable observable changes', async () => {
    const enable = new BehaviorSubject(false);
    const {
      manager,
      fromClientListener,
      fromServerListener,
      clientListener$,
      serverListener$,
      getActiveListeners,
    } = createManager(enable);

    await manager.setupViewableManager();

    expect(fromClientListener).not.toHaveBeenCalled();
    expect(fromServerListener).not.toHaveBeenCalled();

    enable.next(true);

    expect(fromClientListener).toHaveBeenCalledTimes(1);
    expect(fromServerListener).toHaveBeenCalledTimes(1);
    expect(getActiveListeners()).toEqual({ client: 1, server: 1 });

    enable.next(false);

    expect(getActiveListeners()).toEqual({ client: 0, server: 0 });

    enable.next(true);

    expect(fromClientListener).toHaveBeenCalledTimes(2);
    expect(fromServerListener).toHaveBeenCalledTimes(2);
    expect(getActiveListeners()).toEqual({ client: 1, server: 1 });

    enable.next(false);
    clientListener$.complete();
    serverListener$.complete();
    enable.complete();
  });

  it('keeps both listeners enabled when no enable observable is provided', async () => {
    const {
      manager,
      fromClientListener,
      fromServerListener,
      clientListener$,
      serverListener$,
      getActiveListeners,
    } = createManager();

    await manager.setupViewableManager();

    expect(fromClientListener).toHaveBeenCalledTimes(1);
    expect(fromServerListener).toHaveBeenCalledTimes(1);
    expect(getActiveListeners()).toEqual({ client: 1, server: 1 });

    clientListener$.complete();
    serverListener$.complete();
  });
});
