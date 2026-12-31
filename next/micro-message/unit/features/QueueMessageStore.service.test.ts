import type { MessageStoreModel } from '@ringcentral-integration/commons/interfaces/MessageStore.model';
import {
  AppFeatures,
  Auth,
  Client,
  ConnectivityMonitor,
  DataFetcher,
} from '@ringcentral-integration/micro-auth/src/app/services';
import { Toast } from '@ringcentral-integration/micro-core/src/app/services';
import {
  CallQueues,
  Grant,
} from '@ringcentral-integration/micro-phone/src/app/services';
import {
  action,
  injectable,
  Initiator,
  PortDetector,
  PortManager,
  SharedAppOptions,
  state,
  testBed,
} from '@ringcentral-integration/next-core';
import { GLOBAL_DESTROY$ } from '@ringcentral-integration/next-core/src/modules/destroy';
import { BehaviorSubject, filter, of, Subject } from 'rxjs';
import { vi } from 'vitest';

import { MessageStoreEventSubscriber } from '../../src/app/services/MessageStoreEventSubscriber';
import type {
  QueueConversationsOptions,
  QueueMessageStoreOptions,
} from '../../src/app/services/QueueConversations/QueueConversations.interface';
import { QueueMessageStore } from '../../src/app/services/QueueConversations/QueueMessageStore';

const createQueueMessageStore = ({
  hasReadTextPermission = true,
  shared = true,
  queueConversationsOptions,
  queueMessageStoreOptions,
}: {
  hasReadTextPermission?: boolean;
  shared?: boolean;
  queueConversationsOptions?: QueueConversationsOptions;
  queueMessageStoreOptions?: QueueMessageStoreOptions;
} = {}) => {
  let serverCallback: (() => void) | undefined;
  const dataFetcher = {
    ready$: of(true),
    register: vi.fn(),
    getData: vi.fn().mockReturnValue(null),
  } as unknown as import('vitest').Mocked<DataFetcher>;
  const grant = {
    ready: true,
    grants: [
      {
        extension: { id: 'q2', type: 'Department' },
        callQueueSmsRecipient: true,
      },
      {
        extension: { id: 'q1', type: 'Department' },
        callQueueSmsRecipient: true,
      },
      {
        extension: { id: 'q3', type: 'Department' },
        callQueueSmsRecipient: false,
      },
      {
        extension: { id: 'user-1', type: 'User' },
        callQueueSmsRecipient: true,
      },
    ],
  } as unknown as import('vitest').Mocked<Grant>;
  const appFeatures = {
    ready: true,
    hasReadTextPermission,
  } as unknown as import('vitest').Mocked<AppFeatures>;
  const portManager = {
    shared,
    onServer: vi.fn((callback: () => void) => {
      serverCallback = callback;
    }),
  } as unknown as import('vitest').Mocked<PortManager>;
  const store = new QueueMessageStore(
    {} as Toast,
    {} as Auth,
    {} as Client,
    dataFetcher,
    {} as ConnectivityMonitor,
    {} as MessageStoreEventSubscriber,
    appFeatures,
    grant,
    { ready: true } as CallQueues,
    portManager,
    undefined,
    undefined,
    undefined,
    queueMessageStoreOptions,
    queueConversationsOptions,
  );

  return {
    store,
    mocks: {
      appFeatures,
      dataFetcher,
      grant,
      portManager,
      runServerCallback: () => serverCallback?.(),
    },
  };
};

describe('QueueMessageStore', () => {
  it('registers main-tab initialization and exposes eligible queue permissions', () => {
    const { store, mocks } = createQueueMessageStore();

    expect(mocks.dataFetcher.register).toHaveBeenCalledTimes(1);
    expect(mocks.portManager.onServer).toHaveBeenCalledTimes(1);
    expect(store.eligibleGrantIds).toEqual(['q1', 'q2']);
    expect(store._hasPermission).toBe(true);
    expect((store as any)._readyCheck).toBe(true);
    expect((store as any)._shouldHandleInstantMessageEvent).toBe(false);
    expect((store as any)._shouldHandleMessageStoreEvent).toBe(false);

    mocks.runServerCallback();
  });

  it('initializes directly in a non-shared tab without read permission', () => {
    const { store, mocks } = createQueueMessageStore({
      hasReadTextPermission: false,
      shared: false,
    });

    expect(mocks.portManager.onServer).not.toHaveBeenCalled();
    expect(store._hasPermission).toBe(false);
    expect((store as any)._readyCheck).toBe(true);
  });

  it('disables permission when queueConversationsOptions.enable is false', () => {
    const { store } = createQueueMessageStore({
      queueConversationsOptions: { enable: false },
    });

    expect(store._hasPermission).toBe(false);
  });

  it('disables permission when queueMessageStoreOptions.enable is false', () => {
    const { store } = createQueueMessageStore({
      queueMessageStoreOptions: { enable: false },
    });

    expect(store._hasPermission).toBe(false);
  });
});

@injectable({ name: 'QueueSyncDataFetcher' })
class QueueSyncDataFetcher {
  ready$ = of(true);
  register = vi.fn();

  @state
  data: MessageStoreModel = {
    conversationList: [],
    conversationStore: {},
    syncInfo: { syncToken: 'initial-token' },
  };

  getData(source: unknown) {
    return source ? this.data : null;
  }

  getTimestamp() {
    return 0;
  }

  @action
  updateData(_source: unknown, data: MessageStoreModel) {
    this.data = data;
  }
}

const createQueueSyncStore = () => {
  const events$ = new Subject<{ event: string }>();
  const readyState$ = new BehaviorSubject(true);
  const list = vi.fn();
  const subscription = {
    readyState$,
    register: vi.fn(),
    fromMessage$: vi.fn((pattern: RegExp) =>
      events$.pipe(filter(({ event }) => pattern.test(event))),
    ),
  };
  const app = testBed({
    main: QueueMessageStore,
    devOptions: { autoComputed: true },
    modules: [
      {
        provide: SharedAppOptions,
        useValue: { name: 'queue-sync', type: 'Base' },
      },
      PortDetector,
      {
        provide: Initiator,
        useValue: { shouldActivate: false, beforeInitialize: vi.fn() },
      },
      { provide: Toast, useValue: {} },
      { provide: Auth, useValue: { ownerId: 'user-1' } },
      {
        provide: Client,
        useValue: {
          account: () => ({
            extension: () => ({ messageSync: () => ({ list }) }),
          }),
        },
      },
      { provide: DataFetcher, useClass: QueueSyncDataFetcher },
      { provide: ConnectivityMonitor, useValue: {} },
      { provide: MessageStoreEventSubscriber, useValue: {} },
      { provide: AppFeatures, useValue: { hasReadTextPermission: true } },
      {
        provide: Grant,
        useValue: {
          grants: [
            {
              extension: { id: 'q1', type: 'Department' },
              callQueueSmsRecipient: true,
            },
          ],
        },
      },
      { provide: CallQueues, useValue: {} },
      { provide: PortManager, useValue: { shared: false } },
      { provide: 'Subscription', useValue: subscription },
    ],
  });

  return {
    store: app.instance,
    list,
    emit: () =>
      events$.next({ event: '/restapi/v1.0/account/~/extension/~/shared-sms' }),
    stop: () => {
      GLOBAL_DESTROY$.next();
      events$.complete();
      readyState$.complete();
    },
  };
};

const queueMessage = (id: number) => ({
  id,
  conversation: { id: 100 },
  type: 'SMS',
  direction: 'Inbound',
  availability: 'Alive',
  readStatus: 'Unread',
  messageStatus: 'Received',
  creationTime: `2026-11-02T00:00:0${id}.000Z`,
  lastModifiedTime: `2026-11-02T00:00:0${id}.000Z`,
  from: { phoneNumber: '+15550002222' },
  to: [{ phoneNumber: '+15550001111' }],
  owner: { extensionId: 'q1' },
});

describe('QueueMessageStore WSG synchronization (RCINT-50247)', () => {
  it('schedules an incremental sync five seconds after pre-inserting an outbound message', async () => {
    vi.useFakeTimers();
    const { store, list, stop } = createQueueSyncStore();
    try {
      list.mockResolvedValue({
        records: [],
        syncInfo: { syncToken: 'next-token' },
      });

      await store.pushMessages([queueMessage(1)]);
      await vi.advanceTimersByTimeAsync(4999);
      expect(list).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(1);
      expect(list).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(5000);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      stop();
      vi.clearAllTimers();
      vi.useRealTimers();
    }
  });

  it('syncs both messages with a five-second gap after each completed request', async () => {
    vi.useFakeTimers();
    const { store, list, emit, stop } = createQueueSyncStore();
    try {
      const backendReadyAt = Date.now() + 5000;
      list
        .mockResolvedValueOnce({
          records: [queueMessage(1)],
          syncInfo: { syncToken: 'token-1' },
        })
        .mockImplementationOnce(async () => ({
          records: Date.now() >= backendReadyAt ? [queueMessage(2)] : [],
          syncInfo: { syncToken: 'token-2' },
        }))
        .mockResolvedValueOnce({
          records: [],
          syncInfo: { syncToken: 'token-3' },
        });

      emit();
      emit();
      emit();
      await vi.advanceTimersByTimeAsync(0);
      expect(list).toHaveBeenCalledTimes(1);
      expect(store.conversationStore['100'].map(({ id }) => id)).toEqual([1]);
      await vi.advanceTimersByTimeAsync(4999);
      expect(list).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(list).toHaveBeenCalledTimes(2);
      expect(list).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({ syncType: 'ISync', syncToken: 'token-1' }),
      );
      expect(store.conversationStore['100'].map(({ id }) => id)).toEqual([
        2, 1,
      ]);
      await vi.advanceTimersByTimeAsync(4999);
      expect(list).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(1);
      expect(list).toHaveBeenCalledTimes(3);
      expect(list).toHaveBeenNthCalledWith(
        3,
        expect.objectContaining({ syncToken: 'token-2' }),
      );
      expect(store.conversationStore['100'].map(({ id }) => id)).toEqual([
        2, 1,
      ]);
      await vi.advanceTimersByTimeAsync(5000);
      expect(list).toHaveBeenCalledTimes(3);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      stop();
      vi.clearAllTimers();
      vi.useRealTimers();
    }
  });

  it('waits for a slow request to complete before starting the five-second cooldown', async () => {
    vi.useFakeTimers();
    const { list, emit, stop } = createQueueSyncStore();
    try {
      let complete!: (value: {
        records: never[];
        syncInfo: { syncToken: string };
      }) => void;
      list.mockReturnValueOnce(
        new Promise((resolve) => {
          complete = resolve;
        }),
      );
      list.mockResolvedValue({
        records: [],
        syncInfo: { syncToken: 'next-token' },
      });
      emit();
      emit();
      await vi.advanceTimersByTimeAsync(8000);
      expect(list).toHaveBeenCalledTimes(1);
      complete({ records: [], syncInfo: { syncToken: 'slow-token' } });
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(4999);
      expect(list).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(list).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(5000);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      stop();
      vi.clearAllTimers();
      vi.useRealTimers();
    }
  });

  it('logs a failed sync and processes the queued notification after five seconds', async () => {
    vi.useFakeTimers();
    const { store, list, emit, stop } = createQueueSyncStore();
    const error = new Error('Message sync unavailable');
    const log = vi
      .spyOn((store as any).logger, 'error')
      .mockImplementation(() => undefined);
    try {
      list.mockRejectedValueOnce(error).mockResolvedValueOnce({
        records: [queueMessage(2)],
        syncInfo: { syncToken: 'recovered-token' },
      });
      emit();
      emit();
      await vi.advanceTimersByTimeAsync(0);
      expect(log).toHaveBeenCalledWith(
        'Shared SMS incremental sync failed',
        error,
      );
      await vi.advanceTimersByTimeAsync(4999);
      expect(list).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(list).toHaveBeenCalledTimes(2);
      expect(store.conversationStore['100'].map(({ id }) => id)).toEqual([2]);
      await vi.advanceTimersByTimeAsync(5000);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      stop();
      log.mockRestore();
      vi.clearAllTimers();
      vi.useRealTimers();
    }
  });

  it('discards queued notifications when the app is destroyed', async () => {
    vi.useFakeTimers();
    const { list, emit, stop } = createQueueSyncStore();
    try {
      list.mockResolvedValue({
        records: [],
        syncInfo: { syncToken: 'next-token' },
      });
      emit();
      emit();
      await vi.advanceTimersByTimeAsync(0);
      stop();
      await vi.advanceTimersByTimeAsync(5000);
      expect(list).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      stop();
      vi.clearAllTimers();
      vi.useRealTimers();
    }
  });
});
