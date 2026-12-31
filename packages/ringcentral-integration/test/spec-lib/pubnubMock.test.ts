import { expect, it } from 'vitest';

import MockedPubNub from '../../integration-test/mock/pubnub';

it('uses the real PubNub constructor and cryptography for mocked subscriptions', () => {
  const client = new MockedPubNub({ subscribeKey: 'test-subscribe-key' });
  const realClient = client._realPubnub!;
  const payload = { event: 'presence', body: { telephonyStatus: 'Ringing' } };
  const key = 'MDEyMzQ1Njc4OWFiY2RlZg==';
  const options = {
    encryptKey: false,
    keyEncoding: 'base64',
    keyLength: 128,
    mode: 'ecb',
  };

  try {
    const encrypted = realClient.encrypt(JSON.stringify(payload), key, options);
    expect(encrypted).not.toBe(JSON.stringify(payload));
    expect(realClient.decrypt(encrypted, key, options)).toEqual(payload);
  } finally {
    realClient.destroy();
    client.destroy();
  }
});
