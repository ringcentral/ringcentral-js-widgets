import { sessionStatus as legacySessionStatus } from '@ringcentral-integration/commons/modules/Webphone/sessionStatus';
import { FakeSession } from '@ringcentral-integration/mock/src/webphone/Session';

import { sessionStatus } from '../../../src/app/services/Webphone/sessionStatus';
import { normalizeSession } from '../../../src/app/services/Webphone/webphoneHelper';

describe('SIP session hold state across Webphone adapters', () => {
  test.each([legacySessionStatus.onHold, sessionStatus.onHold])(
    'preserves SDK hold state when the adapter stores %s',
    async (heldStatus) => {
      const session = new FakeSession(
        {
          id: 'held-session',
          direction: 'Outbound',
          to: '+16505550101',
          from: '+16505550102',
          callId: 'call-1',
        },
        { sessions: {} },
      );
      await session.hold();
      session.__rc_callStatus = heldStatus;
      expect(session.localHold).toBe(true);
      expect(normalizeSession(session as any)?.isOnHold).toBe(true);

      await session.unhold();
      session.__rc_callStatus = sessionStatus.connected;
      expect(session.localHold).toBe(false);
      expect(normalizeSession(session as any)?.isOnHold).toBe(false);
    },
  );
});
