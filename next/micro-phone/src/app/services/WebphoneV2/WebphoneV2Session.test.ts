import { EventEmitter } from 'events';

import {
  getHeader,
  getPeerName,
  getPeerNumber,
  getTransferIdentity,
  normalizeSession,
  readSessionValue,
  selectSessionIds,
  type WebPhoneSession,
  type WebphoneV2SessionRecord,
} from './WebphoneV2Session';

const createSession = (state: string = 'ringing', callId = 'call-1') => {
  const events = new EventEmitter();
  return {
    callId,
    sessionId: 's-1',
    partyId: 'p-1',
    direction: 'inbound',
    state,
    localPeer: '<sip:1001@sip.example.com>;tag=to-tag',
    remotePeer: '"Caller" <sip:+15550001@sip.example.com>;tag=from-tag',
    localNumber: '1001',
    remoteNumber: '+15550001',
    localTag: 'to-tag',
    remoteTag: 'from-tag',
    on: events.on.bind(events),
    off: events.off.bind(events),
  } as unknown as WebPhoneSession;
};

describe('WebphoneV2 session helpers', () => {
  it('parses headers, peer identity, and asserted transfer identity', () => {
    const message = {
      headers: { 'p-asserted-identity': '"Name" <tel:+15550002>' },
    };

    expect(getHeader(message, 'P-Asserted-Identity')).toBe(
      '"Name" <tel:+15550002>',
    );
    expect(getPeerName('"Caller" <sip:+15550001@example.com>')).toBe('Caller');
    expect(getPeerNumber('<sip:+15550001@example.com>')).toBe('+15550001');
    expect(getTransferIdentity('"Name" <tel:+15550002>')).toEqual({
      name: 'Name',
      number: '+15550002',
    });
  });

  it('handles unquoted and malformed peer identities without backtracking', () => {
    expect(getPeerName(undefined)).toBe('');
    expect(getPeerName('Caller <sip:+15550001@example.com>')).toBe('Caller');
    expect(getPeerName('"Caller <sip:+15550001@example.com>')).toBe('Caller');
    expect(getPeerName('Caller')).toBe('');
    expect(getPeerName('Caller" <sip:+15550001@example.com>')).toBe('Caller');
    expect(getTransferIdentity('Caller')).toBeNull();
    expect(getTransferIdentity('<tel:+15550002>')).toEqual({
      name: '',
      number: '+15550002',
    });
    expect(getPeerNumber(undefined)).toBe('');
  });

  it('uses fallback values when session access throws', () => {
    expect(readSessionValue(() => 'value', 'fallback')).toBe('value');
    expect(readSessionValue(() => undefined, 'fallback')).toBe('fallback');
    expect(
      readSessionValue(() => {
        throw new Error('unavailable');
      }, 'fallback'),
    ).toBe('fallback');
  });

  it('normalizes latest displayed identity separately from transfer origin', () => {
    const session = createSession();
    const initial = normalizeSession({ session, now: 1 });
    const record: WebphoneV2SessionRecord = {
      session,
      normalized: initial,
      revision: 1,
      finalized: false,
      displayedFromNumber: '+15550002',
      displayedFromName: 'Transferred',
      receivedTransferFromNumber: '+15550001',
      receivedTransferFromName: 'Caller',
    };

    expect(
      normalizeSession({ session, previous: initial, record, now: 2 }),
    ).toMatchObject({
      from: '+15550002',
      fromNumber: '+15550002',
      fromUserName: 'Transferred',
      receivedTransferFromNumber: '+15550001',
      receivedTransferFromName: 'Caller',
    });
  });

  it('preserves warm-transfer identity from the active record', () => {
    const session = createSession();
    const normalized = normalizeSession({
      session,
      record: {
        warmTransferSessionId: 'transfer-1',
      } as WebphoneV2SessionRecord,
      now: 1,
    });

    expect(normalized.warmTransferSessionId).toBe('transfer-1');
  });

  it('selects latest active and ringing sessions', () => {
    const active = normalizeSession({
      session: createSession('answered', 'active-call'),
      now: 2,
    });
    const ringing = normalizeSession({
      session: createSession('ringing', 'ringing-call'),
      now: 1,
    });

    expect(selectSessionIds([ringing, active])).toEqual({
      activeSessionId: 'active-call',
      ringSessionId: 'ringing-call',
    });
  });
});
