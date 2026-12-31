import { trackEvent } from '@ringcentral-integration/micro-auth/src/app/services';
import { vi } from 'vitest';

import { MessageSender } from '../../src/app/services/MessageSender';
import type { Attachment } from '../../src/app/services/MessageSender/MessageSender.interface';

vi.mock('@ringcentral-integration/micro-auth/src/app/services', async () => {
  const actual = await vi.importActual<
    typeof import('@ringcentral-integration/micro-auth/src/app/services')
  >('@ringcentral-integration/micro-auth/src/app/services');
  return { ...actual, trackEvent: vi.fn() };
});

const createAttachment = (name: string): Attachment =>
  ({
    name,
    size: 100,
    file: { name } as File,
  }) as Attachment;

const createMessageSender = ({
  hasPermission = true,
  sharedSender = true,
  callQueueSender = false,
}: {
  hasPermission?: boolean;
  sharedSender?: boolean;
  callQueueSender?: boolean;
} = {}) => {
  const sendNewThreadMessage = vi
    .fn()
    .mockResolvedValue({ id: 'thread-message' });
  const sendSMS = vi.fn().mockResolvedValue({ id: 'sms-message' });
  const sendMMS = vi.fn().mockResolvedValue({ id: 'mms-message' });
  const sendPager = vi.fn().mockResolvedValue({ id: 'pager-message' });
  const messageSender = Object.assign(Object.create(MessageSender.prototype), {
    logger: {
      error: vi.fn(),
    },
    uniqueManager: {
      dismissAll: vi.fn().mockResolvedValue(undefined),
      unique: vi.fn((fn: () => void) => fn()),
    },
    validateContent: vi.fn().mockReturnValue(true),
    _validateToNumbers: vi.fn().mockResolvedValue({
      result: true,
      extNumbers: [],
      noExtNumbers: ['+15550002222'],
    }),
    _validateSenderNumber: vi.fn().mockReturnValue(true),
    _eventEmitter: {
      emit: vi.fn(),
    },
    _extensionPhoneNumber: {
      smsSenderNumbers: [{ phoneNumber: '+15550001111' }],
    },
    _sendSMS: sendSMS,
    _sendMMS: sendMMS,
    _sendPager: sendPager,
    setSendStatus: vi.fn(),
    _smsAttempt: vi.fn(),
    _smsSentOver: vi.fn(),
    _smsSentError: vi.fn(),
    _onSendError: vi.fn(),
  }) as MessageSender;
  Object.defineProperty(messageSender, '_messageThread', {
    configurable: true,
    value: {
      hasPermission,
      isSharedSmsSenderNumber: vi.fn().mockReturnValue(sharedSender),
      isCallQueueSmsSenderNumber: vi.fn().mockReturnValue(callQueueSender),
      sendNewThreadMessage,
    },
  });

  return {
    messageSender,
    mocks: {
      sendNewThreadMessage,
      sendSMS,
      sendMMS,
      sendPager,
    },
  };
};

describe('MessageSender', () => {
  let consoleWarnSpy: import('vitest').MockInstance;

  beforeEach(() => {
    consoleWarnSpy = vi
      .spyOn(console, 'warn')
      .mockImplementation(() => undefined);
  });

  afterEach(() => {
    consoleWarnSpy.mockRestore();
    vi.clearAllMocks();
  });

  it('routes permitted shared sender messages through message threads', async () => {
    const { messageSender, mocks } = createMessageSender();
    const attachment = createAttachment('photo.png');

    await expect(
      messageSender.send({
        fromNumber: '+15550001111',
        toNumbers: ['+15550002222'],
        text: 'hello',
        attachments: [attachment],
      }),
    ).resolves.toEqual([{ id: 'thread-message' }]);

    expect(mocks.sendNewThreadMessage).toHaveBeenCalledWith({
      fromNumber: '+15550001111',
      toNumbers: ['+15550002222'],
      text: 'hello',
      attachments: [attachment],
    });
    expect(mocks.sendMMS).not.toHaveBeenCalled();
    expect(mocks.sendSMS).not.toHaveBeenCalled();
    expect(trackEvent).toHaveBeenCalledWith('Int_Text_textSent', {
      textSentType: 'Create',
      textType: 'Shared Inbox',
      isGroupText: false,
      isPager: false,
    });
  });

  it('tracks call queue text type', async () => {
    const { messageSender } = createMessageSender({ callQueueSender: true });

    await messageSender.send({
      fromNumber: '+15550001111',
      toNumbers: ['+15550002222'],
      text: 'hello',
    });

    expect(trackEvent).toHaveBeenCalledWith('Int_Text_textSent', {
      textSentType: 'Create',
      textType: 'Call Queue',
      isGroupText: false,
      isPager: false,
    });
  });

  it('falls back to SMS when message thread permission is disabled', async () => {
    const { messageSender, mocks } = createMessageSender({
      hasPermission: false,
    });

    await expect(
      messageSender.send({
        fromNumber: '+15550001111',
        toNumbers: ['+15550002222'],
        text: 'hello',
      }),
    ).resolves.toEqual([{ id: 'sms-message' }]);

    expect(mocks.sendNewThreadMessage).not.toHaveBeenCalled();
    expect(mocks.sendSMS).toHaveBeenCalledWith({
      fromNumber: '+15550001111',
      toNumbers: ['+15550002222'],
      text: 'hello',
      attachments: [],
    });
  });

  it('falls back to SMS when sender number is not shared', async () => {
    const { messageSender, mocks } = createMessageSender({
      sharedSender: false,
    });

    await expect(
      messageSender.send({
        fromNumber: '+15550001111',
        toNumbers: ['+15550002222'],
        text: 'hello',
      }),
    ).resolves.toEqual([{ id: 'sms-message' }]);

    expect(mocks.sendNewThreadMessage).not.toHaveBeenCalled();
    expect(mocks.sendSMS).toHaveBeenCalledTimes(1);
  });

  it('creates one message thread per external recipient for broadcast sends', async () => {
    const { messageSender, mocks } = createMessageSender();
    (messageSender as any)._validateToNumbers.mockResolvedValue({
      result: true,
      extNumbers: [],
      noExtNumbers: ['+15550002222', '+15550003333'],
    });

    await expect(
      messageSender.send({
        fromNumber: '+15550001111',
        toNumbers: ['+15550002222', '+15550003333'],
        text: 'hello',
      }),
    ).resolves.toEqual([{ id: 'thread-message' }, { id: 'thread-message' }]);

    expect(mocks.sendNewThreadMessage).toHaveBeenCalledTimes(2);
    expect(mocks.sendNewThreadMessage).toHaveBeenNthCalledWith(1, {
      fromNumber: '+15550001111',
      toNumbers: ['+15550002222'],
      text: 'hello',
      attachments: [],
    });
    expect(mocks.sendNewThreadMessage).toHaveBeenNthCalledWith(2, {
      fromNumber: '+15550001111',
      toNumbers: ['+15550003333'],
      text: 'hello',
      attachments: [],
    });
    expect(mocks.sendSMS).not.toHaveBeenCalled();
  });

  it('keeps pager recipients on internal message sending', async () => {
    const { messageSender, mocks } = createMessageSender();
    (messageSender as any)._validateToNumbers.mockResolvedValue({
      result: true,
      extNumbers: ['102'],
      noExtNumbers: [],
    });

    await expect(
      messageSender.send({
        fromNumber: '+15550001111',
        toNumbers: ['102'],
        text: 'hello',
      }),
    ).resolves.toEqual([{ id: 'pager-message' }]);

    expect(mocks.sendPager).toHaveBeenCalledWith({
      toNumbers: ['102'],
      text: 'hello',
      replyOnMessageId: undefined,
    });
    expect(mocks.sendNewThreadMessage).not.toHaveBeenCalled();
    expect(mocks.sendSMS).not.toHaveBeenCalled();
    expect(mocks.sendMMS).not.toHaveBeenCalled();
  });

  it('routes multipart image messages through message threads for shared sender numbers', async () => {
    const { messageSender, mocks } = createMessageSender();
    const attachment = createAttachment('photo.png');

    await expect(
      messageSender.send({
        fromNumber: '+15550001111',
        toNumbers: ['+15550002222'],
        text: 'hello',
        attachments: [attachment],
        multipart: true,
      }),
    ).resolves.toEqual([{ id: 'thread-message' }]);

    expect(mocks.sendNewThreadMessage).toHaveBeenCalledWith({
      fromNumber: '+15550001111',
      toNumbers: ['+15550002222'],
      text: 'hello',
      attachments: [attachment],
    });
    expect(mocks.sendMMS).not.toHaveBeenCalled();
    expect(mocks.sendSMS).not.toHaveBeenCalled();
  });

  it('sends MMS with non-ASCII filename check enabled', async () => {
    const attachment = createAttachment('photo-\u00e9.png');
    const multipartPost = vi.fn().mockResolvedValue({ id: 'mms-message' });
    const messageSender = Object.assign(
      Object.create(MessageSender.prototype),
      {
        _client: {
          multipart: {
            post: multipartPost,
          },
        },
      },
    ) as MessageSender;

    await expect(
      (messageSender as any)._sendMMS({
        fromNumber: '+15550001111',
        toNumbers: ['+15550002222'],
        text: 'hello',
        attachments: [attachment],
      }),
    ).resolves.toEqual({ id: 'mms-message' });

    expect(multipartPost).toHaveBeenCalledWith(
      '/restapi/v1.0/account/~/extension/~/mms',
      {
        fields: {
          json: {
            from: { phoneNumber: '+15550001111' },
            to: [{ phoneNumber: '+15550002222' }],
            text: 'hello',
          },
        },
        files: {
          attachment: [attachment.file],
        },
        checkAllFilesNameNotHaveASCII: true,
      },
    );
  });
});
