import { summarizeSipMessage } from './WebphoneSipLogger';

describe('summarizeSipMessage', () => {
  it('summarizes an outbound request without logging its URI or body', () => {
    const body = 'v=0\r\na=very-long-private-sdp';

    const summary = summarizeSipMessage('outbound', {
      subject: 'INVITE sip:+15551234567@sip.example.com SIP/2.0',
      headers: {
        'Call-Id': 'call-1',
        CSeq: '42 INVITE',
        'Content-Type': 'application/sdp',
        'Proxy-Authorization': 'private-token',
        From: '<sip:+15557654321@sip.example.com>',
      },
      body,
    });

    expect(summary).toEqual({
      direction: 'outbound',
      type: 'request',
      method: 'INVITE',
      statusCode: undefined,
      statusText: undefined,
      cseq: '42',
      callId: 'call-1',
      contentType: 'application/sdp',
      reason: undefined,
      bodyLength: body.length,
      hasAuthorization: true,
      hasProxyAuthenticate: false,
      hasWwwAuthenticate: false,
    });
    expect(JSON.stringify(summary)).not.toContain('+15551234567');
    expect(JSON.stringify(summary)).not.toContain('private-token');
    expect(JSON.stringify(summary)).not.toContain('very-long-private-sdp');
  });

  it('summarizes an inbound response and challenge headers', () => {
    expect(
      summarizeSipMessage('inbound', {
        subject: 'SIP/2.0 403 Forbidden',
        headers: {
          'call-id': 'call-2',
          cseq: '43 INVITE',
          'Proxy-Authenticate': 'private-challenge',
          Reason: 'SIP;cause=403;text="Forbidden"',
        },
        body: '',
      }),
    ).toEqual({
      direction: 'inbound',
      type: 'response',
      method: 'INVITE',
      statusCode: 403,
      statusText: 'Forbidden',
      cseq: '43',
      callId: 'call-2',
      contentType: undefined,
      reason: 'SIP;cause=403;text="Forbidden"',
      bodyLength: 0,
      hasAuthorization: false,
      hasProxyAuthenticate: true,
      hasWwwAuthenticate: false,
    });
  });

  it('treats malformed responses and unknown messages as safe summaries', () => {
    expect(
      summarizeSipMessage('inbound', {
        subject: `SIP/2.0 ${' '.repeat(10000)}`,
      }),
    ).toMatchObject({
      type: 'unknown',
      statusCode: undefined,
      statusText: undefined,
    });
    expect(
      summarizeSipMessage('inbound', {
        subject: 'SIP/2.0 200 OK\r\n' + 'x'.repeat(10000),
      }),
    ).toMatchObject({
      type: 'unknown',
      statusCode: undefined,
    });
  });
});
