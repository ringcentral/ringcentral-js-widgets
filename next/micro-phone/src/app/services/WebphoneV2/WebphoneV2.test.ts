import {
  Auth,
  Client,
} from '@ringcentral-integration/micro-auth/src/app/services';
import {
  Initiator,
  action,
  injectable,
  ModuleStatus,
  PortManager,
  RcModule,
  SharedAppOptions,
  state,
  StoragePlugin,
  testBed,
} from '@ringcentral-integration/next-core';
import { EventEmitter } from 'events';
import type WebPhone from 'ringcentral-web-phone-v2';
import { filter, firstValueFrom, Subject } from 'rxjs';
import { type Mock, vi } from 'vitest';

import { AudioSettings } from '../AudioSettings';
import type { WebphoneNormalizedSession } from '../Webphone/WebphoneApi.interface';
import { WebphoneMedia, type WebphoneMediaOwnerLoss } from '../WebphoneMedia';

import {
  getSipStatusCode,
  isSipAuthorizationRejection,
  WebphoneV2,
  type WebphoneV2Options,
} from './WebphoneV2';

const sipInfo = {
  authorizationId: 'authorization-1',
  domain: 'sip.example.com',
  outboundProxy: 'proxy.example.com',
  outboundProxyBackup: 'proxy-backup.example.com',
  username: '1001',
  password: 'secret',
  stunServers: [],
};

const provision = (authorizationId = sipInfo.authorizationId) =>
  ({
    device: { id: 'device-1', type: 'WebPhone' },
    sipInfo: [
      {
        ...sipInfo,
        authorizationId,
      },
    ],
  }) as any;

@injectable({ name: 'WebphoneV2TestAudioSettings' })
class WebphoneV2TestAudioSettings extends RcModule {
  @state inputDeviceId: string | null = null;

  @action
  setInputDeviceId(deviceId: string | null) {
    this.inputDeviceId = deviceId;
  }
}

const createRuntime = (
  webPhoneFactory: Mock,
  mediaOverrides: Record<string, unknown> = {},
  options: Partial<WebphoneV2Options> = {},
  portOverrides: Record<string, unknown> = {},
) => {
  let beforeLogoutHandler: (() => unknown) | undefined;
  const auth = {
    endpointId: 'endpoint-1',
    loggedIn: true,
    addBeforeLogoutHandler: vi.fn((handler: () => unknown) => {
      beforeLogoutHandler = handler;
      return vi.fn();
    }),
  };
  const post = vi.fn().mockResolvedValue({
    json: async () => provision('authorization-2'),
  });
  const client = {
    service: {
      platform: () => ({
        post,
      }),
    },
  } as unknown as Client;
  const storage = { enable: vi.fn() } as unknown as StoragePlugin;
  const portManager = {
    isServer: false,
    isWorkerMode: false,
    shared: false,
    onClient: vi.fn(),
    onServer: vi.fn(),
    ...portOverrides,
  } as unknown as PortManager;

  const webphoneMedia = {
    disposeByCallId: vi.fn(),
    ensureMediaOwner: vi.fn().mockResolvedValue(undefined),
    factory: vi.fn(),
    playDtmf: vi.fn().mockResolvedValue(undefined),
    hasOtherConnectedClients: false,
    isLocalMediaOwner: true,
    ...mediaOverrides,
  };
  const app = testBed({
    main: WebphoneV2,
    modules: [
      {
        provide: Initiator,
        useValue: { beforeInitialize: vi.fn(), shouldActivate: false },
      },
      { provide: SharedAppOptions, useValue: {} },
      { provide: Auth, useValue: auth },
      { provide: Client, useValue: client },
      { provide: StoragePlugin, useValue: storage },
      { provide: PortManager, useValue: portManager },
      {
        provide: AudioSettings,
        useClass: WebphoneV2TestAudioSettings,
      },
      {
        provide: WebphoneMedia,
        useValue: webphoneMedia,
      },
      {
        provide: 'WebphoneV2Options',
        useValue: { webPhoneFactory, ...options },
      },
    ],
  });

  return {
    post,
    runtime: app.instance,
    auth,
    audioSettings:
      app.container.got<WebphoneV2TestAudioSettings>(AudioSettings)!,
    webphoneMedia,
    portManager,
    beforeLogoutHandler: () => beforeLogoutHandler,
  };
};

const webPhone = (
  start: Mock,
  dispose = vi.fn(),
  sipClient?: { wsc: WebSocket },
) => {
  const webPhoneEvents = new EventEmitter();
  const sipClientEvents = new EventEmitter();
  return {
    start,
    dispose,
    callSessions: [],
    on: webPhoneEvents.on.bind(webPhoneEvents),
    off: webPhoneEvents.off.bind(webPhoneEvents),
    emit: webPhoneEvents.emit.bind(webPhoneEvents),
    sipClient: {
      ...sipClient,
      on: sipClientEvents.on.bind(sipClientEvents),
      off: sipClientEvents.off.bind(sipClientEvents),
      emit: sipClientEvents.emit.bind(sipClientEvents),
    },
  } as unknown as WebPhone;
};

const sdkSession = (overrides: Record<string, unknown> = {}) => {
  const events = new EventEmitter();
  return {
    callId: 'call-1',
    sessionId: 's-1',
    partyId: 'p-1',
    direction: 'inbound',
    state: 'ringing',
    localPeer: '<sip:1001@sip.example.com>;tag=to-tag',
    remotePeer: '"Caller" <sip:+15550001@sip.example.com>;tag=from-tag',
    localNumber: '1001',
    remoteNumber: '+15550001',
    localTag: 'to-tag',
    remoteTag: 'from-tag',
    on: events.on.bind(events),
    off: events.off.bind(events),
    dispose: vi.fn(),
    emit: events.emit.bind(events),
    ...overrides,
  } as any;
};

const sessionControlMessage = (callId: string, command: string) => ({
  subject: 'MESSAGE sip:1001@sip.example.com SIP/2.0',
  headers: { 'Call-Id': callId },
  body: `<Msg><Hdr Cmd="${command}" /><Bdy Cln="authorization-1" /></Msg>`,
});

const flushSessionEvents = async () => {
  await Promise.resolve();
  await Promise.resolve();
};

describe('WebphoneV2 registration lifecycle', () => {
  it('rejects an empty SIP provision before constructing the SDK', async () => {
    const factory = vi.fn();
    const { runtime, post } = createRuntime(factory);
    post.mockResolvedValueOnce({ json: async () => ({ sipInfo: [] }) });

    await expect(runtime.connect()).rejects.toThrow(
      'SIP provisioning response has no usable sipInfo',
    );
    expect(factory).not.toHaveBeenCalled();
  });

  it('binds unload handling for the module lifecycle', async () => {
    const addListener = vi.spyOn(window, 'addEventListener');
    const removeListener = vi.spyOn(window, 'removeEventListener');
    const { runtime } = createRuntime(vi.fn());

    await runtime.onInit();
    expect(addListener).toHaveBeenCalledWith(
      'beforeunload',
      expect.any(Function),
    );

    await runtime.onReset();
    expect(removeListener).toHaveBeenCalledWith(
      'beforeunload',
      expect.any(Function),
    );
  });

  it('binds unload handling in each shared browser client', () => {
    const addListener = vi.spyOn(window, 'addEventListener');
    const removeListener = vi.spyOn(window, 'removeEventListener');
    let cleanup: (() => void) | undefined;

    createRuntime(
      vi.fn(),
      {},
      {},
      {
        shared: true,
        onClient: vi.fn((callback: () => (() => void) | undefined) => {
          cleanup = callback();
        }),
      },
    );

    expect(addListener).toHaveBeenCalledWith(
      'beforeunload',
      expect.any(Function),
    );
    cleanup?.();
    expect(removeListener).toHaveBeenCalledWith(
      'beforeunload',
      expect.any(Function),
    );
  });

  it('binds unload handling in the shared tab server browser', () => {
    const addListener = vi.spyOn(window, 'addEventListener');
    const removeListener = vi.spyOn(window, 'removeEventListener');
    let cleanup: (() => void) | undefined;

    createRuntime(
      vi.fn(),
      {},
      {},
      {
        shared: true,
        isServer: true,
        onServer: vi.fn((callback: () => (() => void) | undefined) => {
          cleanup = callback();
        }),
      },
    );

    expect(addListener).toHaveBeenCalledWith(
      'beforeunload',
      expect.any(Function),
    );
    cleanup?.();
    expect(removeListener).toHaveBeenCalledWith(
      'beforeunload',
      expect.any(Function),
    );
  });

  it.each([
    [
      'recover mode with a fallback client',
      'recover',
      true,
      true,
      { shared: true, isWorkerMode: true },
      false,
    ],
    [
      'recover mode without a fallback client',
      'recover',
      false,
      true,
      { shared: true, isWorkerMode: true },
      true,
    ],
    [
      'end mode with another client',
      'end',
      true,
      true,
      { shared: true, isWorkerMode: true },
      true,
    ],
    ['a non-owner client', 'recover', false, false, { shared: true }, false],
    [
      'a shared tab server without local media',
      'end',
      false,
      false,
      { shared: true, isServer: true },
      true,
    ],
    [
      'a shared tab server in recover mode',
      'recover',
      true,
      false,
      { shared: true, isServer: true },
      true,
    ],
  ] as const)(
    'handles unload for %s',
    (
      _description,
      policy,
      hasOtherConnectedClients,
      isLocalMediaOwner,
      portOverrides,
      blocks,
    ) => {
      const { runtime } = createRuntime(
        vi.fn(),
        { hasOtherConnectedClients, isLocalMediaOwner },
        { mediaOwnerLossPolicy: policy },
        portOverrides,
      );
      runtime.sessions = [{} as WebphoneNormalizedSession];
      const event = {
        preventDefault: vi.fn(),
        returnValue: false,
      } as unknown as BeforeUnloadEvent;

      (runtime as any)._handleBeforeUnload(event);

      expect(event.preventDefault).toHaveBeenCalledTimes(Number(blocks));
      expect(event.returnValue).toBe(blocks);
    },
  );

  it('logs compact SIP summaries and removes listeners on disconnect', async () => {
    const sdk = webPhone(vi.fn().mockResolvedValue(undefined)) as any;
    const factory = vi.fn(() => sdk);
    const { runtime } = createRuntime(factory);
    const debug = vi
      .spyOn((runtime as any).logger, 'debug')
      .mockImplementation(() => undefined);

    await runtime.connect();
    sdk.sipClient.emit('outboundMessage', {
      subject: 'INVITE sip:+15551234567@sip.example.com SIP/2.0',
      headers: { 'Call-ID': 'call-1', CSeq: '42 INVITE' },
      body: 'private-sdp',
    });
    sdk.sipClient.emit('inboundMessage', {
      subject: 'SIP/2.0 403 Forbidden',
      headers: { 'Call-ID': 'call-1', CSeq: '42 INVITE' },
      body: '',
    });

    expect(debug).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining('SIP message'),
    );
    expect(debug.mock.calls[0][0]).toContain('"method":"INVITE"');
    expect(debug.mock.calls[0][0]).toContain('"bodyLength":11');
    expect(debug.mock.calls[0][0]).not.toContain('+15551234567');
    expect(debug.mock.calls[0][0]).not.toContain('private-sdp');
    expect(debug).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining('SIP message'),
    );
    expect(debug.mock.calls[1][0]).toContain('"statusCode":403');
    expect(debug.mock.calls[1][0]).toContain('"method":"INVITE"');

    await runtime.disconnect();
    sdk.sipClient.emit('inboundMessage', {
      subject: 'SIP/2.0 200 OK',
      headers: { CSeq: '43 REGISTER' },
    });
    expect(debug).toHaveBeenCalledTimes(2);
  });

  it('keeps module readiness independent from SIP registration', async () => {
    const factory = vi.fn(() => webPhone(vi.fn().mockResolvedValue(undefined)));
    const { runtime } = createRuntime(factory);
    runtime.status = ModuleStatus.Ready;

    expect(runtime.ready).toBe(true);
    expect(runtime.connected).toBe(false);

    await runtime.connect();
    await runtime.disconnect();

    expect(runtime.ready).toBe(true);
    expect(runtime.connected).toBe(false);
  });

  it('exposes connection, audio, and session state consistently', async () => {
    const { runtime } = createRuntime(vi.fn());

    expect(runtime.connecting).toBe(false);
    expect(runtime.disconnected).toBe(true);
    expect(runtime.disconnecting).toBe(false);
    expect(runtime.reconnecting).toBe(false);
    expect(runtime.inactive).toBe(false);
    expect(runtime.inactiveDisconnecting).toBe(false);
    expect(runtime.connectFailed).toBe(false);
    expect(runtime.connectError).toBe(false);
    expect(runtime.enabled).toBe(true);
    expect(runtime.isUnavailable).toBe(true);
    expect(runtime.incomingAudio).toBe(runtime.defaultIncomingAudio);
    expect(runtime.outgoingAudio).toBe(runtime.defaultOutgoingAudio);
    expect(runtime.ringSessions).toEqual([]);
    expect(runtime.onHoldSessions).toEqual([]);
    expect(runtime.sessionPhoneNumbers).toEqual([]);
    expect(runtime.ringingCallOnView).toBeNull();
    expect(runtime.activeSession).toBeNull();
    expect(runtime.ringSession).toBeNull();
    expect(runtime.outgoingAudioFile).toBe('default');
    expect(runtime.defaultIncomingAudioFile).toBe('default');
    expect(runtime.defaultOutgoingAudioFile).toBe('default');
    expect(runtime.realtimeRecoveryRetryCounts).toBe(0);
    expect(runtime.hasCallSessions).toBe(false);
    expect(runtime.isOnTransfer).toBe(false);

    await runtime.setRingtone({
      incomingAudio: runtime.defaultIncomingAudio,
      incomingAudioFile: 'default',
      outgoingAudio: runtime.defaultOutgoingAudio,
      outgoingAudioFile: 'default',
    });
    expect(runtime.incomingAudioDataUrl).toBeNull();
    expect(runtime.outgoingAudioDataUrl).toBeNull();

    await runtime.setRingtone({
      incomingAudio: 'incoming-data',
      incomingAudioFile: 'incoming.wav',
      outgoingAudio: 'outgoing-data',
      outgoingAudioFile: 'outgoing.wav',
    });
    expect(runtime.incomingAudio).toBe('incoming-data');
    expect(runtime.outgoingAudio).toBe('outgoing-data');
    expect(runtime.incomingAudioFile).toBe('incoming.wav');
    expect(runtime.outgoingAudioFile).toBe('outgoing.wav');
    await runtime.setIncomingAudioIntoStorage({
      fileName: 'stored.wav',
      dataUrl: 'stored-data',
    });
    expect(runtime.incomingAudioFile).toBe('stored.wav');
    expect(runtime.incomingAudio).toBe('stored-data');
    await runtime.loadClientAudio();
    runtime.useWebphoneMainTab();
    await expect(runtime.switchWebphoneInstance()).resolves.toBe(false);
  });

  it('reuses cached provision data after disconnect', async () => {
    const start = vi.fn().mockResolvedValue(undefined);
    const factory = vi.fn(() => webPhone(start));
    const { post, runtime } = createRuntime(factory);

    await runtime.connect();
    await runtime.disconnect();
    await runtime.connect();

    expect(post).toHaveBeenCalledTimes(1);
    expect(factory).toHaveBeenCalledTimes(2);
    expect(runtime.connected).toBe(true);
    expect(runtime.device?.id).toBe('device-1');
  });

  it('clears rejected cache and provisions once', async () => {
    const rejectedStart = vi
      .fn()
      .mockRejectedValue(
        new Error('Registration failed: SIP/2.0 403 Forbidden'),
      );
    const acceptedStart = vi.fn().mockResolvedValue(undefined);
    const factory = vi
      .fn()
      .mockReturnValueOnce(webPhone(rejectedStart))
      .mockReturnValueOnce(webPhone(acceptedStart));
    const { post, runtime } = createRuntime(factory);

    (runtime as any).sipInfo = sipInfo;
    (runtime as any).provisionedDevice = { id: 'device-old' };
    (runtime as any).sipInfoEndpointId = 'endpoint-1';

    await runtime.connect();

    expect(post).toHaveBeenCalledTimes(1);
    expect(acceptedStart).toHaveBeenCalledTimes(1);
    expect(runtime.sipInfo?.authorizationId).toBe('authorization-2');
    expect(runtime.device?.id).toBe('device-1');
    expect(runtime.connected).toBe(true);
  });

  it('keeps the runtime disconnected when a fresh SIP registration fails after logout', async () => {
    const acceptedStart = vi.fn().mockResolvedValue(undefined);
    const rejectedStart = vi
      .fn()
      .mockRejectedValue(
        new Error('Registration failed: SIP/2.0 403 Forbidden'),
      );
    const retryStarted = Promise.withResolvers<void>();
    const retryResult = Promise.withResolvers<void>();
    const retry = webPhone(
      vi.fn(() => {
        retryStarted.resolve();
        return retryResult.promise;
      }),
    );
    const factory = vi
      .fn(() => webPhone(acceptedStart))
      .mockReturnValueOnce(webPhone(acceptedStart))
      .mockReturnValueOnce(webPhone(rejectedStart))
      .mockReturnValueOnce(retry);
    const { runtime, post, auth, beforeLogoutHandler } = createRuntime(factory);

    try {
      await runtime.connect();
      await runtime.disconnect();

      const connecting = runtime.connect().catch((error: unknown) => error);
      await retryStarted.promise;
      const logout = beforeLogoutHandler()!();
      auth.loggedIn = false;
      const error = new Error('Retry transport closed');
      retryResult.reject(error);
      await logout;

      expect(await connecting).toBe(error);
      expect(runtime.disconnected).toBe(true);
      expect(runtime.device).toBeNull();
      expect(retry.dispose).toHaveBeenCalled();
      expect(post).toHaveBeenCalledTimes(2);
      auth.loggedIn = true;
      await runtime.connect();
      expect(runtime.connected).toBe(true);
    } finally {
      retryResult.resolve();
      await runtime.disconnect();
    }
  });

  it('provisions again when the authenticated endpoint changes', async () => {
    const factory = vi.fn(() => webPhone(vi.fn().mockResolvedValue(undefined)));
    const { auth, runtime, post } = createRuntime(factory);
    await runtime.connect();
    await runtime.disconnect();

    Object.assign(auth, { endpointId: 'endpoint-2' });
    post.mockResolvedValueOnce({ json: async () => provision('new-endpoint') });
    await runtime.connect();

    expect(post).toHaveBeenCalledTimes(2);
    expect(factory).toHaveBeenLastCalledWith(
      expect.objectContaining({
        sipInfo: expect.objectContaining({ authorizationId: 'new-endpoint' }),
      }),
    );
    expect(runtime.device?.id).toBe('device-1');
    await runtime.disconnect();
  });

  it.each(['fresh', 'cached'] as const)(
    'drops rejected %s SIP credentials without repeated provisioning',
    async (source) => {
      const rejection = new Error('Registration failed: SIP/2.0 403 Forbidden');
      const accepted = webPhone(vi.fn().mockResolvedValue(undefined));
      const rejected = () => webPhone(vi.fn().mockRejectedValue(rejection));
      const factory = vi.fn(rejected);
      const { runtime, post } = createRuntime(factory);
      if (source === 'cached') {
        factory.mockReturnValueOnce(accepted);
        await runtime.connect();
        await runtime.disconnect();
      }

      await expect(runtime.connect()).rejects.toThrow('403 Forbidden');
      expect(post).toHaveBeenCalledTimes(source === 'cached' ? 2 : 1);
      expect(factory).toHaveBeenCalledTimes(source === 'cached' ? 3 : 1);
      expect(runtime.sipInfo).toBeNull();
      expect(runtime.connectionStatus).toBe('connectFailed');
      await runtime.disconnect();
    },
  );

  it('retains cache on transport failure', async () => {
    const start = vi.fn().mockRejectedValue(new Error('WebSocket failed'));
    const factory = vi.fn(() => webPhone(start));
    const { post, runtime } = createRuntime(factory);

    (runtime as any).sipInfo = sipInfo;
    (runtime as any).provisionedDevice = { id: 'device-old' };
    (runtime as any).sipInfoEndpointId = 'endpoint-1';

    await expect(runtime.connect()).rejects.toThrow('WebSocket failed');

    expect(post).not.toHaveBeenCalled();
    expect(runtime.sipInfo).toBe(sipInfo);
    expect(runtime.connectionStatus).toBe('connectFailed');
  });

  it('cancels a pending provision when disconnected', async () => {
    const start = vi.fn().mockResolvedValue(undefined);
    const factory = vi.fn(() => webPhone(start));
    const { post, runtime } = createRuntime(factory);
    let resolvePost!: (response: { json: () => Promise<unknown> }) => void;
    post.mockReturnValueOnce(
      new Promise((resolve) => {
        resolvePost = resolve;
      }),
    );

    const connecting = runtime.connect();
    const disconnecting = runtime.disconnect();
    resolvePost({ json: async () => provision('authorization-2') });

    await disconnecting;
    await expect(connecting).rejects.toThrow('Webphone connection cancelled');
    expect(factory).not.toHaveBeenCalled();
    expect(runtime.disconnected).toBe(true);
  });

  it('disconnects before logout and keeps the subsequent reset idempotent', async () => {
    const start = vi.fn().mockResolvedValue(undefined);
    const dispose = vi.fn();
    const factory = vi.fn(() => webPhone(start, dispose));
    const { runtime, beforeLogoutHandler } = createRuntime(factory);

    await runtime.connect();
    await beforeLogoutHandler()?.();

    expect(runtime.disconnected).toBe(true);
    await runtime.onReset();
    expect(runtime.disconnected).toBe(true);
    expect(dispose).toHaveBeenCalledTimes(1);
  });

  it('closes the socket when SDK disposal rejects', async () => {
    const start = vi.fn().mockResolvedValue(undefined);
    const dispose = vi.fn().mockRejectedValue(new Error('unregister failed'));
    const socket = {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      close: vi.fn(),
    } as unknown as WebSocket;
    const factory = vi.fn(() => webPhone(start, dispose, { wsc: socket }));
    const { runtime } = createRuntime(factory);

    await runtime.connect();
    await runtime.disconnect();

    expect(socket.close).toHaveBeenCalledTimes(1);
  });

  it('reconnects after the registered socket closes', async () => {
    vi.useFakeTimers();
    try {
      const start = vi.fn().mockResolvedValue(undefined);
      let closeHandler!: () => void;
      const socket = {
        addEventListener: vi.fn((_type, handler) => {
          closeHandler = handler;
        }),
        removeEventListener: vi.fn(),
        close: vi.fn(),
      } as unknown as WebSocket;
      const factory = vi.fn(() => webPhone(start, vi.fn(), { wsc: socket }));
      const { runtime } = createRuntime(factory);

      await runtime.connect();
      closeHandler();
      await vi.runAllTimersAsync();
      await Promise.resolve();

      expect(factory).toHaveBeenCalledTimes(2);
      expect(runtime.connected).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('ignores a socket close after authentication has ended', async () => {
    vi.useFakeTimers();
    const socket = Object.assign(new EventTarget(), { close: vi.fn() });
    const sdk = webPhone(vi.fn().mockResolvedValue(undefined), vi.fn(), {
      wsc: socket as unknown as WebSocket,
    });
    const factory = vi.fn(() => sdk);
    const { auth, runtime } = createRuntime(factory);
    const onUnregistered = vi.fn();
    const unsubscribe = runtime.onWebphoneUnregistered(onUnregistered);

    try {
      await runtime.connect();
      auth.loggedIn = false;
      socket.dispatchEvent(new Event('close'));
      await vi.advanceTimersByTimeAsync(30_000);

      expect(factory).toHaveBeenCalledOnce();
      expect(onUnregistered).not.toHaveBeenCalled();
      expect(runtime.reconnecting).toBe(false);
    } finally {
      unsubscribe();
      await runtime.disconnect();
      vi.useRealTimers();
    }
  });

  it('times out a manual reconnect already running when socket recovery starts', async () => {
    vi.useFakeTimers();
    const socket = Object.assign(new EventTarget(), { close: vi.fn() });
    const pending = Promise.withResolvers<void>();
    const stalled = webPhone(vi.fn(() => pending.promise));
    const recoveredStart = vi.fn().mockResolvedValue(undefined);
    const factory = vi
      .fn(() => webPhone(recoveredStart))
      .mockReturnValueOnce(
        webPhone(vi.fn().mockResolvedValue(undefined), vi.fn(), {
          wsc: socket as unknown as WebSocket,
        }),
      )
      .mockReturnValueOnce(stalled);
    const { runtime } = createRuntime(factory);

    try {
      await runtime.connect();
      socket.dispatchEvent(new Event('close'));
      await vi.advanceTimersByTimeAsync(0);
      expect(runtime.realtimeRecoveryRetryCounts).toBe(1);
      const manual = runtime.connect().catch((error: unknown) => error);

      await vi.advanceTimersByTimeAsync(10_999);
      expect(factory).toHaveBeenCalledTimes(2);
      expect(stalled.dispose).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(stalled.dispose).toHaveBeenCalledOnce();
      await vi.advanceTimersByTimeAsync(2_000);
      expect(factory).toHaveBeenCalledTimes(3);
      expect(runtime.connected).toBe(true);

      pending.resolve();
      expect(await manual).toMatchObject({
        message: 'Webphone connection cancelled',
      });
      expect(runtime.connected).toBe(true);
      expect(recoveredStart).toHaveBeenCalledOnce();
    } finally {
      pending.resolve();
      try {
        await runtime.disconnect();
      } finally {
        vi.useRealTimers();
      }
    }
  });

  it('keeps calls on the replacement phone when the previous socket cleanup finishes', async () => {
    vi.useFakeTimers();
    const socket = Object.assign(new EventTarget(), { close: vi.fn() });
    const disposing = Promise.withResolvers<void>();
    const finishDispose = Promise.withResolvers<void>();
    const previous = webPhone(
      vi.fn().mockResolvedValue(undefined),
      vi.fn(() => {
        disposing.resolve();
        return finishDispose.promise;
      }),
      { wsc: socket as unknown as WebSocket },
    );
    const replacement = webPhone(vi.fn().mockResolvedValue(undefined));
    const factory = vi
      .fn()
      .mockReturnValueOnce(previous)
      .mockReturnValue(replacement);
    const { runtime, webphoneMedia } = createRuntime(factory);
    const ended = vi.fn();
    const unsubscribe = runtime.onCallEnd(ended);

    try {
      await runtime.connect();
      previous.emit(
        'inboundCall',
        sdkSession({ callId: 'old-call', webPhone: previous }),
      );
      socket.dispatchEvent(new Event('close'));
      await disposing.promise;

      await runtime.connect();
      replacement.emit(
        'inboundCall',
        sdkSession({ callId: 'new-call', webPhone: replacement }),
      );
      finishDispose.resolve();
      await vi.advanceTimersByTimeAsync(1_000);

      expect(runtime.connected).toBe(true);
      expect(factory).toHaveBeenCalledTimes(2);
      expect(runtime.sessions.map(({ id }) => id)).toEqual(['new-call']);
      expect(ended.mock.calls.map(([call]) => call.id)).toEqual(['old-call']);
      expect(webphoneMedia.disposeByCallId).not.toHaveBeenCalledWith(
        'new-call',
      );
      expect(replacement.dispose).not.toHaveBeenCalled();
    } finally {
      unsubscribe();
      finishDispose.resolve();
      try {
        await runtime.disconnect();
      } finally {
        vi.useRealTimers();
      }
    }
  });

  it('does not let stale start cleanup dispose a replacement phone', async () => {
    vi.useFakeTimers();
    try {
      let resolveOldStart!: () => void;
      const oldStart = new Promise<void>((resolve) => {
        resolveOldStart = resolve;
      });
      const oldDispose = vi.fn();
      const newDispose = vi.fn();
      const start = vi
        .fn()
        .mockReturnValueOnce(oldStart)
        .mockResolvedValueOnce(undefined);
      const factory = vi
        .fn()
        .mockReturnValueOnce(webPhone(start, oldDispose))
        .mockReturnValueOnce(webPhone(start, newDispose));
      const { runtime } = createRuntime(factory);
      (runtime as any).sipInfo = sipInfo;
      (runtime as any).provisionedDevice = { id: 'device-old' };
      (runtime as any).sipInfoEndpointId = 'endpoint-1';

      const staleConnect = runtime.connect();
      const disconnecting = runtime.disconnect();
      vi.advanceTimersByTime(5_000);
      await disconnecting;

      await runtime.connect();
      expect(runtime.connected).toBe(true);

      resolveOldStart();
      await expect(staleConnect).rejects.toThrow('connection cancelled');

      expect(newDispose).not.toHaveBeenCalled();
      expect(runtime.connected).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('continues socket recovery after a failed reconnect', async () => {
    vi.useFakeTimers();
    try {
      const firstStart = vi.fn().mockResolvedValue(undefined);
      const failedStart = vi
        .fn()
        .mockRejectedValue(new Error('WebSocket failed'));
      const recoveredStart = vi.fn().mockResolvedValue(undefined);
      let closeHandler!: () => void;
      const socket = {
        addEventListener: vi.fn((_type, handler) => {
          closeHandler = handler;
        }),
        removeEventListener: vi.fn(),
        close: vi.fn(),
      } as unknown as WebSocket;
      const factory = vi
        .fn()
        .mockReturnValueOnce(webPhone(firstStart, vi.fn(), { wsc: socket }))
        .mockReturnValueOnce(webPhone(failedStart))
        .mockReturnValueOnce(webPhone(recoveredStart));
      const { runtime } = createRuntime(factory);

      await runtime.connect();
      closeHandler();
      await vi.runAllTimersAsync();

      expect(factory).toHaveBeenCalledTimes(3);
      expect(runtime.connected).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('retries after a reconnect attempt hangs', async () => {
    vi.useFakeTimers();
    try {
      const firstStart = vi.fn().mockResolvedValue(undefined);
      const hangingStart = new Promise<void>(() => undefined);
      const hangingDispose = vi.fn();
      const recoveredStart = vi.fn().mockResolvedValue(undefined);
      let closeHandler!: () => void;
      const socket = {
        addEventListener: vi.fn((_type, handler) => {
          closeHandler = handler;
        }),
        removeEventListener: vi.fn(),
        close: vi.fn(),
      } as unknown as WebSocket;
      const factory = vi
        .fn()
        .mockReturnValueOnce(webPhone(firstStart, vi.fn(), { wsc: socket }))
        .mockReturnValueOnce(
          webPhone(
            vi.fn(() => hangingStart),
            hangingDispose,
          ),
        )
        .mockReturnValueOnce(webPhone(recoveredStart));
      const { runtime } = createRuntime(factory);

      await runtime.connect();
      closeHandler();
      await vi.runAllTimersAsync();

      expect(hangingDispose).toHaveBeenCalledTimes(1);
      expect(factory).toHaveBeenCalledTimes(3);
      expect(runtime.connected).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('WebphoneV2 SIP rejection classification', () => {
  it('extracts SIP status codes from SDK errors', () => {
    expect(
      getSipStatusCode(new Error('Registration failed: SIP/2.0 403 Forbidden')),
    ).toBe(403);
    expect(getSipStatusCode(new Error('WebSocket failed'))).toBeNull();
  });

  it('only treats authorization responses as cache invalidation', () => {
    expect(
      isSipAuthorizationRejection(new Error('SIP/2.0 401 Unauthorized')),
    ).toBe(true);
    expect(
      isSipAuthorizationRejection(new Error('SIP/2.0 403 Forbidden')),
    ).toBe(true);
    expect(isSipAuthorizationRejection(new Error('SIP/2.0 603 Decline'))).toBe(
      false,
    );
  });
});

describe('WebphoneV2 session lifecycle', () => {
  it('normalizes inbound and outbound SDK lifecycle events', async () => {
    const start = vi.fn().mockResolvedValue(undefined);
    const sdk = webPhone(start);
    const factory = vi.fn(() => sdk);
    const { runtime } = createRuntime(factory);
    const events: string[] = [];
    const subscription = runtime.callEvents$.subscribe(
      (event: { type: string }) => events.push(event.type),
    );
    const callStarted = vi.fn();
    const stopWatching = runtime.onCallStart(callStarted);

    await runtime.connect();
    const inbound = sdkSession();
    (sdk as any).emit('inboundCall', inbound);
    await flushSessionEvents();

    expect(runtime.sessions[0]).toMatchObject({
      id: 'call-1',
      direction: 'Inbound',
      callStatus: 'connecting',
      from: '+15550001',
      to: '1001',
      partyData: { partyId: 'p-1', sessionId: 's-1' },
    });
    expect(runtime.ringSessionId).toBe('call-1');

    inbound.state = 'answered';
    inbound.emit('answered');
    await flushSessionEvents();

    expect(runtime.activeSessionId).toBe('call-1');
    expect(runtime.ringSessionId).toBeNull();
    expect(events).toEqual(['callRing', 'callStart']);
    expect(callStarted).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'call-1' }),
      expect.objectContaining({ id: 'call-1' }),
    );
    stopWatching();
    subscription.unsubscribe();
    await runtime.disconnect();
  });

  it('emits registration callbacks once per connection transition', async () => {
    const factory = vi.fn(() => webPhone(vi.fn().mockResolvedValue(undefined)));
    const { runtime } = createRuntime(factory);
    const registered = vi.fn();
    const unregistered = vi.fn();
    runtime.onWebphoneRegistered(registered);
    runtime.onWebphoneUnregistered(unregistered);

    await runtime.connect();
    await runtime.connect();
    await runtime.disconnect();
    await runtime.disconnect();

    expect(registered).toHaveBeenCalledTimes(1);
    expect(unregistered).toHaveBeenCalledTimes(1);
  });

  it('publishes ringing and answered events after an SDK update fails to read peer state', async () => {
    const sdk = webPhone(vi.fn().mockResolvedValue(undefined));
    const { runtime } = createRuntime(vi.fn(() => sdk));
    const outbound = sdkSession({ direction: 'outbound', state: 'init' });
    const events = vi.fn();
    const subscription = runtime.callEvents$.subscribe(events);
    try {
      await runtime.connect();
      sdk.emit('outboundCall', outbound);
      const remotePeer = outbound.remotePeer;
      Object.defineProperty(outbound, 'remotePeer', {
        get: vi
          .fn()
          .mockImplementationOnce(() => {
            throw new Error('Peer details temporarily unavailable');
          })
          .mockReturnValue(remotePeer),
      });

      outbound.state = 'ringing';
      const progress = firstValueFrom(
        runtime.callEvents$.pipe(filter(({ type }) => type === 'callProgress')),
      );
      outbound.emit('ringing');
      outbound.emit('ringing');
      await expect(progress).resolves.toMatchObject({
        session: { id: 'call-1', callStatus: 'connecting' },
      });
      expect(events).toHaveBeenCalledTimes(2);

      outbound.state = 'answered';
      outbound.emit('answered');
      await flushSessionEvents();
      expect(events).toHaveBeenLastCalledWith(
        expect.objectContaining({
          type: 'callStart',
          session: expect.objectContaining({
            id: 'call-1',
            callStatus: 'connected',
          }),
        }),
      );
    } finally {
      subscription.unsubscribe();
      await runtime.disconnect();
    }
  });

  it('finalizes a session once when SDK emits duplicate terminal events', async () => {
    const sdk = webPhone(vi.fn().mockResolvedValue(undefined));
    const factory = vi.fn(() => sdk);
    const { runtime } = createRuntime(factory);
    const ended = vi.fn();
    runtime.onCallEnd(ended);

    await runtime.connect();
    const session = sdkSession({ direction: 'outbound', state: 'ringing' });
    (sdk as any).emit('outboundCall', session);
    session.state = 'failed';
    session.emit('failed');
    session.emit('disposed');
    await flushSessionEvents();

    expect(runtime.sessions).toEqual([]);
    expect(ended).toHaveBeenCalledTimes(1);
  });

  it('updates received-transfer identity without publishing a call event', async () => {
    const sdk = webPhone(vi.fn().mockResolvedValue(undefined));
    const factory = vi.fn(() => sdk);
    const { runtime } = createRuntime(factory);

    await runtime.connect();
    const session = sdkSession();
    (sdk as any).emit('inboundCall', session);
    await flushSessionEvents();
    let eventCount = 0;
    const subscription = runtime.callEvents$.subscribe(() => (eventCount += 1));
    (sdk.sipClient as any).emit('inboundMessage', {
      headers: {
        CSeq: '2 UPDATE',
        'Call-ID': 'CALL-1',
        'P-Asserted-Identity': '"Transferred" <sip:+15550002@sip.example.com>',
      },
    });
    subscription.unsubscribe();

    expect(eventCount).toBe(0);
    expect(runtime.sessions[0]).toMatchObject({
      from: '+15550002',
      fromNumber: '+15550002',
      fromUserName: 'Transferred',
      isReceivedTransfer: true,
      receivedTransferFromNumber: '+15550001',
      receivedTransferFromName: 'Caller',
    });

    (sdk.sipClient as any).emit('inboundMessage', {
      headers: {
        CSeq: '2 UPDATE',
        'Call-ID': 'CALL-1',
        'P-Asserted-Identity': '"Renamed" <sip:+15550002@sip.example.com>',
      },
    });
    expect(runtime.sessions[0].fromUserName).toBe('Renamed');

    session.state = 'answered';
    session.emit('answered');
    await flushSessionEvents();
    expect(runtime.sessions[0]).toMatchObject({
      from: '+15550002',
      fromNumber: '+15550002',
      fromUserName: 'Renamed',
      receivedTransferFromNumber: '+15550001',
      receivedTransferFromName: 'Caller',
    });

    (sdk.sipClient as any).emit('inboundMessage', {
      headers: {
        CSeq: '3 UPDATE',
        'Call-ID': 'CALL-1',
        'P-Asserted-Identity': '"Updated" <sip:+15550003@sip.example.com>',
      },
    });
    expect(runtime.sessions[0]).toMatchObject({
      from: '+15550003',
      fromNumber: '+15550003',
      fromUserName: 'Updated',
      receivedTransferFromNumber: '+15550001',
      receivedTransferFromName: 'Caller',
    });

    session.emit('answered');
    await flushSessionEvents();
    expect(runtime.sessions[0]).toMatchObject({
      from: '+15550003',
      fromNumber: '+15550003',
      fromUserName: 'Updated',
      receivedTransferFromNumber: '+15550001',
      receivedTransferFromName: 'Caller',
    });
  });
});

describe('WebphoneV2 call controls', () => {
  it.each([
    ['disconnect', 'hold'],
    ['disconnect', 'unhold'],
    ['socket close', 'hold'],
    ['socket close', 'unhold'],
  ] as const)(
    'answers a fresh call after %s with an obsolete %s pending',
    async (boundary, operation) => {
      const socket = Object.assign(new EventTarget(), {
        close: vi.fn(),
      }) as unknown as WebSocket;
      const oldSdk = webPhone(vi.fn().mockResolvedValue(undefined), vi.fn(), {
        wsc: socket,
      }) as any;
      const freshSdk = webPhone(vi.fn().mockResolvedValue(undefined)) as any;
      let finishOld!: () => void;
      const pending = vi.fn(
        () =>
          new Promise<void>((resolve) => {
            finishOld = resolve;
          }),
      );
      const oldSession = sdkSession({
        callId: 'obsolete',
        webPhone: oldSdk,
        state: 'answered',
        hold:
          operation === 'hold' ? pending : vi.fn().mockResolvedValue(undefined),
        unhold: pending,
      });
      const fresh = sdkSession({
        callId: 'fresh',
        webPhone: freshSdk,
        answer: vi.fn(async () => {
          fresh.state = 'answered';
          fresh.emit('answered');
        }),
      });
      const { runtime } = createRuntime(
        vi.fn().mockReturnValueOnce(oldSdk).mockReturnValue(freshSdk),
      );
      const events: unknown[] = [];
      const subscription = runtime.callEvents$.subscribe((event) =>
        events.push(event),
      );
      await runtime.connect();
      oldSdk.emit('inboundCall', oldSession);
      if (operation === 'unhold') await runtime.hold('obsolete');
      const obsolete = runtime[operation]('obsolete').catch((error) => error);
      await vi.waitFor(() => expect(pending).toHaveBeenCalledTimes(1));
      let answering: Promise<void> | undefined;
      try {
        if (boundary === 'disconnect') await runtime.disconnect();
        else {
          socket.dispatchEvent(new Event('close'));
          await vi.waitFor(() => expect(runtime.sessions).toHaveLength(0));
        }
        await runtime.connect();
        expect(runtime.connected).toBe(true);
        freshSdk.emit('inboundCall', fresh);
        answering = runtime.answer('fresh');
        await vi.waitFor(() => expect(fresh.answer).toHaveBeenCalledTimes(1));
        await answering;

        const sessions = runtime.sessions;
        const eventCount = events.length;
        finishOld();
        expect(await obsolete).toMatchObject({
          message: 'Webphone connection cancelled',
        });
        expect(runtime.sessions).toEqual(sessions);
        expect(events).toHaveLength(eventCount);
      } finally {
        finishOld();
        await Promise.allSettled([obsolete, answering]);
        subscription.unsubscribe();
        await runtime.disconnect();
      }
    },
  );

  it.each(['answer', 'makeCall', 'resume', 'startWarmTransfer'] as const)(
    'does not let obsolete automatic holds from %s affect a fresh call',
    async (operation) => {
      const oldSdk = webPhone(vi.fn().mockResolvedValue(undefined)) as any;
      const freshSdk = webPhone(vi.fn().mockResolvedValue(undefined)) as any;
      let finishOld!: () => void;
      const oldActive = sdkSession({
        callId: 'obsolete-active',
        webPhone: oldSdk,
        state: 'answered',
        hold: vi.fn(
          () =>
            new Promise<void>((resolve) => {
              finishOld = resolve;
            }),
        ),
      });
      const oldTarget = sdkSession({
        callId: 'obsolete-target',
        webPhone: oldSdk,
        state: operation === 'answer' ? 'ringing' : 'answered',
        hold: vi.fn().mockResolvedValue(undefined),
        answer: vi.fn(),
        unhold: vi.fn(),
        warmTransfer: vi.fn(),
      });
      const fresh = sdkSession({
        callId: 'fresh',
        webPhone: freshSdk,
        hold: vi.fn().mockResolvedValue(undefined),
        answer: vi.fn(async () => {
          fresh.state = 'answered';
          fresh.emit('answered');
        }),
      });
      oldSdk.call = vi.fn();
      const { runtime, webphoneMedia } = createRuntime(
        vi.fn().mockReturnValueOnce(oldSdk).mockReturnValue(freshSdk),
      );
      const events: unknown[] = [];
      const subscription = runtime.callEvents$.subscribe((event) =>
        events.push(event),
      );
      await runtime.connect();
      oldSdk.emit('inboundCall', oldActive);
      oldSdk.emit('inboundCall', oldTarget);
      if (operation === 'resume') await runtime.hold('obsolete-target');
      let obsoleteOperation: Promise<unknown>;
      if (operation === 'makeCall') {
        obsoleteOperation = runtime.makeCall({
          toNumber: '1003',
          homeCountryId: '1',
        });
      } else if (operation === 'startWarmTransfer') {
        obsoleteOperation = runtime.startWarmTransfer(
          '1003',
          'obsolete-target',
        );
      } else {
        obsoleteOperation = runtime[operation]('obsolete-target');
      }
      const obsolete = obsoleteOperation.catch((error) => error);
      await vi.waitFor(() => expect(oldActive.hold).toHaveBeenCalledTimes(1));
      let answering: Promise<void> | undefined;
      try {
        await runtime.disconnect();
        await runtime.connect();
        freshSdk.emit('inboundCall', fresh);
        answering = runtime.answer('fresh');
        await vi.waitFor(() => expect(fresh.answer).toHaveBeenCalledTimes(1));
        await answering;

        const sessions = runtime.sessions;
        const eventCount = events.length;
        webphoneMedia.ensureMediaOwner.mockClear();
        finishOld();
        expect(await obsolete).toMatchObject({
          message: 'Webphone connection cancelled',
        });
        expect(fresh.hold).not.toHaveBeenCalled();
        expect(runtime.sessions).toEqual(sessions);
        expect(events).toHaveLength(eventCount);
        expect(webphoneMedia.ensureMediaOwner).not.toHaveBeenCalled();
        expect(oldSdk.call).not.toHaveBeenCalled();
        expect(oldTarget.answer).not.toHaveBeenCalled();
        expect(oldTarget.unhold).not.toHaveBeenCalled();
        expect(oldTarget.warmTransfer).not.toHaveBeenCalled();
      } finally {
        finishOld();
        await Promise.allSettled([obsolete, answering]);
        subscription.unsubscribe();
        await runtime.disconnect();
      }
    },
  );

  it.each(['outgoing', 'warm transfer'] as const)(
    'retires the SDK on reset with %s rollback pending',
    async (operation) => {
      const oldSdk = webPhone(vi.fn().mockResolvedValue(undefined)) as any;
      const freshSdk = webPhone(vi.fn().mockResolvedValue(undefined)) as any;
      let finishRollback!: () => void;
      const first = sdkSession({
        webPhone: oldSdk,
        state: 'answered',
        hold: vi.fn().mockResolvedValue(undefined),
        unhold: vi.fn(
          () =>
            new Promise<void>((resolve) => {
              finishRollback = resolve;
            }),
        ),
        warmTransfer: vi.fn().mockRejectedValue(new Error('setup failed')),
      });
      const second = sdkSession({
        callId: 'call-2',
        webPhone: oldSdk,
        state: 'answered',
        hold: vi.fn().mockResolvedValue(undefined),
        unhold: vi.fn().mockResolvedValue(undefined),
      });
      const fresh = sdkSession({
        callId: 'fresh',
        webPhone: freshSdk,
        answer: vi.fn(async () => {
          fresh.state = 'answered';
          fresh.emit('answered');
        }),
      });
      oldSdk.call = vi.fn().mockRejectedValue(new Error('setup failed'));
      const factory = vi
        .fn()
        .mockReturnValueOnce(oldSdk)
        .mockReturnValue(freshSdk);
      const { runtime } = createRuntime(factory);
      const events: unknown[] = [];
      const subscription = runtime.callEvents$.subscribe((event) =>
        events.push(event),
      );
      await runtime.connect();
      oldSdk.emit('inboundCall', first);
      oldSdk.emit('inboundCall', second);
      const obsolete = (
        operation === 'outgoing'
          ? runtime.makeCall({ toNumber: '1003', homeCountryId: '1' })
          : runtime.startWarmTransfer('1003', 'call-1')
      ).catch((error) => error);
      await vi.waitFor(() => expect(finishRollback).toBeDefined());
      let answering: Promise<void> | undefined;
      try {
        await runtime.onReset();
        expect(oldSdk.dispose).toHaveBeenCalledTimes(1);
        expect(runtime.disconnected).toBe(true);
        expect(runtime.sessions).toHaveLength(0);

        await runtime.onInit();
        await runtime.connect();
        expect(factory).toHaveBeenCalledTimes(2);
        freshSdk.emit('inboundCall', fresh);
        answering = runtime.answer('fresh');
        await vi.waitFor(() => expect(fresh.answer).toHaveBeenCalledTimes(1));
        await answering;
        expect(runtime.sessions).toMatchObject([
          { id: 'fresh', isOnHold: false },
        ]);

        const sessions = runtime.sessions;
        const eventCount = events.length;
        finishRollback();
        expect(await obsolete).toMatchObject({ message: 'setup failed' });
        expect(runtime.sessions).toEqual(sessions);
        expect(events).toHaveLength(eventCount);
        expect(second.unhold).not.toHaveBeenCalled();
      } finally {
        finishRollback();
        await Promise.allSettled([obsolete, answering]);
        subscription.unsubscribe();
        await runtime.onReset();
        await runtime.disconnect();
      }
    },
  );

  it('serializes concurrent resumes so only the last selected call is unheld', async () => {
    const sdk = webPhone(vi.fn().mockResolvedValue(undefined)) as any;
    const first = sdkSession({
      state: 'answered',
      hold: vi.fn().mockResolvedValue(undefined),
      unhold: vi.fn().mockResolvedValue(undefined),
    });
    const second = sdkSession({
      callId: 'call-2',
      state: 'answered',
      hold: vi.fn().mockResolvedValue(undefined),
      unhold: vi.fn().mockResolvedValue(undefined),
    });
    const { runtime } = createRuntime(vi.fn(() => sdk));
    await runtime.connect();
    sdk.emit('inboundCall', first);
    sdk.emit('inboundCall', second);
    await runtime.hold('call-1');
    await runtime.hold('call-2');
    let finish!: () => void;
    first.unhold.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );

    const resumeFirst = runtime.resume('call-1');
    await vi.waitFor(() => expect(first.unhold).toHaveBeenCalledTimes(1));
    const resumeSecond = runtime.resume('call-2');
    await flushSessionEvents();
    expect(second.unhold).not.toHaveBeenCalled();

    finish();
    await Promise.all([resumeFirst, resumeSecond]);
    expect(runtime.sessions.find(({ id }) => id === 'call-1')?.isOnHold).toBe(
      true,
    );
    expect(runtime.sessions.find(({ id }) => id === 'call-2')?.isOnHold).toBe(
      false,
    );
    expect(first.hold).toHaveBeenCalledTimes(2);
  });

  it('orders an explicit hold after an in-flight resume of the same call', async () => {
    const sdk = webPhone(vi.fn().mockResolvedValue(undefined)) as any;
    let finish!: () => void;
    const session = sdkSession({
      state: 'answered',
      hold: vi.fn().mockResolvedValue(undefined),
      unhold: vi.fn(
        () =>
          new Promise<void>((resolve) => {
            finish = resolve;
          }),
      ),
    });
    const { runtime } = createRuntime(vi.fn(() => sdk));
    await runtime.connect();
    sdk.emit('inboundCall', session);
    await runtime.hold('call-1');

    const resuming = runtime.resume('call-1');
    await vi.waitFor(() => expect(finish).toBeDefined());
    const holding = runtime.hold('call-1');
    await flushSessionEvents();
    expect(session.hold).toHaveBeenCalledTimes(1);
    finish();
    await Promise.all([resuming, holding]);

    expect(session.hold).toHaveBeenCalledTimes(2);
    expect(runtime.sessions[0].isOnHold).toBe(true);
  });

  it('queues outgoing creation behind an answer and holds the answered call', async () => {
    const sdk = webPhone(vi.fn().mockResolvedValue(undefined)) as any;
    let finishAnswer!: () => void;
    const incoming = sdkSession({
      hold: vi.fn().mockResolvedValue(undefined),
      answer: vi.fn(
        () =>
          new Promise<void>((resolve) => {
            finishAnswer = () => {
              incoming.state = 'answered';
              incoming.emit('answered');
              resolve();
            };
          }),
      ),
    });
    const outgoing = sdkSession({ callId: 'call-2', direction: 'outbound' });
    sdk.call = vi.fn(() => {
      sdk.emit('outboundCall', outgoing);
      return Promise.resolve(outgoing);
    });
    const { runtime } = createRuntime(vi.fn(() => sdk));
    await runtime.connect();
    sdk.emit('inboundCall', incoming);

    const answering = runtime.answer('call-1');
    await vi.waitFor(() => expect(finishAnswer).toBeDefined());
    const makingCall = runtime.makeCall({
      toNumber: '1003',
      homeCountryId: '1',
    });
    await flushSessionEvents();
    expect(sdk.call).not.toHaveBeenCalled();
    finishAnswer();
    await answering;
    await expect(makingCall).resolves.toEqual({ id: 'call-2' });
    expect(incoming.hold).toHaveBeenCalledTimes(1);
    expect(runtime.sessions.find(({ id }) => id === 'call-1')?.isOnHold).toBe(
      true,
    );
  });

  it('keeps the original call held after failed answer and allows explicit resume', async () => {
    const sdk = webPhone(vi.fn().mockResolvedValue(undefined)) as any;
    const original = sdkSession({
      state: 'answered',
      hold: vi.fn().mockResolvedValue(undefined),
      unhold: vi.fn().mockResolvedValue(undefined),
    });
    const incoming = sdkSession({
      callId: 'call-2',
      answer: vi.fn().mockRejectedValue(new Error('answer failed')),
    });
    const { runtime } = createRuntime(vi.fn(() => sdk));
    await runtime.connect();
    sdk.emit('inboundCall', original);
    sdk.emit('inboundCall', incoming);

    await expect(runtime.answer('call-2')).rejects.toThrow('answer failed');
    expect(runtime.sessions.find(({ id }) => id === 'call-1')?.isOnHold).toBe(
      true,
    );
    expect(original.unhold).not.toHaveBeenCalled();
    await runtime.resume('call-1');
    expect(original.unhold).toHaveBeenCalledTimes(1);
  });

  it('answers the next call when the current call ends during its hold request', async () => {
    const sdk = webPhone(vi.fn().mockResolvedValue(undefined));
    const { runtime } = createRuntime(vi.fn(() => sdk));
    let finishHold!: () => void;
    const holding = new Promise<void>((resolve) => {
      finishHold = resolve;
    });
    let notifyHold!: () => void;
    const holdStarted = new Promise<void>((resolve) => {
      notifyHold = resolve;
    });
    const original = sdkSession({
      state: 'answered',
      hold: vi.fn(() => {
        notifyHold();
        return holding;
      }),
    });
    const incoming = sdkSession({
      callId: 'incoming',
      answer: vi.fn(async () => {
        incoming.state = 'answered';
        incoming.emit('answered');
      }),
    });
    const onHold = vi.fn();
    const stopHold = runtime.onCallHold(onHold);
    try {
      await runtime.connect();
      sdk.emit('inboundCall', original);
      sdk.emit('inboundCall', incoming);
      const answering = runtime.answer('incoming');
      await holdStarted;

      original.state = 'disposed';
      original.emit('disposed');
      await flushSessionEvents();
      finishHold();
      await answering;

      expect(onHold).not.toHaveBeenCalled();
      expect(incoming.answer).toHaveBeenCalledOnce();
      expect(runtime.sessions.map(({ id }) => id)).toEqual(['incoming']);
    } finally {
      finishHold();
      stopHold();
      await runtime.disconnect();
    }
  });

  it.each(['hangup', 'reset', 'disconnect'] as const)(
    'does not activate a queued target after %s',
    async (boundary) => {
      const sdk = webPhone(vi.fn().mockResolvedValue(undefined)) as any;
      let finish!: () => void;
      const first = sdkSession({
        state: 'answered',
        hold: vi.fn().mockResolvedValue(undefined),
        unhold: vi.fn(
          () =>
            new Promise<void>((resolve) => {
              finish = resolve;
            }),
        ),
        hangup: vi.fn().mockResolvedValue(undefined),
      });
      const second = sdkSession({
        callId: 'call-2',
        state: 'answered',
        hold: vi.fn().mockResolvedValue(undefined),
        unhold: vi.fn().mockResolvedValue(undefined),
        hangup: vi.fn().mockResolvedValue(undefined),
      });
      const { runtime } = createRuntime(vi.fn(() => sdk));
      await runtime.connect();
      sdk.emit('inboundCall', first);
      sdk.emit('inboundCall', second);
      await runtime.hold('call-1');
      await runtime.hold('call-2');
      const firstResult = runtime.resume('call-1').catch((error) => error);
      await vi.waitFor(() => expect(finish).toBeDefined());
      const queuedResult = runtime.resume('call-2').catch((error) => error);

      if (boundary === 'hangup') await runtime.hangup('call-2');
      else if (boundary === 'reset') await runtime.onReset();
      else await runtime.disconnect();
      finish();
      await firstResult;
      expect(await queuedResult).toBeInstanceOf(Error);
      expect(second.unhold).not.toHaveBeenCalled();
    },
  );

  it('serializes outgoing creation behind warm-transfer setup', async () => {
    const sdk = webPhone(vi.fn().mockResolvedValue(undefined)) as any;
    let finishConsultation!: (value: {
      newSession: ReturnType<typeof sdkSession>;
    }) => void;
    const source = sdkSession({
      state: 'answered',
      hold: vi.fn().mockResolvedValue(undefined),
      warmTransfer: vi.fn(
        () =>
          new Promise((resolve) => {
            finishConsultation = resolve;
          }),
      ),
    });
    const consultation = sdkSession({
      callId: 'consultation',
      direction: 'outbound',
      state: 'answered',
      hold: vi.fn().mockResolvedValue(undefined),
    });
    const outgoing = sdkSession({ callId: 'outgoing', direction: 'outbound' });
    sdk.call = vi.fn(() => {
      sdk.emit('outboundCall', outgoing);
      return Promise.resolve(outgoing);
    });
    const { runtime } = createRuntime(vi.fn(() => sdk));
    await runtime.connect();
    sdk.emit('inboundCall', source);

    const consulting = runtime.startWarmTransfer('1003', 'call-1');
    await vi.waitFor(() => expect(finishConsultation).toBeDefined());
    const makingCall = runtime.makeCall({
      toNumber: '1004',
      homeCountryId: '1',
    });
    await flushSessionEvents();
    expect(sdk.call).not.toHaveBeenCalled();
    finishConsultation({ newSession: consultation });
    await expect(consulting).resolves.toEqual({ id: 'consultation' });
    await expect(makingCall).resolves.toEqual({ id: 'outgoing' });
    expect(consultation.hold).toHaveBeenCalledTimes(1);
  });

  it('does not answer after disconnect while media ownership is pending', async () => {
    const sdk = webPhone(vi.fn().mockResolvedValue(undefined)) as any;
    const incoming = sdkSession({
      answer: vi.fn(),
      hangup: vi.fn().mockResolvedValue(undefined),
    });
    const { runtime, webphoneMedia } = createRuntime(vi.fn(() => sdk));
    await runtime.connect();
    sdk.emit('inboundCall', incoming);
    let finishMedia!: () => void;
    webphoneMedia.ensureMediaOwner.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finishMedia = resolve;
        }),
    );
    const answering = runtime.answer('call-1').catch((error) => error);
    await vi.waitFor(() => expect(finishMedia).toBeDefined());
    await runtime.disconnect();
    finishMedia();

    expect(await answering).toMatchObject({
      message: 'Webphone connection cancelled',
    });
    expect(incoming.answer).not.toHaveBeenCalled();
  });

  it('finishes failed-creation rollback before starting the next outgoing creation', async () => {
    const sdk = webPhone(vi.fn().mockResolvedValue(undefined)) as any;
    const source = sdkSession({
      state: 'answered',
      hold: vi.fn().mockResolvedValue(undefined),
      unhold: vi.fn().mockResolvedValue(undefined),
    });
    sdk.callSessions.push(source);
    sdk.call = vi.fn().mockRejectedValue(new Error('setup failed'));
    const { runtime } = createRuntime(vi.fn(() => sdk));
    await runtime.connect();
    sdk.emit('inboundCall', source);
    await flushSessionEvents();
    let finish!: () => void;
    source.unhold.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    const first = runtime
      .makeCall({ toNumber: '1003', homeCountryId: '1' })
      .catch((error) => error);
    await vi.waitFor(() => expect(finish).toBeDefined());
    const second = runtime
      .makeCall({ toNumber: '1004', homeCountryId: '1' })
      .catch((error) => error);
    await flushSessionEvents();
    expect(sdk.call).toHaveBeenCalledTimes(1);
    expect(source.hold).toHaveBeenCalledTimes(1);
    finish();
    expect(await first).toMatchObject({ message: 'setup failed' });
    expect(await second).toMatchObject({ message: 'setup failed' });
    expect(source.unhold).toHaveBeenCalledTimes(2);
    expect(runtime.sessions[0].isOnHold).toBe(false);
  });

  it.each([false, true])(
    'failed creation restores only automatic holds (pre-held: %s)',
    async (preHeld) => {
      const sdk = webPhone(vi.fn().mockResolvedValue(undefined)) as any;
      const session = sdkSession({
        state: 'answered',
        hold: vi.fn().mockResolvedValue(undefined),
        unhold: vi.fn().mockResolvedValue(undefined),
      });
      sdk.callSessions.push(session);
      sdk.call = vi.fn().mockRejectedValue(new Error('setup failed'));
      const { runtime } = createRuntime(vi.fn(() => sdk));
      await runtime.connect();
      sdk.emit('inboundCall', session);
      await flushSessionEvents();
      if (preHeld) await runtime.hold('call-1');
      await expect(
        runtime.makeCall({ toNumber: '1003', homeCountryId: '1' }),
      ).rejects.toThrow('setup failed');
      expect(runtime.sessions).toHaveLength(1);
      expect(runtime.sessions[0].isOnHold).toBe(preHeld);
      expect(session.unhold).toHaveBeenCalledTimes(preHeld ? 0 : 1);
    },
  );

  it.each(['media owner', 'later hold', 'rollback'] as const)(
    'preserves the original creation error on %s failure',
    async (failure) => {
      const sdk = webPhone(vi.fn().mockResolvedValue(undefined)) as any;
      const source = sdkSession({
        state: 'answered',
        hold: vi.fn().mockResolvedValue(undefined),
        unhold: vi.fn().mockResolvedValue(undefined),
      });
      sdk.callSessions.push(source);
      sdk.call = vi.fn().mockImplementation(() => {
        throw new Error('setup failed');
      });
      const { runtime, webphoneMedia } = createRuntime(vi.fn(() => sdk));
      await runtime.connect();
      sdk.emit('inboundCall', source);
      await flushSessionEvents();
      if (failure === 'media owner')
        webphoneMedia.ensureMediaOwner.mockRejectedValueOnce(
          new Error('setup failed'),
        );
      if (failure === 'rollback')
        source.unhold.mockRejectedValueOnce(new Error('rollback failed'));
      if (failure === 'later hold') {
        const other = sdkSession({
          callId: 'call-2',
          state: 'answered',
          hold: vi.fn().mockRejectedValue(new Error('setup failed')),
        });
        sdk.callSessions.push(other);
        sdk.emit('inboundCall', other);
        await flushSessionEvents();
      }
      await expect(
        runtime.makeCall({ toNumber: '1003', homeCountryId: '1' }),
      ).rejects.toThrow('setup failed');
      expect(source.unhold).toHaveBeenCalledTimes(1);
      expect(
        runtime.sessions.find((session) => session.id === 'call-1')?.isOnHold,
      ).toBe(failure === 'rollback');
    },
  );

  it('submits complete extended controls once and awaits the media completion signal', async () => {
    const sdk = webPhone(vi.fn().mockResolvedValue(undefined)) as any;
    const session = sdkSession({ direction: 'outbound', state: 'ringing' });
    sdk.call = vi.fn(() => {
      sdk.callSessions.push(session);
      sdk.emit('outboundCall', session);
      return Promise.resolve(session);
    });
    const { runtime, webphoneMedia } = createRuntime(vi.fn(() => sdk));
    await runtime.connect();
    await runtime.makeCall({
      toNumber: '1003',
      homeCountryId: '1',
      extendedControls: ['1234567890123456', ',', ',', '78#'],
    });
    expect(webphoneMedia.playDtmf).not.toHaveBeenCalled();
    session.state = 'answered';
    session.emit('answered');
    await vi.waitFor(() =>
      expect(webphoneMedia.playDtmf).toHaveBeenCalledExactlyOnceWith(
        'call-1',
        '1234567890123456,,78#',
      ),
    );
    session.emit('answered');
    await flushSessionEvents();
    expect(webphoneMedia.playDtmf).toHaveBeenCalledTimes(1);
    let finish!: () => void;
    webphoneMedia.playDtmf.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    let completed = false;
    const sending = runtime.sendDTMF('9', 'call-1').then(() => {
      completed = true;
    });
    await Promise.resolve();
    expect(completed).toBe(false);
    finish();
    await sending;
    expect(completed).toBe(true);
  });

  it('updates contact, output device, DTMF, and minimized state', async () => {
    const changeOutputDevice = vi.fn().mockResolvedValue(undefined);
    const sendDtmf = vi.fn();
    const sdk = webPhone(vi.fn().mockResolvedValue(undefined)) as any;
    const session = sdkSession({
      changeOutputDevice,
      sendDtmf,
    });
    sdk.callSessions.push(session);
    const { runtime, webphoneMedia } = createRuntime(vi.fn(() => sdk));

    await runtime.connect();
    sdk.emit('inboundCall', session);
    await flushSessionEvents();

    await runtime.updateSessionMatchedContact('call-1', { id: 'contact-1' });
    await runtime.changeOutputDevice('speaker-1', ['call-1']);
    await runtime.sendDTMF('12', 'call-1');
    await runtime.toggleMinimized('call-1');

    expect(runtime.sessions[0]).toMatchObject({
      contactMatch: { id: 'contact-1' },
      minimized: true,
    });
    expect(changeOutputDevice).toHaveBeenCalledWith('speaker-1');
    expect(webphoneMedia.playDtmf).toHaveBeenCalledWith('call-1', '12');
  });

  it('answers an inbound session and releases its answer listener', async () => {
    const off = vi.fn();
    const sdk = webPhone(vi.fn().mockResolvedValue(undefined)) as any;
    const session = sdkSession({
      answer: vi.fn(async () => {
        session.state = 'answered';
        session.emit('answered');
      }),
      off,
    });
    sdk.callSessions.push(session);
    const { runtime } = createRuntime(vi.fn(() => sdk));

    await runtime.connect();
    sdk.emit('inboundCall', session);
    await flushSessionEvents();
    await runtime.answer('call-1');

    expect(session.answer).toHaveBeenCalledTimes(1);
    expect(off).toHaveBeenCalled();
  });

  it('changes input device for every live session', async () => {
    const firstChange = vi.fn().mockResolvedValue(undefined);
    const secondChange = vi.fn().mockResolvedValue(undefined);
    const sdk = webPhone(vi.fn().mockResolvedValue(undefined)) as any;
    const first = sdkSession({
      callId: 'call-1',
      sessionId: 's-1',
      changeInputDevice: firstChange,
    });
    const second = sdkSession({
      callId: 'call-2',
      sessionId: 's-2',
      changeInputDevice: secondChange,
    });
    sdk.callSessions.push(first, second);
    const { runtime } = createRuntime(vi.fn(() => sdk));

    await runtime.connect();
    sdk.emit('inboundCall', first);
    sdk.emit('inboundCall', second);
    await flushSessionEvents();

    await runtime.changeInputDevice('next-device', ['call-1']);

    expect(firstChange).toHaveBeenCalledWith('next-device');
    expect(secondChange).toHaveBeenCalledWith('next-device');
  });

  it('handles changed input preferences and preserves a call on device failure', async () => {
    const sdk = webPhone(vi.fn().mockResolvedValue(undefined));
    const changeInputDevice = vi
      .fn()
      .mockRejectedValueOnce(new Error('Device removed'))
      .mockResolvedValueOnce(undefined);
    const session = sdkSession({ changeInputDevice });
    const { runtime, audioSettings } = createRuntime(vi.fn(() => sdk));

    await runtime.connect();
    sdk.emit('inboundCall', session);

    audioSettings.setInputDeviceId('missing-device');
    expect(changeInputDevice).toHaveBeenCalledWith('missing-device');
    audioSettings.setInputDeviceId(null);
    expect(changeInputDevice).toHaveBeenCalledTimes(1);
    audioSettings.setInputDeviceId('working-device');
    await vi.waitFor(() =>
      expect(changeInputDevice).toHaveBeenLastCalledWith('working-device'),
    );
    expect(runtime.ringSessionId).toBe('call-1');
    await runtime.disconnect();
  });

  it('fails an outgoing request if the SDK completes without creating a session', async () => {
    const sdk = webPhone(vi.fn().mockResolvedValue(undefined));
    sdk.call = vi.fn().mockResolvedValue(undefined);
    const { runtime } = createRuntime(vi.fn(() => sdk));
    const initialize = vi.fn();
    const unsubscribe = runtime.onCallInit(initialize);
    try {
      await expect(
        runtime.makeCall({ toNumber: '+15550002', homeCountryId: '1' }),
      ).rejects.toThrow('SDK did not emit an outbound session');
      expect(runtime.sessions).toEqual([]);
      expect(initialize).not.toHaveBeenCalled();
    } finally {
      unsubscribe();
      await runtime.disconnect();
    }
  });

  it.each(['resolves', 'rejects'] as const)(
    'releases a timed-out init session when the pending SDK request %s',
    async (outcome) => {
      vi.useFakeTimers();
      const sdk = webPhone(vi.fn().mockResolvedValue(undefined));
      const session = sdkSession({
        direction: 'outbound',
        state: 'init',
        webPhone: sdk,
      });
      const sdkResult = Promise.withResolvers<void>();
      sdk.call = vi.fn(() => {
        sdk.callSessions.push(session);
        sdk.emit('outboundCall', session);
        return sdkResult.promise;
      }) as typeof sdk.call;
      const { runtime } = createRuntime(vi.fn(() => sdk));
      const ended = vi.fn();
      const unsubscribe = runtime.onCallEnd(ended);
      try {
        await runtime.connect();
        await runtime.makeCall({ toNumber: '+15550002', homeCountryId: '1' });
        await vi.advanceTimersByTimeAsync(60_000);
        expect(ended).toHaveBeenCalledExactlyOnceWith(
          expect.objectContaining({ errorCode: 'callSetupTimeout' }),
          null,
          null,
        );
        expect(session.dispose).not.toHaveBeenCalled();

        if (outcome === 'resolves') sdkResult.resolve();
        else sdkResult.reject(new Error('SDK setup failed'));
        await vi.advanceTimersByTimeAsync(0);
        expect(session.dispose).toHaveBeenCalledOnce();
        expect(sdk.callSessions).not.toContain(session);
        expect(runtime.hasCallSessions).toBe(false);
        expect(vi.getTimerCount()).toBe(0);
      } finally {
        unsubscribe();
        try {
          await runtime.disconnect();
        } finally {
          vi.clearAllTimers();
          vi.useRealTimers();
        }
      }
    },
  );

  it('finalizes an init session when outbound setup times out', async () => {
    vi.useFakeTimers();
    try {
      const sdk = webPhone(vi.fn().mockResolvedValue(undefined)) as any;
      const session = sdkSession({
        direction: 'outbound',
        state: 'init',
        cancel: vi.fn().mockResolvedValue(undefined),
      });
      sdk.call = vi.fn(() => {
        sdk.callSessions.push(session);
        sdk.emit('outboundCall', session);
        return new Promise(() => undefined);
      });
      const { runtime } = createRuntime(vi.fn(() => sdk));
      const ended = vi.fn();
      runtime.onCallEnd(ended);

      await runtime.connect();
      await runtime.makeCall({ toNumber: '+15550002', homeCountryId: '1' });
      vi.advanceTimersByTime(60_000);

      expect(runtime.sessions).toEqual([]);
      expect(ended.mock.calls[0][0]).toEqual(
        expect.objectContaining({
          callStatus: 'finished',
          errorCode: 'callSetupTimeout',
          removed: true,
        }),
      );

      session.state = 'ringing';
      session.emit('ringing');
      await flushSessionEvents();
      expect(session.cancel).toHaveBeenCalledTimes(1);
      expect(ended).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('hangs up a timed-out session that answers late', async () => {
    vi.useFakeTimers();
    try {
      const sdk = webPhone(vi.fn().mockResolvedValue(undefined)) as any;
      const session = sdkSession({
        direction: 'outbound',
        state: 'init',
        hangup: vi.fn().mockResolvedValue(undefined),
      });
      sdk.call = vi.fn(() => {
        sdk.callSessions.push(session);
        sdk.emit('outboundCall', session);
        return new Promise(() => undefined);
      });
      const { runtime } = createRuntime(vi.fn(() => sdk));

      await runtime.connect();
      await runtime.makeCall({ toNumber: '+15550002', homeCountryId: '1' });
      vi.advanceTimersByTime(60_000);

      session.state = 'answered';
      session.emit('answered');
      await flushSessionEvents();

      expect(session.hangup).toHaveBeenCalledTimes(1);
      expect(runtime.sessions).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('shares one cleanup command across a late answer and call resolution', async () => {
    vi.useFakeTimers();
    try {
      let resolveCall!: (value: unknown) => void;
      let resolveHangup!: () => void;
      const callPromise = new Promise((resolve) => {
        resolveCall = resolve;
      });
      const hangupPromise = new Promise<void>((resolve) => {
        resolveHangup = resolve;
      });
      const sdk = webPhone(vi.fn().mockResolvedValue(undefined)) as any;
      const session = sdkSession({
        direction: 'outbound',
        state: 'init',
        hangup: vi.fn(() => hangupPromise),
      });
      sdk.call = vi.fn(() => {
        sdk.callSessions.push(session);
        sdk.emit('outboundCall', session);
        return callPromise;
      });
      const { runtime } = createRuntime(vi.fn(() => sdk));

      await runtime.connect();
      await runtime.makeCall({ toNumber: '+15550002', homeCountryId: '1' });
      vi.advanceTimersByTime(60_000);

      session.state = 'answered';
      session.emit('answered');
      await flushSessionEvents();
      resolveCall(session);
      await flushSessionEvents();

      expect(session.hangup).toHaveBeenCalledTimes(1);

      resolveHangup();
      await flushSessionEvents();
      expect(session.dispose).toHaveBeenCalledTimes(1);
    } finally {
      vi.clearAllTimers();
      vi.useRealTimers();
    }
  });

  it('allows a later lifecycle trigger to reattempt a failed BYE', async () => {
    vi.useFakeTimers();
    try {
      let resolveCall!: (value: unknown) => void;
      const callPromise = new Promise((resolve) => {
        resolveCall = resolve;
      });
      const sdk = webPhone(vi.fn().mockResolvedValue(undefined)) as any;
      const session = sdkSession({
        direction: 'outbound',
        state: 'init',
        webPhone: sdk,
        hangup: vi
          .fn()
          .mockRejectedValueOnce(new Error('BYE transport failed'))
          .mockResolvedValueOnce(undefined),
      });
      sdk.call = vi.fn(() => {
        sdk.callSessions.push(session);
        sdk.emit('outboundCall', session);
        return callPromise;
      });
      const { runtime } = createRuntime(vi.fn(() => sdk));

      await runtime.connect();
      await runtime.makeCall({ toNumber: '+15550002', homeCountryId: '1' });
      vi.advanceTimersByTime(60_000);
      session.state = 'answered';
      session.emit('answered');
      for (let index = 0; index < 4; index += 1) {
        await flushSessionEvents();
      }

      expect(session.hangup).toHaveBeenCalledTimes(1);

      resolveCall(session);
      for (let index = 0; index < 4; index += 1) {
        await flushSessionEvents();
      }

      expect(session.hangup).toHaveBeenCalledTimes(2);
      expect(sdk.callSessions).not.toContain(session);
    } finally {
      vi.clearAllTimers();
      vi.useRealTimers();
    }
  });

  it('releases a retained call on disconnect even if its cleanup error handler throws', async () => {
    vi.useFakeTimers();
    const sdk = webPhone(vi.fn().mockResolvedValue(undefined));
    const failure = new Error('BYE transport closed');
    const session = sdkSession({
      state: 'answered',
      webPhone: sdk,
      hangup: vi.fn().mockRejectedValue(failure),
    });
    const { runtime, webphoneMedia } = createRuntime(vi.fn(() => sdk));
    const end = vi.fn();
    const unsubscribe = runtime.onCallEnd(end);
    const errorHandler = vi.fn(() => {
      throw new Error('Error handler unavailable');
    });

    try {
      await runtime.connect();
      sdk.emit('inboundCall', session);
      await runtime.hangup('call-1', errorHandler);
      await vi.advanceTimersByTimeAsync(0);
      expect(errorHandler).toHaveBeenCalledExactlyOnceWith(failure);
      expect(end).toHaveBeenCalledOnce();
      expect(vi.getTimerCount()).toBe(1);

      await runtime.disconnect();
      expect(vi.getTimerCount()).toBe(0);
      await vi.advanceTimersByTimeAsync(2_000);
      expect(webphoneMedia.disposeByCallId).toHaveBeenCalledExactlyOnceWith(
        'call-1',
      );
      expect(end).toHaveBeenCalledOnce();
      expect(runtime.sessions).toEqual([]);
    } finally {
      unsubscribe();
      try {
        await runtime.disconnect();
      } finally {
        vi.useRealTimers();
      }
    }
  });

  it('keeps local ownership through a failed late-answer hangup deadline', async () => {
    vi.useFakeTimers();
    try {
      const sdk = webPhone(vi.fn().mockResolvedValue(undefined)) as any;
      const session = sdkSession({
        direction: 'outbound',
        state: 'init',
        webPhone: sdk,
        hangup: vi.fn().mockRejectedValue(new Error('BYE rejected')),
      });
      sdk.call = vi.fn(() => {
        sdk.callSessions.push(session);
        sdk.emit('outboundCall', session);
        return new Promise(() => undefined);
      });
      const { runtime } = createRuntime(vi.fn(() => sdk));

      await runtime.connect();
      await runtime.makeCall({ toNumber: '+15550002', homeCountryId: '1' });
      vi.advanceTimersByTime(60_000);
      session.state = 'answered';
      session.emit('answered');
      await flushSessionEvents();

      expect(runtime.sessions).toEqual([]);
      expect(session.dispose).not.toHaveBeenCalled();

      vi.advanceTimersByTime(2_000);
      expect(session.dispose).toHaveBeenCalledTimes(1);
      expect(sdk.callSessions).not.toContain(session);
    } finally {
      vi.clearAllTimers();
      vi.useRealTimers();
    }
  });

  it('sends BYE when a late answer follows a failed CANCEL', async () => {
    vi.useFakeTimers();
    try {
      let rejectCancel!: (error: Error) => void;
      const sdk = webPhone(vi.fn().mockResolvedValue(undefined)) as any;
      const session = sdkSession({
        direction: 'outbound',
        state: 'init',
        cancel: vi.fn(
          () =>
            new Promise<void>((_, reject) => {
              rejectCancel = reject;
            }),
        ),
        hangup: vi.fn().mockResolvedValue(undefined),
      });
      sdk.call = vi.fn(() => {
        sdk.callSessions.push(session);
        sdk.emit('outboundCall', session);
        return new Promise(() => undefined);
      });
      const { runtime } = createRuntime(vi.fn(() => sdk));

      await runtime.connect();
      await runtime.makeCall({ toNumber: '+15550002', homeCountryId: '1' });
      vi.advanceTimersByTime(60_000);

      session.state = 'ringing';
      session.emit('ringing');
      await flushSessionEvents();
      session.state = 'answered';
      session.emit('answered');
      rejectCancel(new Error('CANCEL rejected'));
      for (let index = 0; index < 6; index += 1) {
        await flushSessionEvents();
      }

      expect(session.cancel).toHaveBeenCalledTimes(1);
      expect(session.hangup).toHaveBeenCalledTimes(1);
    } finally {
      vi.clearAllTimers();
      vi.useRealTimers();
    }
  });

  it('releases an outbound session after cleanup times out even if cleanup callbacks fail', async () => {
    vi.useFakeTimers();
    const sdk = webPhone(vi.fn().mockResolvedValue(undefined));
    const pending = Promise.withResolvers<unknown>();
    const session = sdkSession({
      direction: 'outbound',
      state: 'init',
      webPhone: sdk,
      dispose: vi.fn(() => {
        throw new Error('Native dispose failed');
      }),
    });
    sdk.call = vi.fn(() => {
      sdk.callSessions.push(session);
      sdk.emit('outboundCall', session);
      return pending.promise;
    }) as typeof sdk.call;
    const disposeByCallId = vi
      .fn()
      .mockRejectedValue(new Error('Media already removed'));
    const { runtime } = createRuntime(
      vi.fn(() => sdk),
      { disposeByCallId },
    );
    const cleanupError = vi.fn(() => {
      throw new Error('Consumer cleanup failed');
    });
    const ended = vi.fn();
    const stopWatching = runtime.onCallEnd(ended);
    try {
      await runtime.connect();
      await runtime.makeCall({ toNumber: '+15550002', homeCountryId: '1' });
      await runtime.hangup('call-1', cleanupError);
      expect(ended).toHaveBeenCalledOnce();
      expect(sdk.callSessions).toContain(session);

      await vi.advanceTimersByTimeAsync(2_000);
      expect(disposeByCallId).toHaveBeenLastCalledWith('call-1');
      expect(session.dispose).toHaveBeenCalledOnce();
      expect(sdk.callSessions).not.toContain(session);
      expect(cleanupError).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          message: 'Webphone call-1 cleanup timed out',
        }),
      );
      expect(runtime.sessions).toEqual([]);
    } finally {
      stopWatching();
      pending.resolve(session);
      try {
        await runtime.disconnect();
      } finally {
        vi.clearAllTimers();
        vi.useRealTimers();
      }
    }
  });

  it('finalizes a fulfilled init session as setup failure', async () => {
    const sdk = webPhone(vi.fn().mockResolvedValue(undefined)) as any;
    const session = sdkSession({
      direction: 'outbound',
      state: 'init',
      webPhone: sdk,
    });
    sdk.call = vi.fn(() => {
      sdk.callSessions.push(session);
      sdk.emit('outboundCall', session);
      return Promise.resolve(session);
    });
    const { runtime } = createRuntime(vi.fn(() => sdk));
    const ended = vi.fn();
    runtime.onCallEnd(ended);

    await runtime.connect();
    await runtime.makeCall({ toNumber: '+15550002', homeCountryId: '1' });
    await flushSessionEvents();

    expect(runtime.sessions).toEqual([]);
    expect(ended.mock.calls[0][0]).toMatchObject({
      callStatus: 'finished',
      errorCode: 'callSetupFailed',
      removed: true,
    });
    expect(session.dispose).toHaveBeenCalledTimes(1);
    expect(sdk.callSessions).not.toContain(session);
  });

  it('keeps ringtone configuration compatible without creating an audio element', async () => {
    const { runtime } = createRuntime(
      vi.fn(() => webPhone(vi.fn().mockResolvedValue(undefined))),
    );

    await runtime.loadClientAudio();
    await runtime.setIncomingAudioIntoStorage({
      fileName: 'custom',
      dataUrl: 'data:audio/ogg;base64,custom',
    });

    expect(runtime.incomingAudioFile).toBe('custom');
    expect(runtime.incomingAudio).toBe('data:audio/ogg;base64,custom');
  });

  it('defers init cancellation until the outbound session is ringing', async () => {
    const sdk = webPhone(vi.fn().mockResolvedValue(undefined)) as any;
    const session = sdkSession({
      direction: 'outbound',
      state: 'init',
      cancel: vi.fn().mockResolvedValue(undefined),
    });
    let resolveCall!: (value: unknown) => void;
    const callPromise = new Promise((resolve) => {
      resolveCall = resolve;
    });
    sdk.call = vi.fn(() => {
      sdk.callSessions.push(session);
      sdk.emit('outboundCall', session);
      return callPromise;
    });
    const { runtime } = createRuntime(vi.fn(() => sdk));
    const ended = new Promise((resolve) => runtime.onCallEnd(resolve));

    await runtime.connect();
    await runtime.makeCall({ toNumber: '+15550002', homeCountryId: '1' });
    await runtime.hangup('call-1');

    expect(session.cancel).not.toHaveBeenCalled();
    expect(runtime.sessions).toEqual([]);

    session.state = 'ringing';
    session.emit('ringing');
    await flushSessionEvents();
    expect(session.cancel).toHaveBeenCalledTimes(1);
    await ended;

    resolveCall(session);
    await flushSessionEvents();
  });

  it('returns outbound ID before answer and holds existing calls', async () => {
    const sdk = webPhone(vi.fn().mockResolvedValue(undefined)) as any;
    const existing = sdkSession({
      callId: 'existing-call',
      direction: 'outbound',
      state: 'answered',
      hold: vi.fn().mockResolvedValue(undefined),
    });
    const outbound = sdkSession({
      callId: 'outbound-call',
      direction: 'outbound',
      state: 'init',
    });
    let resolveCall!: (session: unknown) => void;
    const callPromise = new Promise((resolve) => {
      resolveCall = resolve;
    });
    sdk.call = vi.fn(() => {
      sdk.callSessions.push(outbound);
      sdk.emit('outboundCall', outbound);
      return callPromise;
    });
    const { runtime } = createRuntime(vi.fn(() => sdk));

    await runtime.connect();
    sdk.emit('outboundCall', existing);
    const pendingCall = runtime.makeCall({
      toNumber: '+15550002',
      homeCountryId: '1',
    });

    await expect(pendingCall).resolves.toEqual({ id: 'outbound-call' });
    expect(existing.hold).toHaveBeenCalledTimes(1);

    resolveCall(outbound);
    await flushSessionEvents();
  });

  it('binds a native SDK session before media setup completes and cleans up its failure', async () => {
    const { default: NativeWebPhone } = await vi.importActual<
      typeof import('ringcentral-web-phone-v2')
    >('ringcentral-web-phone-v2');
    const sipClient = Object.assign(new EventEmitter(), {
      start: vi.fn().mockResolvedValue(undefined),
      request: vi.fn(),
      dispose: vi.fn().mockResolvedValue(undefined),
    });
    let rejectOffer: ((error: Error) => void) | undefined;
    const media = {
      createOffer: vi.fn(
        () =>
          new Promise<string>((_resolve, reject) => {
            rejectOffer = reject;
          }),
      ),
      dispose: vi.fn(),
    };
    const sdk = new NativeWebPhone({
      sipInfo,
      sipClient: sipClient as unknown as WebPhone['sipClient'],
      webRtcSessionFactory: () => media as any,
    });
    const { runtime } = createRuntime(vi.fn(() => sdk));
    const ended = vi.fn();
    runtime.onCallEnd(ended);

    try {
      await runtime.connect();
      const { id } = await runtime.makeCall({
        toNumber: '1002',
        homeCountryId: '1',
      });
      expect(runtime.sessions).toEqual([
        expect.objectContaining({ id, direction: 'Outbound' }),
      ]);
      expect(sdk.callSessions[0].callId).toBe(id);
      await vi.waitFor(() => expect(rejectOffer).toBeDefined());

      rejectOffer!(new Error('media setup failed'));

      await vi.waitFor(() => expect(runtime.sessions).toHaveLength(0));
      expect(ended).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ id, errorCode: 'callSetupFailed' }),
        null,
        null,
      );
      expect(sdk.callSessions).toHaveLength(0);
      expect(media.dispose).toHaveBeenCalledTimes(1);
      expect(sipClient.request).not.toHaveBeenCalled();
    } finally {
      rejectOffer?.(new Error('test cleanup'));
      await flushSessionEvents();
      await runtime.disconnect();
    }
  });

  it('cancels an outbound call that is still ringing', async () => {
    const sdk = webPhone(vi.fn().mockResolvedValue(undefined)) as any;
    const session = sdkSession({
      direction: 'outbound',
      state: 'ringing',
      cancel: vi.fn().mockResolvedValue(undefined),
      hangup: vi.fn().mockResolvedValue(undefined),
    });
    sdk.call = vi.fn(() => {
      sdk.callSessions.push(session);
      sdk.emit('outboundCall', session);
      return Promise.resolve(session);
    });
    const { runtime } = createRuntime(vi.fn(() => sdk));

    await runtime.connect();
    await runtime.makeCall({ toNumber: '+15550002', homeCountryId: '1' });
    await runtime.hangup('call-1');

    expect(session.cancel).toHaveBeenCalledTimes(1);
    expect(session.hangup).not.toHaveBeenCalled();
  });

  it.each(['init', 'ringing'] as const)(
    'releases the cleanup deadline when the SDK ends a %s outbound call',
    async (initialState) => {
      vi.useFakeTimers();
      const sdk = webPhone(vi.fn().mockResolvedValue(undefined));
      const { runtime } = createRuntime(vi.fn(() => sdk));
      const outgoing = sdkSession({
        direction: 'outbound',
        state: initialState,
        cancel: vi.fn(async () => {
          outgoing.state = 'failed';
        }),
      });
      const ended = vi.fn();
      const unsubscribe = runtime.onCallEnd(ended);
      try {
        await runtime.connect();
        sdk.emit('outboundCall', outgoing);
        await runtime.hangup('call-1');

        if (initialState === 'init') {
          expect(vi.getTimerCount()).toBe(1);
          outgoing.state = 'failed';
          outgoing.emit('failed');
        }
        await vi.advanceTimersByTimeAsync(0);

        expect(runtime.sessions).toEqual([]);
        expect(ended).toHaveBeenCalledOnce();
        expect(outgoing.cancel).toHaveBeenCalledTimes(
          initialState === 'ringing' ? 1 : 0,
        );
        expect(vi.getTimerCount()).toBe(0);
      } finally {
        try {
          unsubscribe();
          await runtime.disconnect();
        } finally {
          vi.useRealTimers();
        }
      }
    },
  );

  it('forwards deferred cancellation failures to hangup error handlers', async () => {
    const cancelError = new Error('cancel failed');
    const sdk = webPhone(vi.fn().mockResolvedValue(undefined)) as any;
    const session = sdkSession({
      direction: 'outbound',
      state: 'init',
      cancel: vi.fn().mockRejectedValue(cancelError),
    });
    let resolveCall!: (value: unknown) => void;
    const callPromise = new Promise((resolve) => {
      resolveCall = resolve;
    });
    sdk.call = vi.fn(() => {
      sdk.callSessions.push(session);
      sdk.emit('outboundCall', session);
      return callPromise;
    });
    const { runtime } = createRuntime(vi.fn(() => sdk));
    const errorHandler = vi.fn();

    await runtime.connect();
    await runtime.makeCall({ toNumber: '+15550002', homeCountryId: '1' });
    await runtime.hangup('call-1', errorHandler);

    session.state = 'ringing';
    session.emit('ringing');
    await flushSessionEvents();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(errorHandler).toHaveBeenCalledWith(cancelError);
    expect(runtime.sessions).toEqual([]);

    resolveCall(session);
    await flushSessionEvents();
  });

  it('sends BYE if an outbound call answers before CANCEL completes', async () => {
    const sdk = webPhone(vi.fn().mockResolvedValue(undefined));
    const session = sdkSession({
      direction: 'outbound',
      state: 'ringing',
      webPhone: sdk,
      cancel: vi.fn(async () => {
        session.state = 'answered';
      }),
      hangup: vi.fn().mockResolvedValue(undefined),
    });
    sdk.call = vi.fn(async () => {
      sdk.callSessions.push(session);
      sdk.emit('outboundCall', session);
      return session;
    });
    const { runtime } = createRuntime(vi.fn(() => sdk));
    const beforeEnd = vi.fn();
    const ended = vi.fn();
    const unsubscribeBeforeEnd = runtime.onBeforeCallEnd(beforeEnd);
    const unsubscribeEnd = runtime.onCallEnd(ended);
    try {
      await runtime.connect();
      await runtime.makeCall({ toNumber: '+15550002', homeCountryId: '1' });
      await runtime.hangup('call-1');
      await vi.waitFor(() => expect(session.dispose).toHaveBeenCalledOnce());

      expect(beforeEnd.mock.calls[0][0]).toMatchObject({ id: 'call-1' });
      expect(ended.mock.calls[0][0]).toMatchObject({
        id: 'call-1',
        removed: true,
      });
      expect(ended).toHaveBeenCalledOnce();
      expect(session.cancel).toHaveBeenCalledOnce();
      expect(session.hangup).toHaveBeenCalledOnce();
      expect(sdk.callSessions).not.toContain(session);
    } finally {
      unsubscribeEnd();
      unsubscribeBeforeEnd();
      await runtime.disconnect();
    }
  });

  it('preserves a live call when park returns a failure code', async () => {
    const sdk = webPhone(vi.fn().mockResolvedValue(undefined)) as any;
    const session = sdkSession({
      direction: 'outbound',
      state: 'answered',
      park: vi.fn().mockResolvedValue({
        code: 403,
        description: 'Park not allowed',
      }),
    });
    sdk.call = vi.fn(() => {
      sdk.callSessions.push(session);
      sdk.emit('outboundCall', session);
      return Promise.resolve(session);
    });
    const { runtime } = createRuntime(vi.fn(() => sdk));

    await runtime.connect();
    await runtime.makeCall({ toNumber: '+15550002', homeCountryId: '1' });
    await expect(runtime.park('call-1')).rejects.toThrow('Park not allowed');

    expect(runtime.sessions).toHaveLength(1);
  });

  it('keeps recording state aligned with nonzero recording results', async () => {
    const sdk = webPhone(vi.fn().mockResolvedValue(undefined)) as any;
    const session = sdkSession({
      direction: 'outbound',
      state: 'answered',
      startRecording: vi.fn().mockResolvedValue({
        code: -5,
        description: 'Recording disabled',
      }),
      stopRecording: vi.fn().mockResolvedValue({
        code: 403,
        description: 'Recording stop failed',
      }),
    });
    sdk.call = vi.fn(() => {
      sdk.callSessions.push(session);
      sdk.emit('outboundCall', session);
      return Promise.resolve(session);
    });
    const { runtime } = createRuntime(vi.fn(() => sdk));

    await runtime.connect();
    await runtime.makeCall({ toNumber: '+15550002', homeCountryId: '1' });
    await expect(runtime.startRecord('call-1')).rejects.toThrow(
      'Recording disabled',
    );
    expect(runtime.sessions[0].recordStatus).toBe('noAccess');

    session.startRecording.mockResolvedValue({ code: 0 });
    await runtime.startRecord('call-1');
    await expect(runtime.stopRecord('call-1')).rejects.toThrow(
      'Recording stop failed',
    );
    expect(runtime.sessions[0].recordStatus).toBe('recording');
  });

  it('limits monitored pickup Replaces to early dialogs', async () => {
    const sdk = webPhone(vi.fn().mockResolvedValue(undefined)) as any;
    const session = sdkSession({ direction: 'outbound', state: 'ringing' });
    sdk.call = vi.fn(() => {
      sdk.callSessions.push(session);
      sdk.emit('outboundCall', session);
      return Promise.resolve(session);
    });
    const { runtime } = createRuntime(vi.fn(() => sdk));
    const callInit = vi.fn();
    runtime.onCallInit(callInit);

    await runtime.connect();
    await runtime.pickParkLocation({
      extensionId: '101',
      fromNumber: '+15550002',
      activeCall: {
        telephonySessionId: 'monitored-call',
        direction: 'Inbound',
        from: { phoneNumber: '+15550001' },
        to: { phoneNumber: '1001' },
        sipData: { fromTag: 'from-tag', toTag: 'to-tag' },
      },
    });

    expect(sdk.call.mock.calls[0][2].headers.Replaces).toContain(';early-only');
    expect(runtime.sessions[0]).toMatchObject({
      from: '1001',
      to: '+15550001',
    });
    expect(callInit.mock.calls[0][0]).toMatchObject({
      from: '1001',
      to: '+15550001',
    });
  });

  it('returns no call when the SDK cannot pick up a queued call', async () => {
    const sdk = webPhone(vi.fn().mockResolvedValue(undefined));
    const call = vi.fn().mockRejectedValue(new Error('Queue call ended'));
    Object.assign(sdk, { call });
    const { runtime } = createRuntime(vi.fn(() => sdk));

    await runtime.connect();
    await expect(
      runtime.pickCallQueueCall({
        extensionId: '101',
        fromNumber: '+15550002',
        activeCall: {
          telephonySessionId: 'queued-call',
          direction: 'Outbound',
          from: { phoneNumber: '1001' },
          to: { phoneNumber: '+15550001' },
          sipData: { fromTag: 'from-tag', toTag: 'to-tag' },
        },
      }),
    ).resolves.toBeNull();
    expect(call).toHaveBeenCalledWith(
      'qpk101',
      '+15550002',
      expect.objectContaining({
        headers: expect.objectContaining({
          Replaces: 'queued-call;to-tag=from-tag;from-tag=to-tag;early-only',
        }),
      }),
    );
    expect(runtime.sessions).toEqual([]);
    await runtime.disconnect();
  });

  it('rejects invalid monitored pickup input before media or SDK work', async () => {
    const sdk = webPhone(vi.fn().mockResolvedValue(undefined)) as any;
    sdk.call = vi.fn();
    const { runtime, webphoneMedia } = createRuntime(vi.fn(() => sdk));

    await runtime.connect();
    await expect(
      runtime.pickGroupCall({
        extensionId: '',
        fromNumber: '+15550002',
        activeCall: {
          telephonySessionId: '',
          direction: 'Inbound',
          from: { phoneNumber: '+15550001' },
          to: { phoneNumber: '1001' },
          sipData: { fromTag: '', toTag: 'to-tag' },
        },
      }),
    ).rejects.toThrow('Invalid extensionId');

    expect(sdk.call).not.toHaveBeenCalled();
    expect(webphoneMedia.ensureMediaOwner).not.toHaveBeenCalled();
  });

  it('rejects park-to-location before SDK work when call is not connected', async () => {
    const sdk = webPhone(vi.fn().mockResolvedValue(undefined)) as any;
    const session = sdkSession({
      direction: 'outbound',
      state: 'ringing',
      transfer: vi.fn().mockResolvedValue(undefined),
    });
    sdk.call = vi.fn(() => {
      sdk.callSessions.push(session);
      sdk.emit('outboundCall', session);
      return Promise.resolve(session);
    });
    const { runtime } = createRuntime(vi.fn(() => sdk));

    await runtime.connect();
    await runtime.makeCall({ toNumber: '+15550002', homeCountryId: '1' });
    await expect(
      runtime.parkToLocation({
        sessionId: 'call-1',
        location: { id: '101' },
      }),
    ).rejects.toMatchObject({
      code: 'terminalSession',
      operation: 'parkToLocation',
    });

    expect(session.transfer).not.toHaveBeenCalled();
  });

  it('reports that a call has already ended when parking to a location', async () => {
    const sdk = webPhone(vi.fn().mockResolvedValue(undefined));
    const session = sdkSession({
      webPhone: sdk,
      state: 'answered',
      transfer: vi.fn(),
    });
    const { runtime } = createRuntime(vi.fn(() => sdk));

    try {
      await runtime.connect();
      sdk.emit('inboundCall', session);
      session.state = 'disposed';
      session.emit('disposed');
      await flushSessionEvents();
      await expect(
        runtime.parkToLocation({
          sessionId: 'call-1',
          location: { id: '101' },
        }),
      ).rejects.toMatchObject({
        code: 'missingSession',
        operation: 'parkToLocation',
        message: expect.stringContaining('call-1'),
      });
      expect(session.transfer).not.toHaveBeenCalled();
    } finally {
      await runtime.disconnect();
    }
  });

  it('falls back to location extension when park name is empty', async () => {
    const sdk = webPhone(vi.fn().mockResolvedValue(undefined)) as any;
    const session = sdkSession({
      direction: 'outbound',
      state: 'answered',
      transfer: vi.fn().mockResolvedValue(undefined),
    });
    sdk.call = vi.fn(() => {
      sdk.callSessions.push(session);
      sdk.emit('outboundCall', session);
      return Promise.resolve(session);
    });
    const { runtime } = createRuntime(vi.fn(() => sdk));

    await runtime.connect();
    await runtime.makeCall({ toNumber: '+15550002', homeCountryId: '1' });

    await expect(
      runtime.parkToLocation({
        sessionId: 'call-1',
        location: { id: '101', name: '  ', extensionNumber: '102' },
      }),
    ).resolves.toBe('102');
  });

  it('classifies park timeout as a typed command error', async () => {
    vi.useFakeTimers();
    try {
      const sdk = webPhone(vi.fn().mockResolvedValue(undefined)) as any;
      const session = sdkSession({
        direction: 'outbound',
        state: 'answered',
        transfer: vi.fn(() => new Promise(() => undefined)),
      });
      sdk.call = vi.fn(() => {
        sdk.callSessions.push(session);
        sdk.emit('outboundCall', session);
        return Promise.resolve(session);
      });
      const { runtime } = createRuntime(vi.fn(() => sdk));

      await runtime.connect();
      await runtime.makeCall({ toNumber: '+15550002', homeCountryId: '1' });
      const parkPromise = runtime.parkToLocation({
        sessionId: 'call-1',
        location: { id: '101' },
      });
      await flushSessionEvents();
      vi.advanceTimersByTime(60_000);

      await expect(parkPromise).rejects.toMatchObject({
        code: 'deadlineExceeded',
        operation: 'parkToLocation',
        callId: 'call-1',
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not overlap destructive commands for one session', async () => {
    let resolveTransfer!: () => void;
    const transfer = new Promise<void>((resolve) => {
      resolveTransfer = resolve;
    });
    const sdk = webPhone(vi.fn().mockResolvedValue(undefined)) as any;
    const session = sdkSession({
      direction: 'outbound',
      state: 'answered',
      transfer: vi.fn(() => transfer),
      park: vi.fn().mockResolvedValue({ code: 0 }),
    });
    sdk.call = vi.fn(() => {
      sdk.callSessions.push(session);
      sdk.emit('outboundCall', session);
      return Promise.resolve(session);
    });
    const { runtime } = createRuntime(vi.fn(() => sdk));

    await runtime.connect();
    await runtime.makeCall({ toNumber: '+15550002', homeCountryId: '1' });
    const transferPromise = runtime.transfer('+15550003', 'call-1');

    await expect(runtime.park('call-1')).rejects.toThrow('is busy');
    expect(session.park).not.toHaveBeenCalled();

    resolveTransfer();
    await transferPromise;
    expect(session.transfer).toHaveBeenCalledTimes(1);
  });

  it('restores source hold after warm-transfer setup fails', async () => {
    const sdk = webPhone(vi.fn().mockResolvedValue(undefined)) as any;
    const session = sdkSession({
      direction: 'outbound',
      state: 'answered',
      hold: vi.fn().mockResolvedValue(undefined),
      unhold: vi.fn().mockResolvedValue(undefined),
      warmTransfer: vi.fn().mockRejectedValue(new Error('consult failed')),
    });
    sdk.call = vi.fn(() => {
      sdk.callSessions.push(session);
      sdk.emit('outboundCall', session);
      return Promise.resolve(session);
    });
    const { runtime } = createRuntime(vi.fn(() => sdk));

    await runtime.connect();
    await runtime.makeCall({ toNumber: '+15550002', homeCountryId: '1' });
    await expect(
      runtime.startWarmTransfer('+15550003', 'call-1'),
    ).rejects.toThrow('consult failed');

    expect(session.unhold).toHaveBeenCalledTimes(1);
    expect(runtime.sessions[0]).toMatchObject({
      isOnHold: false,
      isOnTransfer: false,
    });
  });

  it('clears transfer status and preserves the original error when recovery fails', async () => {
    const sdk = webPhone(vi.fn().mockResolvedValue(undefined));
    const { runtime } = createRuntime(vi.fn(() => sdk));
    const consultError = new Error('Consultation failed');
    const source = sdkSession({
      direction: 'outbound',
      state: 'answered',
      warmTransfer: vi.fn().mockRejectedValue(consultError),
      unhold: vi
        .fn()
        .mockRejectedValue(new Error('Unable to resume the source')),
    });
    try {
      await runtime.connect();
      sdk.emit('outboundCall', source);

      await expect(runtime.startWarmTransfer('1003', 'call-1')).rejects.toBe(
        consultError,
      );
      expect(source.unhold).toHaveBeenCalledOnce();
      expect(runtime.sessions[0]).toMatchObject({
        id: 'call-1',
        callStatus: 'connected',
        isOnTransfer: false,
      });
    } finally {
      await runtime.disconnect();
    }
  });

  it('starts recording only after the call is connected', async () => {
    const sdk = webPhone(vi.fn().mockResolvedValue(undefined));
    const { runtime } = createRuntime(vi.fn(() => sdk));
    const incoming = sdkSession({
      startRecording: vi.fn().mockResolvedValue({ code: 0 }),
    });
    try {
      await runtime.connect();
      sdk.emit('inboundCall', incoming);
      await runtime.startRecord('call-1');
      expect(incoming.startRecording).not.toHaveBeenCalled();
      expect(runtime.sessions[0].recordStatus).toBe('idle');

      incoming.state = 'answered';
      incoming.emit('answered');
      await flushSessionEvents();
      await runtime.startRecord('call-1');
      expect(incoming.startRecording).toHaveBeenCalledOnce();
      expect(runtime.sessions[0].recordStatus).toBe('recording');
    } finally {
      await runtime.disconnect();
    }
  });

  it('uses SDK decline for normal inbound rejection', async () => {
    const sdk = webPhone(vi.fn().mockResolvedValue(undefined)) as any;
    const session = sdkSession({
      direction: 'inbound',
      state: 'ringing',
      decline: vi.fn().mockResolvedValue(undefined),
    });
    const { runtime } = createRuntime(vi.fn(() => sdk));
    const ignored: string[] = [];
    runtime.ignore$.subscribe((sessionId) => ignored.push(sessionId));

    await runtime.connect();
    sdk.emit('inboundCall', session);
    await runtime.reject('call-1');

    expect(session.decline).toHaveBeenCalledTimes(1);
    expect(ignored).toEqual(['call-1']);
  });

  it('supports inbound voicemail, resume, flip, and forward controls', async () => {
    const sdk = webPhone(vi.fn().mockResolvedValue(undefined)) as any;
    const session = sdkSession({
      direction: 'inbound',
      state: 'ringing',
      hold: vi.fn().mockResolvedValue(undefined),
      unhold: vi.fn().mockResolvedValue(undefined),
      mute: vi.fn(),
      unmute: vi.fn(),
      flip: vi.fn().mockResolvedValue(undefined),
      toVoicemail: vi.fn().mockResolvedValue(undefined),
      forward: vi.fn(async () => {
        sdk.sipClient.emit('inboundMessage', {
          subject: 'CANCEL sip:1001@sip.example.com SIP/2.0',
          headers: { 'Call-ID': 'call-1' },
        });
      }),
    });
    const { runtime } = createRuntime(vi.fn(() => sdk));
    const ring = vi.fn();
    const hold = vi.fn();
    const beforeResume = vi.fn();
    const resume = vi.fn();
    const unsubscribeRing = runtime.onCallRing(ring);
    const unsubscribeHold = runtime.onCallHold(hold);
    const unsubscribeBeforeResume = runtime.onBeforeCallResume(beforeResume);
    const unsubscribeResume = runtime.onCallResume(resume);

    await runtime.connect();
    sdk.emit('inboundCall', session);
    expect(runtime.ringSessions.map(({ id }) => id)).toEqual(['call-1']);
    expect(runtime.sessionPhoneNumbers).toEqual(['+15550001', '1001']);
    await runtime.mute('call-1');
    await runtime.unmute('call-1');
    await runtime.hold('call-1');
    await runtime.resume('call-1');
    await runtime.flip('mobile', 'call-1');
    await runtime.toVoiceMail('call-1');
    await runtime.forward('call-1', '+15550002');

    expect(session.unmute).toHaveBeenCalledTimes(1);
    expect(session.hold).toHaveBeenCalledTimes(1);
    expect(session.unhold).toHaveBeenCalledTimes(1);
    expect(session.flip).toHaveBeenCalledWith('mobile');
    expect(session.toVoicemail).toHaveBeenCalledTimes(1);
    expect(session.forward).toHaveBeenCalledWith('+15550002');
    expect(runtime.sessions).toEqual([]);
    expect(ring).toHaveBeenCalledTimes(1);
    expect(hold).toHaveBeenCalledTimes(1);
    expect(beforeResume).toHaveBeenCalledTimes(1);
    expect(resume).toHaveBeenCalledTimes(1);
    unsubscribeRing();
    unsubscribeHold();
    unsubscribeBeforeResume();
    unsubscribeResume();
  });

  it('leaves a call available for retry if the SDK cannot read the forwarding response', async () => {
    const sdk = webPhone(vi.fn().mockResolvedValue(undefined));
    const { runtime } = createRuntime(vi.fn(() => sdk));
    const failure = new Error('SDK response is no longer available');
    const sent = Promise.withResolvers<void>();
    const cancelMessage = {
      headers: { 'Call-ID': 'call-1' },
      subject: 'CANCEL sip:1001@sip.example.com SIP/2.0',
    };
    const forward = vi
      .fn(async () => {
        sdk.sipClient.emit('inboundMessage', cancelMessage);
      })
      .mockImplementationOnce(async () => sent.resolve());
    const ended = vi.fn();
    const unsubscribe = runtime.onCallEnd(ended);

    try {
      await runtime.connect();
      sdk.emit('inboundCall', sdkSession({ forward }));
      const on = vi.spyOn(sdk.sipClient, 'on');
      const off = vi.spyOn(sdk.sipClient, 'off');

      const attempt = runtime.forward('call-1', '1002');
      const result = attempt.catch((error: unknown) => error);
      await sent.promise;
      const [, transactionListener] = on.mock.calls[0];
      try {
        // The native accessor can throw when the transaction reads the response.
        expect(() =>
          transactionListener({
            headers: cancelMessage.headers,
            get subject() {
              throw failure;
            },
          }),
        ).not.toThrow();
      } finally {
        sdk.sipClient.emit('inboundMessage', cancelMessage);
      }
      expect(await result).toBe(failure);
      expect(off).toHaveBeenCalledExactlyOnceWith(
        'inboundMessage',
        transactionListener,
      );
      expect(runtime.ringSession?.id).toBe('call-1');
      expect(ended).not.toHaveBeenCalled();

      await runtime.forward('call-1', '1002');
      expect(forward).toHaveBeenCalledTimes(2);
      expect(ended.mock.calls[0][0]).toMatchObject({
        id: 'call-1',
        isForwarded: true,
      });
      expect(ended).toHaveBeenCalledOnce();
      expect(runtime.sessions).toEqual([]);
    } finally {
      unsubscribe();
      await runtime.disconnect();
    }
  });

  it('creates switch and inbound-pickup calls with the expected headers', async () => {
    const sdk = webPhone(vi.fn().mockResolvedValue(undefined)) as any;
    let callNumber = 0;
    sdk.call = vi.fn(() => {
      callNumber += 1;
      const session = sdkSession({
        callId: `call-${callNumber}`,
        sessionId: `s-${callNumber}`,
        direction: 'outbound',
        state: 'answered',
        hold: vi.fn().mockResolvedValue(undefined),
      });
      sdk.callSessions.push(session);
      sdk.emit('outboundCall', session);
      return Promise.resolve(session);
    });
    const { runtime } = createRuntime(vi.fn(() => sdk));

    await runtime.connect();
    await expect(
      runtime.switchCall(
        {
          id: 'source-call',
          direction: 'Outbound',
          from: { phoneNumber: '+15550001' },
          to: { phoneNumber: '+15550002' },
          sipData: { fromTag: 'from-tag', toTag: 'to-tag' },
        } as any,
        '1',
      ),
    ).resolves.toBe('s-1');
    await expect(
      runtime.pickupInboundCall({
        sessionId: 'monitored-call',
        toNumber: '+15550003',
        fromNumber: '+15550004',
        serverId: 'server-1',
      }),
    ).resolves.toMatchObject({
      id: 'call-2',
      sessionId: 's-2',
      partyId: 'p-1',
    });

    expect(sdk.call).toHaveBeenNthCalledWith(
      1,
      '+15550002',
      '+15550001',
      expect.objectContaining({
        headers: expect.objectContaining({
          Replaces: 'source-call;to-tag=from-tag;from-tag=to-tag',
        }),
      }),
    );
    expect(sdk.call).toHaveBeenNthCalledWith(
      2,
      '+15550003',
      '+15550004',
      expect.objectContaining({
        headers: {
          'RC-call-type':
            'inbound-pickup; session-id: monitored-call; server-id: server-1',
        },
      }),
    );
  });

  it('ends calls when the media owner is lost under the default policy', async () => {
    const ownerLoss$ = new Subject<WebphoneMediaOwnerLoss>();
    const sdk = webPhone(vi.fn().mockResolvedValue(undefined)) as any;
    const session = sdkSession({
      direction: 'inbound',
      hangup: vi.fn().mockResolvedValue(undefined),
    });
    sdk.callSessions.push(session);
    const { runtime } = createRuntime(
      vi.fn(() => sdk),
      { ownerLoss$ },
    );

    await runtime.onInit();
    await runtime.connect();
    sdk.emit('inboundCall', session);
    ownerLoss$.next({ ownerRevision: 2, callIds: ['call-1'] });
    await flushSessionEvents();

    expect(session.hangup).toHaveBeenCalledTimes(1);
    expect(runtime.sessions).toEqual([]);
  });

  it('completes a successful warm transfer', async () => {
    const sdk = webPhone(vi.fn().mockResolvedValue(undefined)) as any;
    const source = sdkSession({
      direction: 'outbound',
      state: 'answered',
      hold: vi.fn().mockResolvedValue(undefined),
      unhold: vi.fn().mockResolvedValue(undefined),
      completeWarmTransfer: vi.fn().mockResolvedValue(undefined),
    });
    const target = sdkSession({
      callId: 'call-2',
      sessionId: 's-2',
      direction: 'outbound',
      state: 'ringing',
    });
    source.warmTransfer = vi.fn().mockResolvedValue({ newSession: target });
    sdk.call = vi.fn(() => {
      sdk.callSessions.push(source);
      sdk.emit('outboundCall', source);
      return Promise.resolve(source);
    });
    const { runtime } = createRuntime(vi.fn(() => sdk));

    await runtime.connect();
    await runtime.makeCall({ toNumber: '+15550002', homeCountryId: '1' });
    await expect(
      runtime.startWarmTransfer('+15550003', 'call-1'),
    ).resolves.toEqual({ id: 'call-2' });
    await runtime.completeWarmTransfer('call-2');

    expect(source.completeWarmTransfer).toHaveBeenCalledWith(target);
    expect(runtime.sessions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'call-1', isOnTransfer: false }),
        expect.objectContaining({ id: 'call-2', isOnTransfer: false }),
      ]),
    );
  });

  it('skips warm transfer rollback when its source call ends before the SDK responds', async () => {
    const sdk = webPhone(vi.fn().mockResolvedValue(undefined));
    const pending = Promise.withResolvers<never>();
    const failure = new Error('Consultation could not be established');
    const session = sdkSession({
      webPhone: sdk,
      state: 'answered',
      warmTransfer: vi.fn().mockReturnValue(pending.promise),
      unhold: vi.fn(),
    });
    const { runtime } = createRuntime(vi.fn(() => sdk));
    const onResume = vi.fn();
    const unsubscribe = runtime.onCallResume(onResume);

    try {
      await runtime.connect();
      sdk.emit('inboundCall', session);
      const result = runtime
        .startWarmTransfer('1003', 'call-1')
        .catch((error: unknown) => error);
      await vi.waitFor(() =>
        expect(session.warmTransfer).toHaveBeenCalledExactlyOnceWith('1003'),
      );
      session.state = 'disposed';
      session.emit('disposed');
      await flushSessionEvents();
      expect(runtime.sessions).toEqual([]);
      pending.reject(failure);

      expect(await result).toBe(failure);
      expect(session.unhold).not.toHaveBeenCalled();
      expect(onResume).not.toHaveBeenCalled();
      expect(runtime.sessions).toEqual([]);
    } finally {
      if (session.warmTransfer.mock.calls.length) pending.reject(failure);
      unsubscribe();
      await runtime.disconnect();
    }
  });

  it('finishes answering before the SDK command tail resolves', async () => {
    const sdk = webPhone(vi.fn().mockResolvedValue(undefined)) as any;
    const session = sdkSession();
    session.answer = vi.fn(() => {
      session.state = 'answered';
      session.emit('answered');
      return new Promise(() => undefined);
    });
    const { runtime } = createRuntime(vi.fn(() => sdk));

    await runtime.connect();
    sdk.emit('inboundCall', session);
    await runtime.answer('call-1');
    await flushSessionEvents();

    expect(runtime.sessions[0].callStatus).toBe('connected');
  });

  it('does not emit ignore for queue inbound rejection', async () => {
    const sdk = webPhone(vi.fn().mockResolvedValue(undefined)) as any;
    const session = sdkSession({
      direction: 'inbound',
      state: 'ringing',
      rcApiCallInfo: { queueName: 'Support' },
      decline: vi.fn().mockResolvedValue(undefined),
    });
    const { runtime } = createRuntime(vi.fn(() => sdk));
    const ignored: string[] = [];
    runtime.ignore$.subscribe((sessionId) => ignored.push(sessionId));

    await runtime.connect();
    sdk.emit('inboundCall', session);
    await runtime.reject('call-1');

    expect(session.decline).toHaveBeenCalledTimes(1);
    expect(ignored).toEqual([]);
  });

  it.each([
    [
      0,
      { replyType: 0, replyText: 'Please call <again>' },
      'Please call <again>',
    ],
    [
      1,
      { replyType: 1, timeValue: 10, timeUnits: '0', callbackDirection: '1' },
      {
        type: 'callYouBack',
        direction: 'fromCaller',
        delay: 10,
        unit: 'minutes',
      },
    ],
    [2, { replyType: 2 }, { type: 'onMyWay' }],
    [
      4,
      { replyType: 4, timeValue: '30', timeUnits: '1', callbackDirection: '0' },
      { type: 'callYouBackLater', direction: 'toCaller' },
    ],
    [5, { replyType: 5 }, { type: 'inAMeeting' }],
  ])(
    'sends reply type %s through the public SDK reply API',
    async (_replyType, replyOptions, expectedBody) => {
      const sdk = webPhone(vi.fn().mockResolvedValue(undefined)) as any;
      const reply = vi.fn().mockImplementation(async () => {
        sdk.sipClient.emit(
          'inboundMessage',
          sessionControlMessage('call-1', '9'),
        );
      });
      const session = sdkSession({
        direction: 'inbound',
        reply,
      });
      const { runtime } = createRuntime(vi.fn(() => sdk));

      await runtime.connect();
      sdk.emit('inboundCall', session);
      await expect(
        runtime.replyWithMessage('call-1', replyOptions as any),
      ).resolves.toBe(true);

      expect(reply).toHaveBeenCalledWith(expectedBody);
      expect(runtime.sessions[0]).toMatchObject({ isReplied: true });
    },
  );

  it('rejects unsupported reply types before sending', async () => {
    const sdk = webPhone(vi.fn().mockResolvedValue(undefined)) as any;
    const reply = vi.fn().mockResolvedValue(undefined);
    const session = sdkSession({ direction: 'inbound', reply });
    const { runtime } = createRuntime(vi.fn(() => sdk));

    await runtime.connect();
    sdk.emit('inboundCall', session);
    await expect(
      runtime.replyWithMessage('call-1', {
        replyType: 3,
        replyText: '',
      } as any),
    ).rejects.toThrow('Unsupported reply type: 3');

    expect(reply).not.toHaveBeenCalled();
    expect(runtime.sessions[0]).toMatchObject({ isReplied: false });
  });

  it('rejects malformed callback reply fields before sending', async () => {
    const sdk = webPhone(vi.fn().mockResolvedValue(undefined)) as any;
    const reply = vi.fn().mockResolvedValue(undefined);
    const session = sdkSession({ direction: 'inbound', reply });
    const { runtime } = createRuntime(vi.fn(() => sdk));

    await runtime.connect();
    sdk.emit('inboundCall', session);
    await expect(
      runtime.replyWithMessage('call-1', {
        replyType: 1,
        timeUnits: 0,
        callbackDirection: 0,
      } as any),
    ).rejects.toThrow('Missing reply field: timeValue');
    await expect(
      runtime.replyWithMessage('call-1', {
        replyType: 1,
        timeValue: 10,
        timeUnits: 0,
        callbackDirection: 2,
      } as any),
    ).rejects.toThrow('Invalid reply field: callbackDirection');
    await expect(
      runtime.replyWithMessage('call-1', {
        replyType: 1,
        timeValue: 10,
        timeUnits: 3,
        callbackDirection: 0,
      } as any),
    ).rejects.toThrow('Invalid reply field: timeUnits');
    await expect(
      runtime.replyWithMessage('call-1', {
        replyType: 1,
        timeValue: 'invalid',
        timeUnits: 0,
        callbackDirection: 0,
      } as any),
    ).rejects.toThrow('Invalid reply field: timeValue');
    expect(reply).not.toHaveBeenCalled();
  });

  it('does not complete a concurrent reply from another session close', async () => {
    const sdk = webPhone(vi.fn().mockResolvedValue(undefined)) as any;
    const replyResolvers: Array<() => void> = [];
    const reply = vi.fn(
      () => new Promise<void>((resolve) => replyResolvers.push(resolve)),
    );
    const firstSession = sdkSession({ callId: 'call-1', reply });
    const secondSession = sdkSession({ callId: 'call-2', reply });
    const { runtime } = createRuntime(vi.fn(() => sdk));

    await runtime.connect();
    sdk.emit('inboundCall', firstSession);
    sdk.emit('inboundCall', secondSession);

    let firstSettled = false;
    const firstReply = runtime
      .replyWithMessage('call-1', { replyType: 2 } as any)
      .then(() => {
        firstSettled = true;
      });
    const secondReply = runtime.replyWithMessage('call-2', {
      replyType: 2,
    } as any);
    await flushSessionEvents();
    await new Promise((resolve) => setTimeout(resolve, 0));

    sdk.sipClient.emit('inboundMessage', sessionControlMessage('call-2', '9'));
    replyResolvers.forEach((resolve) => resolve());
    await expect(secondReply).resolves.toBe(true);

    expect(firstSettled).toBe(false);
    expect(runtime.sessions.find(({ id }) => id === 'call-2')).toMatchObject({
      isReplied: true,
    });

    sdk.sipClient.emit('inboundMessage', sessionControlMessage('call-1', '9'));
    await Promise.all([firstReply, secondReply]);
    expect(runtime.sessions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'call-1', isReplied: true }),
        expect.objectContaining({ id: 'call-2', isReplied: true }),
      ]),
    );
  });

  it('creates outbound calls through the SDK and updates normalized control state', async () => {
    const sdk = webPhone(vi.fn().mockResolvedValue(undefined)) as any;
    const session = sdkSession({
      direction: 'outbound',
      state: 'answered',
      hold: vi.fn().mockResolvedValue(undefined),
      unhold: vi.fn().mockResolvedValue(undefined),
      mute: vi.fn(),
      unmute: vi.fn(),
      sendDtmf: vi.fn(),
      startRecording: vi.fn().mockResolvedValue({ code: 0 }),
      stopRecording: vi.fn().mockResolvedValue({ code: 0 }),
      hangup: vi.fn().mockResolvedValue(undefined),
    });
    sdk.call = vi.fn(() => {
      sdk.callSessions.push(session);
      sdk.emit('outboundCall', session);
      return Promise.resolve(session);
    });
    const { runtime, webphoneMedia } = createRuntime(vi.fn(() => sdk));

    await runtime.connect();
    await expect(
      runtime.makeCall({
        toNumber: '+15550002',
        homeCountryId: '1',
        extendedControls: ['1', ',', '2'],
      }),
    ).resolves.toEqual({ id: 'call-1' });

    await runtime.mute('call-1');
    expect(runtime.sessions[0].isOnMute).toBe(true);
    await runtime.hold('call-1');
    expect(runtime.sessions[0].isOnHold).toBe(true);
    await runtime.unhold('call-1');
    expect(runtime.sessions[0].isOnHold).toBe(false);
    await runtime.startRecord('call-1');
    expect(runtime.sessions[0].recordStatus).toBe('recording');
    await runtime.stopRecord('call-1');
    expect(runtime.sessions[0].recordStatus).toBe('idle');
    await runtime.sendDTMF('5', 'call-1');

    expect(session.mute).toHaveBeenCalledTimes(1);
    expect(session.hold).toHaveBeenCalledTimes(1);
    expect(session.unhold).toHaveBeenCalledTimes(1);
    expect(session.startRecording).toHaveBeenCalledTimes(1);
    expect(session.stopRecording).toHaveBeenCalledTimes(1);
    expect(webphoneMedia.playDtmf).toHaveBeenCalledWith('call-1', '5');
  });

  it('finalizes a transferred or locally hung-up call exactly once', async () => {
    const sdk = webPhone(vi.fn().mockResolvedValue(undefined)) as any;
    const transferSession = sdkSession({
      direction: 'outbound',
      state: 'answered',
      transfer: vi.fn().mockResolvedValue(undefined),
      hangup: vi.fn().mockResolvedValue(undefined),
    });
    sdk.call = vi.fn(() => {
      sdk.callSessions.push(transferSession);
      sdk.emit('outboundCall', transferSession);
      return Promise.resolve(transferSession);
    });
    const { runtime } = createRuntime(vi.fn(() => sdk));
    const ended = vi.fn();
    runtime.onCallEnd(ended);

    await runtime.connect();
    await runtime.makeCall({ toNumber: '+15550002', homeCountryId: '1' });
    await runtime.transfer('+15550003', 'call-1');

    expect(transferSession.transfer).toHaveBeenCalledWith('+15550003');
    expect(runtime.sessions).toEqual([]);
    expect(ended).toHaveBeenCalledTimes(1);

    const hangupSession = sdkSession({
      callId: 'call-2',
      direction: 'outbound',
      state: 'answered',
      hangup: vi.fn().mockResolvedValue(undefined),
    });
    sdk.call.mockImplementationOnce(() => {
      sdk.callSessions.push(hangupSession);
      sdk.emit('outboundCall', hangupSession);
      return Promise.resolve(hangupSession);
    });
    await runtime.makeCall({ toNumber: '+15550004', homeCountryId: '1' });
    await runtime.hangup('call-2');

    expect(hangupSession.hangup).toHaveBeenCalledTimes(1);
    expect(runtime.sessions).toEqual([]);
    expect(ended).toHaveBeenCalledTimes(2);
  });

  it('recovers active calls before held calls after media-owner loss', async () => {
    const sdk = webPhone(vi.fn().mockResolvedValue(undefined)) as any;
    const activeSession = sdkSession({
      callId: 'call-1',
      direction: 'outbound',
      state: 'answered',
      reInvite: vi.fn().mockResolvedValue(undefined),
      hold: vi.fn().mockResolvedValue(undefined),
      unhold: vi.fn().mockResolvedValue(undefined),
    });
    const heldSession = sdkSession({
      callId: 'call-2',
      direction: 'outbound',
      state: 'answered',
      reInvite: vi.fn().mockResolvedValue(undefined),
      hold: vi.fn().mockResolvedValue(undefined),
      unhold: vi.fn().mockResolvedValue(undefined),
    });
    const sessions = [activeSession, heldSession];
    sdk.call = vi.fn(() => {
      const session = sessions.shift();
      sdk.callSessions.push(session);
      sdk.emit('outboundCall', session);
      return Promise.resolve(session);
    });
    const rebindMediaOwner = vi.fn().mockResolvedValue(undefined);
    const recoveryEvents: unknown[] = [];
    const { runtime } = createRuntime(
      vi.fn(() => sdk),
      { rebindMediaOwner },
      { mediaOwnerLossPolicy: 'recover' },
    );
    runtime.recoveryEvents$!.subscribe((event) => recoveryEvents.push(event));

    await runtime.connect();
    await runtime.makeCall({ toNumber: '+15550002', homeCountryId: '1' });
    await runtime.makeCall({ toNumber: '+15550003', homeCountryId: '1' });
    await runtime.unhold('call-1');

    await (runtime as any)._recoverMediaOwnerLoss({
      ownerRevision: 1,
      callIds: ['call-1', 'call-2'],
    });

    expect(rebindMediaOwner).toHaveBeenCalledTimes(1);
    expect(activeSession.reInvite).toHaveBeenCalledWith(true);
    expect(heldSession.reInvite).toHaveBeenCalledWith(false);
    expect(activeSession.reInvite.mock.invocationCallOrder[0]).toBeLessThan(
      heldSession.reInvite.mock.invocationCallOrder[0],
    );
    expect(recoveryEvents).toEqual([{ recoveredCallCount: 2 }]);
  });

  it('ends calls when media-owner recovery cannot claim a replacement', async () => {
    const sdk = webPhone(vi.fn().mockResolvedValue(undefined)) as any;
    const session = sdkSession({
      direction: 'outbound',
      state: 'answered',
      hangup: vi.fn().mockResolvedValue(undefined),
    });
    sdk.call = vi.fn(() => {
      sdk.callSessions.push(session);
      sdk.emit('outboundCall', session);
      return Promise.resolve(session);
    });
    const ended = vi.fn();
    const { runtime } = createRuntime(
      vi.fn(() => sdk),
      {
        rebindMediaOwner: vi.fn().mockRejectedValue(new Error('owner lost')),
      },
      { mediaOwnerLossPolicy: 'recover' },
    );
    runtime.onCallEnd(ended);

    await runtime.connect();
    await runtime.makeCall({ toNumber: '+15550002', homeCountryId: '1' });
    await (runtime as any)._recoverMediaOwnerLoss({
      ownerRevision: 1,
      callIds: ['call-1'],
    });
    await flushSessionEvents();

    expect(ended).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'call-1',
        errorCode: 'mediaOwnerLost',
        removed: true,
      }),
      null,
      null,
    );
    expect(session.hangup).toHaveBeenCalledTimes(1);
  });

  it('ends only the session whose media renegotiation fails', async () => {
    const sdk = webPhone(vi.fn().mockResolvedValue(undefined));
    const makeSession = (callId: string) =>
      sdkSession({
        callId,
        state: 'answered',
        reInvite: vi.fn().mockResolvedValue(undefined),
        hangup: vi.fn().mockResolvedValue(undefined),
        webPhone: sdk,
      });
    const failing = makeSession('failing');
    const surviving = makeSession('surviving');
    failing.reInvite.mockRejectedValueOnce(new Error('Renegotiation failed'));
    const ownerLoss$ = new Subject<WebphoneMediaOwnerLoss>();
    const { runtime } = createRuntime(
      vi.fn(() => sdk),
      { ownerLoss$, rebindMediaOwner: vi.fn().mockResolvedValue(undefined) },
      { mediaOwnerLossPolicy: 'recover' },
    );
    const ended = vi.fn();
    const unsubscribeEnd = runtime.onCallEnd(ended);
    const recovery = vi.fn();
    const subscription = runtime.recoveryEvents$.subscribe(recovery);
    try {
      await runtime.onInit();
      await runtime.connect();
      sdk.emit('inboundCall', failing);
      sdk.emit('inboundCall', surviving);
      ownerLoss$.next({ ownerRevision: 1, callIds: ['failing', 'surviving'] });

      await vi.waitFor(() =>
        expect(recovery).toHaveBeenCalledExactlyOnceWith({
          recoveredCallCount: 1,
        }),
      );
      expect(runtime.sessions.map(({ id }) => id)).toEqual(['surviving']);
      expect(ended.mock.calls[0][0]).toMatchObject({
        id: 'failing',
        errorCode: 'mediaOwnerLost',
      });
      expect(failing.hangup).toHaveBeenCalledOnce();
      expect(surviving.hangup).not.toHaveBeenCalled();
    } finally {
      subscription.unsubscribe();
      unsubscribeEnd();
      await runtime.onReset();
    }
  });

  it('continues handling media-owner loss after an end-of-call observer throws', async () => {
    const sdk = webPhone(vi.fn().mockResolvedValue(undefined));
    const ownerLoss$ = new Subject<WebphoneMediaOwnerLoss>();
    const { runtime } = createRuntime(
      vi.fn(() => sdk),
      { ownerLoss$ },
    );
    const logged = Promise.withResolvers<void>();
    const error = vi.spyOn(runtime.logger, 'error').mockImplementation(() => {
      logged.resolve();
    });
    const secondEnded = Promise.withResolvers<void>();
    const observer = vi
      .fn((_session: WebphoneNormalizedSession) => secondEnded.resolve())
      .mockImplementationOnce(() => {
        throw new TypeError('Call observer failed');
      });
    const unsubscribe = runtime.onCallEnd(observer);
    const later = sdkSession({
      callId: 'later-call',
      state: 'answered',
      hangup: vi.fn().mockResolvedValue(undefined),
    });

    try {
      await runtime.onInit();
      await runtime.connect();
      sdk.emit('inboundCall', sdkSession({ state: 'answered' }));
      sdk.emit('inboundCall', later);
      ownerLoss$.next({ ownerRevision: 1, callIds: ['call-1'] });
      await logged.promise;
      expect(error).toHaveBeenCalledWith(
        'Webphone V2 media owner loss handling failed',
        expect.objectContaining({ errorName: 'TypeError' }),
      );
      expect(runtime.sessions.map(({ id }) => id)).toEqual(['later-call']);

      ownerLoss$.next({ ownerRevision: 2, callIds: ['later-call'] });
      await secondEnded.promise;
      expect(observer.mock.calls[1][0]).toMatchObject({
        id: 'later-call',
        errorCode: 'mediaOwnerLost',
        removed: true,
      });
      expect(later.hangup).toHaveBeenCalledOnce();
      expect(runtime.sessions).toEqual([]);
    } finally {
      unsubscribe();
      ownerLoss$.complete();
      await runtime.onReset();
      error.mockRestore();
    }
  });

  it('merges queued media-owner losses and recovers each affected call once per batch', async () => {
    const firstReInvite = Promise.withResolvers<void>();
    const sdk = webPhone(vi.fn().mockResolvedValue(undefined));
    const active = sdkSession({
      webPhone: sdk,
      state: 'answered',
      reInvite: vi
        .fn()
        .mockReturnValueOnce(firstReInvite.promise)
        .mockResolvedValue(undefined),
    });
    const other = sdkSession({
      webPhone: sdk,
      callId: 'call-2',
      state: 'answered',
      reInvite: vi.fn().mockResolvedValue(undefined),
    });
    const rebindMediaOwner = vi.fn().mockResolvedValue(undefined);
    const ownerLoss$ = new Subject<WebphoneMediaOwnerLoss>();
    const { runtime } = createRuntime(
      vi.fn(() => sdk),
      { ownerLoss$, rebindMediaOwner },
      { mediaOwnerLossPolicy: 'recover' },
    );
    const recovery = vi.fn();
    const subscription = runtime.recoveryEvents$.subscribe(recovery);

    try {
      await runtime.onInit();
      await runtime.connect();
      sdk.emit('inboundCall', active);
      sdk.emit('inboundCall', other);
      ownerLoss$.next({ ownerRevision: 1, callIds: ['call-1'] });
      await vi.waitFor(() => expect(active.reInvite).toHaveBeenCalledOnce());
      ownerLoss$.next({ ownerRevision: 2, callIds: ['call-1', 'call-2'] });
      ownerLoss$.next({ ownerRevision: 3, callIds: ['call-1'] });
      expect(rebindMediaOwner).toHaveBeenCalledOnce();

      firstReInvite.resolve();
      await vi.waitFor(() =>
        expect(recovery.mock.calls).toEqual([
          [{ recoveredCallCount: 1 }],
          [{ recoveredCallCount: 2 }],
        ]),
      );

      expect(rebindMediaOwner).toHaveBeenCalledTimes(2);
      expect(active.reInvite).toHaveBeenCalledTimes(2);
      expect(other.reInvite).toHaveBeenCalledOnce();
    } finally {
      firstReInvite.resolve();
      ownerLoss$.complete();
      subscription.unsubscribe();
      await runtime.onReset();
    }
  });
});

describe('WebphoneV2 SIP request correlation', () => {
  it('correlates SIP replies by call ID and sequence and ignores 100 Trying', async () => {
    const sdk = webPhone(vi.fn().mockResolvedValue(undefined));
    const send = vi.fn().mockResolvedValue(undefined);
    const sipClient = Object.assign(sdk.sipClient, { send });
    const { runtime } = createRuntime(vi.fn(() => sdk));

    await runtime.connect();
    const request = { headers: { 'Call-ID': 'call-1', CSeq: '42 INVITE' } };
    const resolved = vi.fn();
    const reply = sipClient.send(request, true).then(resolved);
    await Promise.resolve();
    expect(send).toHaveBeenCalledWith(request, false);

    const finalResponse = {
      subject: 'SIP/2.0 200 OK',
      headers: request.headers,
    };
    sipClient.emit('inboundMessage', {
      ...finalResponse,
      headers: { ...request.headers, 'Call-ID': 'other-call' },
    });
    sipClient.emit('inboundMessage', {
      ...finalResponse,
      headers: { ...request.headers, CSeq: '43 INVITE' },
    });
    sipClient.emit('inboundMessage', {
      ...finalResponse,
      subject: 'SIP/2.0 100 Trying',
    });
    await Promise.resolve();
    expect(resolved).not.toHaveBeenCalled();

    sipClient.emit('inboundMessage', finalResponse);
    await reply;
    expect(resolved).toHaveBeenCalledWith(finalResponse);
  });

  it('delegates uncorrelatable SIP requests and removes the listener after a send failure', async () => {
    const sdk = webPhone(vi.fn().mockResolvedValue(undefined));
    const error = new Error('SIP transport disconnected');
    const send = vi.fn().mockResolvedValue(undefined);
    const sipClient = Object.assign(sdk.sipClient, { send });
    const off = vi.spyOn(sipClient, 'off');
    const { runtime } = createRuntime(vi.fn(() => sdk));

    await runtime.connect();
    const incomplete = { headers: { 'Call-ID': 'call-1' } };
    await sipClient.send(incomplete, true);
    expect(send).toHaveBeenLastCalledWith(incomplete, true);

    const request = { headers: { 'Call-ID': 'call-1', CSeq: '42 INVITE' } };
    await sipClient.send(request);
    expect(send).toHaveBeenLastCalledWith(request, false);
    send.mockRejectedValueOnce(error);
    await expect(sipClient.send(request, true)).rejects.toBe(error);
    expect(off).toHaveBeenCalledWith('inboundMessage', expect.any(Function));
  });
});
