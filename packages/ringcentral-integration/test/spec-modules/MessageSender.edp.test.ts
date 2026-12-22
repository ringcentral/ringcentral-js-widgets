import { describe, expect, it, vi } from 'vitest';

import { MessageSender } from '../../modules/MessageSender';
import { mockModuleGenerator } from '../lib/mockModule';

describe('MessageSender with EDP number validation', () => {
  function createSender(parsedNumbers: unknown) {
    const sms = vi.fn().mockResolvedValue({ id: 'sms-1' });
    const pager = vi.fn().mockResolvedValue({ id: 'pager-1' });
    const validate = vi.fn().mockReturnValue({ result: true });
    const parseNumbers = vi.fn().mockResolvedValue(parsedNumbers);
    const sender = new MessageSender({
      alert: { warning: vi.fn() },
      client: {
        account: () => ({
          extension: () => ({
            sms: () => ({ post: sms }),
            companyPager: () => ({ post: pager }),
          }),
        }),
      },
      extensionInfo: { extensionNumber: '101' },
      extensionPhoneNumber: {
        smsSenderNumbers: [{ phoneNumber: '+16579999999' }],
      },
      numberValidate: { validate, parseNumbers },
      availabilityMonitor: {},
      accountInfo: { maxExtensionNumberLength: 8 },
      appFeatures: { isEDPEnabled: true },
    } as never);
    Object.assign(sender, mockModuleGenerator({}));
    return { sender, validate, parseNumbers, sms, pager };
  }

  it('deduplicates recipients and sends extensions and phone numbers through their matching APIs', async () => {
    const { sender, validate, parseNumbers, sms, pager } = createSender([
      { isAnExtension: true, availableExtension: '300', parsedNumber: '301' },
      { isAnExtension: false, parsedNumber: '+16579998888' },
    ]);

    const result = await sender.send({
      fromNumber: '+16579999999',
      toNumbers: ['301', '+16579998888', '301'],
      text: 'Hello',
    });

    expect(validate).toHaveBeenCalledExactlyOnceWith(['301', '+16579998888']);
    expect(parseNumbers).toHaveBeenCalledExactlyOnceWith([
      '301',
      '+16579998888',
    ]);
    expect(pager).toHaveBeenCalledExactlyOnceWith({
      from: { extensionNumber: '101' },
      to: [{ extensionNumber: '300' }],
      text: 'Hello',
    });
    expect(sms).toHaveBeenCalledExactlyOnceWith({
      from: { phoneNumber: '+16579999999' },
      to: [{ phoneNumber: '+16579998888' }],
      text: 'Hello',
    });
    expect(result).toEqual([{ id: 'pager-1' }, { id: 'sms-1' }]);
  });

  it('does not send when parsed recipients are unavailable', async () => {
    const { sender, sms, pager } = createSender(undefined);

    await expect(
      sender.send({
        fromNumber: '+16579999999',
        toNumbers: ['301'],
        text: 'Hello',
      }),
    ).resolves.toBeNull();
    expect(sms).not.toHaveBeenCalled();
    expect(pager).not.toHaveBeenCalled();
  });
});
