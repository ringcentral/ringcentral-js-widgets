import { vi } from 'vitest';

import subscriptionBody from './data/subscription.json';

interface PubnubConstructor {
  new (options: { subscribeKey: string }): {
    encrypt(
      message: string,
      key: string,
      options: Record<string, string | number | boolean>,
    ): string;
    decrypt(...args: unknown[]): unknown;
    destroy(): void;
  };
  OPERATIONS: Record<string, string>;
  CATEGORIES: Record<string, string>;
}

const { default: RealPubnub } = await vi.importActual<{
  default: PubnubConstructor;
}>('pubnub');

type PubnubClient = InstanceType<PubnubConstructor>;
type PubnubListener = {
  message: (message: Record<string, unknown>) => void;
  status: (status: { category: string; operation: string }) => void;
};

const pubnubCache: MockedPubNub[] = [];

class MockedPubNub {
  static OPERATIONS = RealPubnub.OPERATIONS;
  static CATEGORIES = RealPubnub.CATEGORIES;
  static getLastPubnub: () => MockedPubNub | undefined;

  _subscribeKey: string;
  _realPubnub: PubnubClient | null;
  encrypt: PubnubClient['encrypt'];
  decrypt: PubnubClient['decrypt'];
  _channels: string[];
  _listeners: PubnubListener[];

  constructor({ subscribeKey }: { subscribeKey: string }) {
    this._subscribeKey = subscribeKey;
    this._realPubnub = new RealPubnub({ subscribeKey });
    this.encrypt = this._realPubnub.encrypt;
    this.decrypt = this._realPubnub.decrypt;
    this._channels = [];
    this._listeners = [];
    pubnubCache.push(this);
  }

  subscribe({ channels }: { channels: string[] }) {
    this._channels = channels;
  }

  addListener(listener: PubnubListener) {
    this._listeners.push(listener);
    setTimeout(() => this.mockedConnected(), 0);
  }

  removeAllListeners() {
    this._listeners = [];
  }

  unsubscribeAll() {}

  destroy() {
    this._realPubnub = null;
  }

  // Methods to do mocking operations
  mockedConnected() {
    for (const listen of this._listeners) {
      listen.status({
        category: 'PNConnectedCategory',
        operation: 'PNSubscribeOperation',
      });
    }
  }

  mockCallMessage(activeCallsBody: unknown[]) {
    const encrypted = this._realPubnub!.encrypt(
      JSON.stringify({
        uuid: '1088719898803550582-8036702296129764',
        event:
          '/restapi/v1.0/account/160746006/extension/160751006/presence?detailedTelephonyState=true&sipData=true',
        timestamp: new Date().toISOString(),
        subscriptionId: '24dcfdcf-e7d0-4930-9edb-555ec11843b9',
        body: {
          allowSeeMyPresence: true,
          dndStatus: 'TakeAllCalls',
          extensionId: 160751006,
          meetingsStatus: 'Disconnected',
          pickUpCallsOnHold: false,
          presenceStatus: 'Busy',
          ringOnMonitoredCall: false,
          sequence: 368997,
          telephonyStatus: 'OnHold',
          userStatus: 'Available',
          activeCalls: activeCallsBody,
          totalActiveCalls: activeCallsBody.length,
        },
      }),
      subscriptionBody.deliveryMode.encryptionKey,
      {
        encryptKey: false,
        keyEncoding: 'base64',
        keyLength: 128,
        mode: 'ecb',
      },
    );
    this.mockMessage(encrypted);
  }

  mockMessage(msg: unknown) {
    const pubnubMsg = {
      channel: this._channels[0],
      subscription: undefined,
      actualChannel: null,
      subscribedChannel: this._channels[0],
      timetoken: '14933652238078468',
      publisher: undefined,
      message: msg,
    };
    this._listeners.forEach((l) => l.message(pubnubMsg));
  }

  mockPresence(msg: unknown) {
    const pubnubMsg = {
      channel: this._channels[0],
      subscription: undefined,
      actualChannel: null,
      subscribedChannel: this._channels[0],
      timetoken: '14933652238078468',
      publisher: undefined,
      message: msg,
    };
    this._listeners.forEach((l) => l.message(pubnubMsg));
  }
}

MockedPubNub.getLastPubnub = function getLastPubnub() {
  return pubnubCache[pubnubCache.length - 1];
};

export default MockedPubNub;
