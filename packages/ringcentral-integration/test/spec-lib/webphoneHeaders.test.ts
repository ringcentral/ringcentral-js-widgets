import { describe, expect, it } from 'vitest';

import { extractHeadersData } from '../../modules/Webphone/webphoneHelper';

describe('Webphone session headers', () => {
  it('stores party, session, and call identifiers from an incoming request', () => {
    const session = {};
    extractHeadersData(session as never, {
      'P-Rc-Api-Ids': [{ raw: 'party-id=party-1;session-id=session-1' }],
      'Call-ID': [{ raw: 'call-1' }],
    });

    expect(session).toEqual({
      __rc_partyData: { partyId: 'party-1', sessionId: 'session-1' },
      __rc_callId: 'call-1',
    });
  });

  it('leaves identifiers unchanged when the request has no usable headers', () => {
    const session = {
      __rc_partyData: {
        partyId: 'existing-party',
        sessionId: 'existing-session',
      },
      __rc_callId: 'existing-call',
    };
    extractHeadersData(session as never, {
      'P-Rc-Api-Ids': [],
      'Call-ID': [{ raw: '' }],
    });

    expect(session).toEqual({
      __rc_partyData: {
        partyId: 'existing-party',
        sessionId: 'existing-session',
      },
      __rc_callId: 'existing-call',
    });
  });
});
