import { vi } from 'vitest';

import { getWebphoneFacade } from './getWebphoneRuntime';

/** Spy on normalized commands, including the facade's virtual proxy methods. */
export const spyOnWebphone = (
  app: Parameters<typeof getWebphoneFacade>[0],
  method:
    | 'answer'
    | 'hangup'
    | 'hold'
    | 'makeCall'
    | 'mute'
    | 'reject'
    | 'switchCall'
    | 'toVoiceMail'
    | 'unhold',
) => {
  const webphone = getWebphoneFacade(app);
  if (webphone.isFacade && !Object.getOwnPropertyDescriptor(webphone, method)) {
    // Vitest needs a descriptor; materialize the existing forwarding function
    // on this test instance without replacing its runtime routing.
    Object.defineProperty(webphone, method, {
      configurable: true,
      writable: true,
      value: webphone[method],
    });
  }
  return vi.spyOn(webphone, method);
};
