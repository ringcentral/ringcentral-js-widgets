import { EventEmitter } from 'events';
import type WebPhone from 'ringcentral-web-phone-v2';
import { vi } from 'vitest';

export const createWebPhoneV2Mock = () => {
  const webPhone = new EventEmitter() as any;
  webPhone.callSessions = [];
  webPhone.sipClient = Object.assign(new EventEmitter(), {
    send: vi.fn().mockResolvedValue(undefined),
  });
  webPhone.start = vi.fn().mockResolvedValue(undefined);
  webPhone.dispose = vi.fn().mockResolvedValue(undefined);
  return webPhone as WebPhone;
};
