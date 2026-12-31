import { messageTypes } from '@ringcentral-integration/commons/enums/messageTypes';

import type { FormattedConversation } from '../../src/app/services';
import { SmsConversations } from '../../src/app/services/Sms/SmsConversations';

describe('SmsConversations', () => {
  it('supports logging a one-to-one queue SMS conversation', () => {
    const smsConversations = new SmsConversations();
    const queueConversation = {
      type: messageTypes.sms,
      to: [{ phoneNumber: '+15550001111' }],
      owner: { extensionId: 'queue-1' },
    } as FormattedConversation;

    expect(smsConversations.checkIsSupportLog(queueConversation)).toBe(true);
    expect(
      smsConversations.checkIsSupportLog({
        ...queueConversation,
        to: [{ phoneNumber: '+15550001111' }, { phoneNumber: '+15550002222' }],
      }),
    ).toBe(false);
  });
});
