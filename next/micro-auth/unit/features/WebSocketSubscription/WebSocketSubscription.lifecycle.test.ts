import {
  action,
  Initiator,
  injectable,
  ModuleStatus,
  PortManager,
  RcModule,
  SharedAppOptions,
  state,
  StoragePlugin,
  testBed,
} from '@ringcentral-integration/next-core';
import { firstValueFrom, Subject } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  Client,
  RingCentralExtensions,
  WebSocketSubscription,
} from '../../../src/app/services';

const presenceFilter = '/restapi/v1.0/account/~/extension/~/presence';
const wsUrl = 'wss://ws.example.test/notifications';

@injectable({ name: 'WebSocketTestSubscriber' })
class TestSubscriber extends RcModule {
  @state loaded = false;

  override get ready() {
    return this.loaded;
  }

  @action
  finishLoading() {
    this.loaded = true;
  }
}

function makeSdkSubscription(id: string) {
  return {
    subscriptionInfo: {
      id,
      uri: `/restapi/v1.0/subscription/${id}`,
      eventFilters: [presenceFilter],
    },
    revoke: vi.fn().mockResolvedValue(undefined),
    remove: vi.fn(),
  };
}

function createService() {
  const sdkSubscribe = vi.fn();
  const webSocketRecovered$ = new Subject<void>();
  const { instance: subscription, container } = testBed({
    main: WebSocketSubscription,
    modules: [
      TestSubscriber,
      {
        provide: Initiator,
        useValue: { shouldActivate: false, beforeInitialize: vi.fn() },
      },
      {
        provide: SharedAppOptions,
        useValue: { name: 'websocket-subscription-lifecycle', type: 'Base' },
      },
      {
        provide: PortManager,
        useValue: { onClient: vi.fn(), onServer: vi.fn() },
      },
      { provide: StoragePlugin, useValue: { enable: vi.fn() } },
      { provide: Client, useValue: {} },
      {
        provide: RingCentralExtensions,
        useValue: {
          isWebSocketReady: true,
          webSocketRecovered$,
          webSocketExtension: { subscribe: sdkSubscribe, ws: { url: wsUrl } },
        },
      },
    ],
  });
  return {
    subscription,
    sdkSubscribe,
    webSocketRecovered$,
    otherSubscriber: container.got(TestSubscriber)!,
    dispose: async () => {
      webSocketRecovered$.complete();
      await subscription.onReset();
    },
  };
}

describe('WebSocketSubscription lifecycle', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('ignores early reconnects and obtains a replacement after failed revocation', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    const { subscription, webSocketRecovered$, sdkSubscribe, dispose } =
      createService();
    const oldSubscription = makeSdkSubscription('original');
    oldSubscription.revoke.mockRejectedValueOnce(
      new Error('Subscription already revoked'),
    );
    const replacement = makeSdkSubscription('replacement');
    sdkSubscribe
      .mockResolvedValueOnce(oldSubscription)
      .mockResolvedValueOnce(replacement);
    const warn = vi
      .spyOn(subscription['logger'], 'warn')
      .mockImplementation(() => undefined);
    try {
      await subscription.onInitOnce();
      webSocketRecovered$.next();
      expect(sdkSubscribe).not.toHaveBeenCalled();

      subscription.status = ModuleStatus.Ready;
      await subscription.subscribe([presenceFilter]);
      expect(subscription.subscriptionInfo).toEqual(
        oldSubscription.subscriptionInfo,
      );

      const recovered = firstValueFrom(subscription.subscriptionRecovered$);
      webSocketRecovered$.next();
      await recovered;
      expect(oldSubscription.revoke).toHaveBeenCalledOnce();
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining('Subscription already revoked'),
      );
      expect(sdkSubscribe).toHaveBeenNthCalledWith(
        2,
        [presenceFilter],
        expect.any(Function),
        null,
      );
      expect(subscription.subscriptionReady).toBe(true);
      expect(subscription.subscriptionInfo).toEqual(
        replacement.subscriptionInfo,
      );
    } finally {
      await dispose();
    }
  });

  it('retains a recoverable token even when removing the local subscription fails', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    const { subscription, sdkSubscribe, dispose } = createService();
    const first = makeSdkSubscription('cached');
    first.remove.mockImplementationOnce(() => {
      throw new Error('Local subscription already closed');
    });
    const recovered = makeSdkSubscription('cached');
    sdkSubscribe.mockResolvedValueOnce(first).mockResolvedValueOnce(recovered);
    const log = vi
      .spyOn(subscription['logger'], 'log')
      .mockImplementation(() => undefined);
    const warn = vi
      .spyOn(subscription['logger'], 'warn')
      .mockImplementation(() => undefined);
    try {
      subscription.status = ModuleStatus.Ready;
      await subscription.subscribe([presenceFilter]);
      await subscription.onReset();

      expect(subscription.subscriptionReady).toBe(false);
      expect(subscription.subscriptionInfo).toEqual(first.subscriptionInfo);
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining('Local subscription already closed'),
      );

      await subscription.onInitSuccess();
      expect(sdkSubscribe).toHaveBeenNthCalledWith(
        2,
        [presenceFilter],
        expect.any(Function),
        first.subscriptionInfo,
      );
      expect(log).toHaveBeenCalledWith(
        '_obtainSubscription > subscription recovered',
      );
      expect(subscription.subscriptionReady).toBe(true);
    } finally {
      await dispose();
    }
  });

  it('buffers a notification for an initializing subscriber when another handler throws', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    const { subscription, sdkSubscribe, otherSubscriber, dispose } =
      createService();
    const failure = new Error('Handler failed');
    const handle = vi.fn();
    const error = vi
      .spyOn(subscription['logger'], 'error')
      .mockImplementation(() => undefined);
    sdkSubscribe.mockResolvedValue(makeSdkSubscription('active'));
    try {
      subscription.status = ModuleStatus.Ready;
      subscription.register(subscription, {
        filters: [presenceFilter],
        handler: () => {
          throw failure;
        },
      });
      subscription.register(otherSubscriber, {
        filters: [presenceFilter],
        handler: handle,
      });
      await subscription.onInitSuccess();
      const deliver = sdkSubscribe.mock.calls[0][1];
      const notification = {
        event: presenceFilter,
        body: { presenceStatus: 'Available' },
      };

      deliver(notification);
      expect(error).toHaveBeenCalledWith('_dispatchMessage error', failure);
      expect(handle).not.toHaveBeenCalled();
      expect(subscription.messageBuffer).toEqual([notification]);

      otherSubscriber.finishLoading();
      expect(handle).toHaveBeenCalledExactlyOnceWith(notification);
      expect(subscription.messageBuffer).toEqual([]);
    } finally {
      subscription.unregister(subscription);
      subscription.unregister(otherSubscriber);
      await dispose();
    }
  });
});
