import { Client } from '@ringcentral-integration/micro-auth/src/app/services';
import { Initiator, testBed } from '@ringcentral-integration/next-core';
import { vi } from 'vitest';

import { MessageStore } from '../../src/app/services/MessageStore';
import { RecentMessages } from '../../src/app/services/RecentMessages/RecentMessages';

it('keeps unread counts independent for a contact and its separate session', () => {
  const app = testBed({
    main: RecentMessages,
    modules: [
      { provide: Client, useValue: {} },
      { provide: MessageStore, useValue: { timestamp: 0 } },
      {
        provide: Initiator,
        useValue: { shouldActivate: false, beforeInitialize: vi.fn() },
      },
    ],
  });
  const contact = {
    id: 'contact-1',
    name: 'Test Contact',
    type: 'Contact',
    entityType: 'Contact',
  };

  try {
    const service = app.instance;
    expect(service.unreadMessageCounts).toEqual({});

    service.loadSuccess({
      contact,
      sessionId: null,
      messages: [
        { fromRemote: true, readStatus: 'Read' },
        { fromRemote: true, readStatus: 'Unread' },
      ],
    });
    service.loadSuccess({
      contact,
      sessionId: 'queue',
      messages: [{ fromRemote: true, readStatus: 'Read' }],
    });
    expect(service.unreadMessageCounts).toEqual({
      'contact-1': 1,
      'contact-1-queue': 0,
    });

    service.loadReset({ contact, sessionId: null });
    expect(service.unreadMessageCounts).toEqual({ 'contact-1-queue': 0 });
  } finally {
    app.destroy();
  }
});
