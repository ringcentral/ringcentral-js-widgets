import type { MessageStoreModel } from '@ringcentral-integration/commons/interfaces/MessageStore.model';
import {
  AppFeatures,
  Auth,
  Client,
  ConnectivityMonitor,
  DataFetcher,
} from '@ringcentral-integration/micro-auth/src/app/services';
import { Toast } from '@ringcentral-integration/micro-core/src/app/services';
import { testBed } from '@ringcentral-integration/next-core';
import { Subject } from 'rxjs';
import { vi } from 'vitest';

import { MessageStore } from '../../src/app/services/MessageStore';
import { MessageStoreBase } from '../../src/app/services/MessageStore/MessageStoreBase';
import { MessageStoreEventSubscriber } from '../../src/app/services/MessageStoreEventSubscriber';

const createMessageStoreInstance = (
  data: Partial<MessageStoreModel> = {
    conversationList: [],
    conversationStore: {},
    syncInfo: {},
  },
) => {
  const dataFetcher = {
    register: vi.fn(),
    ready$: new Subject<never>(),
    getData: vi.fn(() => data),
    getTimestamp: vi.fn(() => Date.now()),
    updateData: vi.fn(),
    fetchData: vi.fn(),
  };

  const messageStore = testBed({
    main: MessageStore,
    modules: [
      {
        provide: Toast,
        useValue: { success: vi.fn(), danger: vi.fn() },
      },
      { provide: Auth, useValue: { ownerId: 'owner-1' } },
      { provide: Client, useValue: {} },
      { provide: DataFetcher, useValue: dataFetcher },
      { provide: ConnectivityMonitor, useValue: {} },
      {
        provide: AppFeatures,
        useValue: { hasReadMessagesPermission: true },
      },
      { provide: MessageStoreEventSubscriber, useValue: {} },
    ],
  }).instance;

  return { messageStore };
};

const createMessageStore = () => {
  const list = vi.fn().mockResolvedValue({
    records: [],
    syncInfo: {
      olderRecordsExist: false,
    },
  });
  const client = {
    account: vi.fn(() => ({
      extension: vi.fn(() => ({
        messageSync: vi.fn(() => ({
          list,
        })),
      })),
    })),
  } as unknown as import('vitest').Mocked<Client>;
  const messageStore = Object.assign(
    Object.create(MessageStoreBase.prototype),
    {
      _client: client,
      _fSyncRequestParams: {
        owner: 'Shared',
        messageType: 'SMS',
      },
    },
  ) as MessageStoreBase;

  return {
    list,
    messageStore,
  };
};

describe('MessageStoreBase', () => {
  it('applies custom request parameters only to FSync', async () => {
    const { list, messageStore } = createMessageStore();

    await messageStore._syncFunction({
      recordCount: 250,
      conversationLoadLength: 100,
    });
    await messageStore._syncFunction({
      syncToken: 'ISync',
    });

    expect(list).toHaveBeenNthCalledWith(1, {
      messageType: 'SMS',
      owner: 'Shared',
      recordCount: 250,
      recordCountPerConversation: 100,
      syncType: 'FSync',
    });
    expect(list).toHaveBeenNthCalledWith(2, {
      syncToken: 'ISync',
      syncType: 'ISync',
    });
  });

  it('keeps hidden records in the sync result', async () => {
    const { list, messageStore } = createMessageStore();
    const visibleRecord = {
      id: 1,
      creationTime: '2026-01-01T00:00:00.000Z',
    };
    const hiddenRecord = {
      id: 2,
      creationTime: '2026-01-01T00:01:00.000Z',
      hidden: true,
    };
    list.mockResolvedValueOnce({
      records: [visibleRecord, hiddenRecord],
      syncInfo: { olderRecordsExist: false },
    } as any);

    const result = await messageStore._syncFunction({ recordCount: 2 });

    expect(result).toEqual({
      records: [visibleRecord, hiddenRecord],
      syncInfo: { olderRecordsExist: false },
    });
  });

  it('uses hidden records for the pagination cursor', async () => {
    const { list, messageStore } = createMessageStore();
    const hiddenRecord = {
      id: 1,
      creationTime: '2026-01-01T00:01:00.000Z',
      hidden: true,
    };
    const visibleRecord = {
      id: 2,
      creationTime: '2026-01-01T00:00:00.000Z',
    };
    list
      .mockResolvedValueOnce({
        records: [hiddenRecord],
        syncInfo: { olderRecordsExist: true },
      } as any)
      .mockResolvedValueOnce({
        records: [visibleRecord],
        syncInfo: { olderRecordsExist: false },
      } as any);
    vi.useFakeTimers();

    try {
      const resultPromise = messageStore._syncFunction({ recordCount: 2 });
      await vi.advanceTimersByTimeAsync(500);
      const result = await resultPromise;

      expect(result.records).toEqual([hiddenRecord, visibleRecord]);
      expect(list).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({
          dateTo: hiddenRecord.creationTime,
        }),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not dispatch hidden records or notify about hidden inbound messages', () => {
    const { messageStore } = createMessageStoreInstance();
    const messageHandler = vi.fn();
    const inboundHandler = vi.fn();
    messageStore.onMessageUpdated(messageHandler);
    messageStore.newInboundMessage$.subscribe(inboundHandler);

    messageStore._dispatchMessageHandlers([
      {
        id: 1,
        hidden: true,
        direction: 'Inbound',
        readStatus: 'Unread',
        messageStatus: 'Received',
        availability: 'Alive',
        creationTime: '2026-01-01T00:00:00.000Z',
        lastModifiedTime: '2026-01-01T00:00:00.000Z',
      },
    ] as any);

    expect(messageHandler).not.toHaveBeenCalled();
    expect(inboundHandler).not.toHaveBeenCalled();
  });

  describe('allConversationsInfo', () => {
    const baseMessage = {
      type: 'SMS',
      direction: 'Outbound',
      readStatus: 'Read',
      messageStatus: 'Sent',
      availability: 'Alive',
      lastModifiedTime: 1735689600000,
    } as const;
    const conversationId = '10';
    const conversationListEntry = {
      id: conversationId,
      creationTime: 1735689600000,
      type: 'SMS',
      messageId: 2,
    };

    it('skips conversations whose first message is hidden', () => {
      const { messageStore } = createMessageStoreInstance({
        conversationList: [conversationListEntry],
        conversationStore: {
          [conversationId]: [
            {
              ...baseMessage,
              id: 2,
              conversationId,
              creationTime: 1735689600000,
              hidden: true,
            },
          ],
        },
        syncInfo: {},
      });

      expect(messageStore.allConversations).toEqual([]);
      expect(messageStore.conversationIds).toEqual([]);
      expect(messageStore.allConversationsMap).toEqual({});
    });

    it('keeps conversations with visible first message and counts unread messages', () => {
      const { messageStore } = createMessageStoreInstance({
        conversationList: [
          {
            ...conversationListEntry,
            creationTime: 1735689700000,
            messageId: 3,
          },
        ],
        conversationStore: {
          [conversationId]: [
            {
              ...baseMessage,
              id: 3,
              conversationId,
              creationTime: 1735689700000,
            },
            {
              ...baseMessage,
              id: 4,
              conversationId,
              creationTime: 1735689500000,
              direction: 'Inbound',
              readStatus: 'Unread',
            },
          ],
        },
        syncInfo: {},
      });

      expect(messageStore.allConversations).toEqual([
        expect.objectContaining({
          id: 3,
          conversationId,
          unreadCounts: 1,
        }),
      ]);
      expect(messageStore.conversationIds).toEqual([conversationId]);
    });

    it('skips conversations missing from the conversation store', () => {
      const { messageStore } = createMessageStoreInstance({
        conversationList: [conversationListEntry],
        conversationStore: {},
        syncInfo: {},
      });

      expect(messageStore.allConversations).toEqual([]);
      expect(messageStore.conversationIds).toEqual([]);
    });
  });
});
