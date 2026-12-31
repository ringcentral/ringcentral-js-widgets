import {
  getRef,
  Initiator,
  action,
  injectable,
  lastInteractedClientRole,
  PortManager,
  RcModule,
  RoleFencedError,
  RoleUnavailableError,
  SharedAppOptions,
  state,
  systemRoles,
  testBed,
} from '@ringcentral-integration/next-core';
import type { RoleState } from '@ringcentral-integration/next-core';
import { executeRoleMethod } from '@ringcentral-integration/next-core/src/lib/decorators/delegateRole';
import { BehaviorSubject } from 'rxjs';
import { type Mock, vi } from 'vitest';

import { AudioSettings } from '../AudioSettings';

import {
  BrowserWebRtcSession,
  createIceServers,
  WebphoneMedia,
  webphoneMediaOwnerRole,
} from './WebphoneMedia';

const unavailable = (role = webphoneMediaOwnerRole.role): RoleState => ({
  phase: 'unavailable',
  role,
  revision: 0,
  owners: [],
});

const acquiring = (role: string, revision: number): RoleState => ({
  phase: 'acquiring',
  role,
  revision,
  owners: [],
  pendingOwnerIds: ['client-2'],
});

const owned = (role: string, revision: number): RoleState => ({
  phase: 'owned',
  role,
  revision,
  owners: [{ clientId: 'client-2' }],
});

type TestPortManager = PortManager & {
  roleState$: BehaviorSubject<RoleState>;
  roleStates: Map<string, BehaviorSubject<RoleState>>;
};

@injectable({ name: 'WebphoneMediaTestAudioSettings' })
class WebphoneMediaTestAudioSettings extends RcModule {
  @state outputDeviceId = 'default';
  @state callVolume = 0.5;

  @action
  setPlayback(deviceId: string, volume: number) {
    this.outputDeviceId = deviceId;
    this.callVolume = volume;
  }
}

const createPortManager = ({
  isServer = false,
  isWorkerMode = true,
  shared = true,
  state = unavailable(),
}: {
  isServer?: boolean;
  isWorkerMode?: boolean;
  shared?: boolean;
  state?: RoleState;
} = {}) => {
  const roleState$ = new BehaviorSubject(state);
  const roleStates = new Map([[webphoneMediaOwnerRole.role, roleState$]]);
  const getRoleStateSubject = (role: string) => {
    let subject = roleStates.get(role);
    if (!subject) {
      subject = new BehaviorSubject(unavailable(role));
      roleStates.set(role, subject);
    }
    return subject;
  };
  return {
    clientId: isServer ? null : 'client-1',
    isServer,
    isWorkerMode,
    shared,
    invokeRole: vi.fn(),
    registerRole: vi.fn().mockResolvedValue(undefined),
    claimRole: vi.fn().mockResolvedValue({
      role: webphoneMediaOwnerRole.role,
      revision: 1,
      owners: [{ clientId: 'client-1' }],
    }),
    getRoleStateStreams: vi.fn((role: string) => {
      const subject = getRoleStateSubject(role);
      return { roleState$: subject, roleTransition$: subject };
    }),
    getRoleState: vi.fn((role: string) => getRoleStateSubject(role).value),
    releaseRole: vi.fn().mockResolvedValue(undefined),
    isLocalRoleOwner: vi.fn().mockReturnValue(true),
    roleState$,
    roleStates,
  } as unknown as TestPortManager;
};

const createMedia = (
  portManager: PortManager,
  audioSettings: AudioSettings = {
    callVolume: 0.5,
    outputDeviceId: 'default',
    getInputDeviceOptions: vi.fn().mockResolvedValue(undefined),
  } as unknown as AudioSettings,
) =>
  testBed({
    main: WebphoneMedia,
    modules: [
      {
        provide: Initiator,
        useValue: { beforeInitialize: vi.fn(), shouldActivate: false },
      },
      { provide: SharedAppOptions, useValue: {} },
      { provide: PortManager, useValue: portManager },
      { provide: AudioSettings, useValue: audioSettings },
    ],
  }).instance;

const createTrack = (id: string) => ({
  id,
  kind: 'audio' as const,
  enabled: true,
  stop: vi.fn(),
});

const createStream = (track: ReturnType<typeof createTrack>) => {
  const tracks = [track];
  return {
    getAudioTracks: () => tracks,
    getTracks: () => tracks,
    removeTrack: (removedTrack: typeof track) => {
      const index = tracks.indexOf(removedTrack);
      if (index !== -1) tracks.splice(index, 1);
    },
    addTrack: (addedTrack: typeof track) => tracks.push(addedTrack),
  } as unknown as MediaStream;
};

class FakePeerConnection {
  static instances: FakePeerConnection[] = [];
  static initialIceGatheringState: RTCIceGatheringState = 'complete';

  iceGatheringState = FakePeerConnection.initialIceGatheringState;

  ontrack?: RTCPeerConnection['ontrack'];

  localDescription = { sdp: 'local-sdp' } as RTCSessionDescription;

  private _sender = {
    track: null as ReturnType<typeof createTrack> | null,
    replaceTrack: vi.fn(async (track: ReturnType<typeof createTrack>) => {
      this._sender.track = track;
    }),
  };

  createOffer = vi.fn(async () => ({ type: 'offer' as const, sdp: 'offer' }));

  createAnswer = vi.fn(async () => ({
    type: 'answer' as const,
    sdp: 'answer',
  }));

  setLocalDescription = vi.fn(async () => undefined);

  setRemoteDescription = vi.fn(async () => undefined);

  addEventListener = vi.fn();

  removeEventListener = vi.fn();

  addTrack(track: ReturnType<typeof createTrack>) {
    this._sender.track = track;
  }

  getSenders() {
    return [this._sender] as unknown as RTCRtpSender[];
  }

  getSender() {
    return this._sender;
  }

  close = vi.fn();

  constructor() {
    FakePeerConnection.instances.push(this);
  }
}

describe('WebphoneMedia', () => {
  it('reads live local ownership and connected clients before init', () => {
    const portManager = createPortManager({
      state: owned('webphone.mediaOwner', 1),
    });
    portManager.roleStates.set(
      systemRoles.connectedClients.role,
      new BehaviorSubject<RoleState>({
        phase: 'owned',
        role: systemRoles.connectedClients.role,
        revision: 0,
        owners: [{ clientId: 'client-1' }, { clientId: 'client-2' }],
      }),
    );
    const media = createMedia(portManager);

    expect(media.isLocalMediaOwner).toBe(true);
    expect(media.hasOtherConnectedClients).toBe(true);
  });

  it('treats standalone media as local without a fallback client', () => {
    const media = createMedia(createPortManager({ shared: false }));

    expect(media.isLocalMediaOwner).toBe(true);
    expect(media.hasOtherConnectedClients).toBe(false);
  });

  it('treats every connected client as a fallback from a shared tab server', () => {
    const portManager = createPortManager({
      isServer: true,
      isWorkerMode: false,
    });
    portManager.roleStates.set(
      systemRoles.connectedClients.role,
      new BehaviorSubject<RoleState>({
        phase: 'owned',
        role: systemRoles.connectedClients.role,
        revision: 0,
        owners: [{ clientId: 'client-1' }],
      }),
    );
    const media = createMedia(portManager);

    expect(media.hasOtherConnectedClients).toBe(true);
  });

  it.each([
    {
      topology: 'a shared tab server',
      worker: false,
      role: systemRoles.server.role,
    },
    {
      topology: 'an elected browser without recent interaction',
      worker: true,
      role: systemRoles.electedClient.role,
    },
  ])('claims media ownership on $topology', async ({ worker, role }) => {
    const serverPort = createPortManager({
      isServer: true,
      isWorkerMode: worker,
    });
    const server = createMedia(serverPort);
    const browserPort = worker ? createPortManager() : serverPort;
    const receiver = worker ? createMedia(browserPort) : server;
    Object.assign(getRef(server).modules!, { PortManager: serverPort });
    const invoke = vi
      .mocked(serverPort.invokeRole)
      .mockImplementation(async (target, _module, method, args) => {
        if (target === lastInteractedClientRole.role)
          throw new RoleUnavailableError(target);
        expect(target).toBe(role);
        return executeRoleMethod(receiver, method, args);
      });

    try {
      await server.ensureMediaOwner();
      expect(invoke.mock.calls.map(([target]) => target)).toEqual(
        worker ? [lastInteractedClientRole.role, role] : [role],
      );
      expect(browserPort.registerRole).toHaveBeenCalledExactlyOnceWith(
        webphoneMediaOwnerRole,
        expect.objectContaining({ onRelease: expect.any(Function) }),
      );
      expect(browserPort.claimRole).toHaveBeenCalledExactlyOnceWith(
        webphoneMediaOwnerRole.role,
      );
      if (worker) expect(serverPort.claimRole).not.toHaveBeenCalled();
    } finally {
      await server.onReset();
      if (worker) await receiver.onReset();
    }
  });

  it('registers shared clients as media candidates and claims ownership', async () => {
    const portManager = createPortManager();
    const media = createMedia(portManager);

    await media.onInit();
    await media.ensureMediaOwner();

    expect(portManager.registerRole).toHaveBeenCalledWith(
      webphoneMediaOwnerRole,
      expect.objectContaining({ onRelease: expect.any(Function) }),
    );
    expect(portManager.claimRole).toHaveBeenCalledWith(
      webphoneMediaOwnerRole.role,
    );
  });

  it('registers the client role before claiming when client init did not run', async () => {
    const portManager = createPortManager();
    const media = createMedia(portManager);

    await media.ensureMediaOwner();

    expect(portManager.registerRole).toHaveBeenCalledWith(
      webphoneMediaOwnerRole,
      expect.objectContaining({ onRelease: expect.any(Function) }),
    );
    expect(
      (portManager.registerRole as Mock).mock.invocationCallOrder[0],
    ).toBeLessThan((portManager.claimRole as Mock).mock.invocationCallOrder[0]);
  });

  it('allows a retry after media-owner registration fails', async () => {
    const portManager = createPortManager();
    const media = createMedia(portManager);
    const error = new Error('Role registration unavailable');
    vi.mocked(portManager.registerRole).mockRejectedValueOnce(error);

    await expect(media.ensureMediaOwner()).rejects.toBe(error);
    expect(portManager.claimRole).not.toHaveBeenCalled();

    await expect(media.ensureMediaOwner()).resolves.toBeUndefined();
    expect(portManager.registerRole).toHaveBeenCalledTimes(2);
    expect(portManager.claimRole).toHaveBeenCalledOnce();
  });

  it('rejects releasing media ownership while a local session is still active', async () => {
    const portManager = createPortManager();
    const media = createMedia(portManager);
    await media.ensureMediaOwner();
    const options = vi.mocked(portManager.registerRole).mock.calls[0][1]!;
    const context = { deadline: 1000, revision: 1 };
    const session = media.factory({
      callId: 'call-1',
      direction: 'outbound',
      stunServers: [],
    });

    try {
      expect(() => options.onRelease!(context)).toThrow(
        expect.objectContaining({ name: 'RoleReleaseRejectedError' }),
      );
    } finally {
      session.dispose();
    }
    expect(() => options.onRelease!(context)).not.toThrow();
  });

  it('uses the claimed revision before shared role state reaches the client', async () => {
    const portManager = createPortManager();
    (portManager.claimRole as Mock).mockResolvedValue({
      role: webphoneMediaOwnerRole.role,
      revision: 7,
      owners: [{ clientId: 'client-1' }],
    });
    const media = createMedia(portManager);

    await media.ensureMediaOwner();
    (media as any)._addProviderRecord('provider-1', 'call-1', 7);

    expect(() =>
      (media as any)._getSession({
        providerId: 'provider-1',
        callId: 'call-1',
        direction: 'outbound',
        stunServers: [],
        ownerRevision: 7,
      }),
    ).not.toThrow();
    (media as any)._disposeSessions();
  });

  it('keeps standalone media local and skips role registration', async () => {
    const portManager = createPortManager({ shared: false });
    const media = createMedia(portManager);

    await media.onInit();
    await media.ensureMediaOwner();
    await media.rebindMediaOwner();

    expect(portManager.registerRole).not.toHaveBeenCalled();
    expect(portManager.claimRole).not.toHaveBeenCalled();
  });

  it('releases media ownership when no owner session starts', async () => {
    vi.useFakeTimers();
    try {
      const portManager = createPortManager();
      const media = createMedia(portManager);
      await media.onInit();

      (
        portManager as unknown as { roleState$: BehaviorSubject<RoleState> }
      ).roleState$.next({
        phase: 'owned',
        role: webphoneMediaOwnerRole.role,
        revision: 1,
        owners: [{ clientId: 'client-1' }],
      });
      vi.advanceTimersByTime(60_000);

      expect(portManager.releaseRole).toHaveBeenCalledWith(
        webphoneMediaOwnerRole.role,
      );
    } finally {
      vi.clearAllTimers();
      vi.useRealTimers();
    }
  });

  it('keeps media ownership when an owner session starts', async () => {
    vi.useFakeTimers();
    try {
      const portManager = createPortManager();
      const media = createMedia(portManager);
      await media.onInit();

      (
        portManager as unknown as { roleState$: BehaviorSubject<RoleState> }
      ).roleState$.next({
        phase: 'owned',
        role: webphoneMediaOwnerRole.role,
        revision: 1,
        owners: [{ clientId: 'client-1' }],
      });
      (media as any)._addProviderRecord('provider-1', 'call-1', 1);
      (media as any)._getSession({
        providerId: 'provider-1',
        callId: 'call-1',
        direction: 'outbound',
        stunServers: [],
        ownerRevision: 1,
      });
      vi.advanceTimersByTime(60_000);

      expect(portManager.releaseRole).not.toHaveBeenCalled();
    } finally {
      vi.clearAllTimers();
      vi.useRealTimers();
    }
  });

  it('does not release the idle role after ownership moves to another browser', async () => {
    vi.useFakeTimers();
    const role = webphoneMediaOwnerRole.role;
    const portManager = createPortManager();
    const media = createMedia(portManager);

    try {
      await media.onInit();
      portManager.roleState$.next(owned(role, 1));
      vi.mocked(portManager.isLocalRoleOwner).mockReturnValue(false);
      await vi.advanceTimersByTimeAsync(60_000);

      expect(portManager.releaseRole).not.toHaveBeenCalled();
    } finally {
      await media.onReset();
      vi.useRealTimers();
    }
  });

  it('handles a failed idle release and releases the next ownership normally', async () => {
    vi.useFakeTimers();
    const role = webphoneMediaOwnerRole.role;
    const portManager = createPortManager();
    const media = createMedia(portManager);
    const release = vi
      .mocked(portManager.releaseRole)
      .mockRejectedValueOnce(new Error('Release unavailable'));

    try {
      await media.onInit();
      portManager.roleState$.next(owned(role, 1));
      await vi.advanceTimersByTimeAsync(60_000);
      expect(release).toHaveBeenCalledExactlyOnceWith(role);

      portManager.roleState$.next(owned(role, 2));
      await vi.advanceTimersByTimeAsync(60_000);
      expect(release.mock.calls).toEqual([[role], [role]]);
    } finally {
      await media.onReset();
      vi.useRealTimers();
    }
  });

  it('publishes affected calls when the shared media owner changes', async () => {
    const portManager = createPortManager({
      isServer: true,
      state: {
        phase: 'owned',
        role: webphoneMediaOwnerRole.role,
        revision: 1,
        owners: [{ clientId: 'client-1' }],
      },
    });
    const media = createMedia(portManager);
    const ownerLoss = vi.fn();
    media.ownerLoss$.subscribe((loss) => {
      ownerLoss(loss, (media as any)._roleState);
    });
    await media.onInit();
    media.factory({
      callId: 'call-1',
      direction: 'outbound',
      stunServers: [],
    });

    (
      portManager as unknown as { roleState$: BehaviorSubject<RoleState> }
    ).roleState$.next({
      phase: 'unavailable',
      role: webphoneMediaOwnerRole.role,
      revision: 2,
      owners: [],
    });

    expect(ownerLoss).toHaveBeenCalledWith(
      { ownerRevision: 1, callIds: ['call-1'] },
      expect.objectContaining({ phase: 'unavailable', revision: 2 }),
    );
  });

  it('rebinds stable provider proxies to the replacement owner revision', async () => {
    const portManager = createPortManager({
      isServer: true,
      state: {
        phase: 'owned',
        role: webphoneMediaOwnerRole.role,
        revision: 1,
        owners: [{ clientId: 'client-1' }],
      },
    });
    (portManager.claimRole as Mock).mockResolvedValue({
      role: webphoneMediaOwnerRole.role,
      revision: 3,
      owners: [{ clientId: 'client-2' }],
    });
    const media = createMedia(portManager);
    await media.onInit();
    media.factory({
      callId: 'call-1',
      direction: 'outbound',
      stunServers: [],
    });
    (
      portManager as unknown as { roleState$: BehaviorSubject<RoleState> }
    ).roleState$.next({
      phase: 'unavailable',
      role: webphoneMediaOwnerRole.role,
      revision: 2,
      owners: [],
    });
    await (media as any)._claimMediaOwner();
    (
      portManager as unknown as { roleState$: BehaviorSubject<RoleState> }
    ).roleState$.next({
      phase: 'owned',
      role: webphoneMediaOwnerRole.role,
      revision: 3,
      owners: [{ clientId: 'client-2' }],
    });

    await media.rebindMediaOwner();

    expect(Object.values((media as any)._providerRecords)).toEqual([
      { callId: 'call-1', ownerRevision: 3, muted: false },
    ]);
    expect(
      [...(media as any)._providerContexts.values()][0].ownerRevision,
    ).toBe(3);
  });

  it('keeps the current provider revision when rebinding fails and retries on request', async () => {
    const role = webphoneMediaOwnerRole.role;
    const portManager = createPortManager({
      isServer: true,
      state: owned(role, 1),
    });
    const media = createMedia(portManager);
    const error = new Error('Owner unavailable');
    const ensureOwner = vi
      .spyOn(media, 'ensureMediaOwner')
      .mockRejectedValueOnce(error);
    const createOffer = vi
      .spyOn(media, 'createOffer')
      .mockResolvedValue('offer');
    try {
      await media.onInit();
      const provider = media.factory({
        callId: 'call-to-rebind',
        direction: 'outbound',
        stunServers: [],
      });

      await expect(media.rebindMediaOwner()).rejects.toBe(error);
      await provider.createOffer();
      expect(createOffer).toHaveBeenLastCalledWith(
        expect.objectContaining({ callId: 'call-to-rebind', ownerRevision: 1 }),
        undefined,
      );

      portManager.roleState$.next(owned(role, 2));
      await media.rebindMediaOwner();
      await provider.createOffer();
      expect(createOffer).toHaveBeenLastCalledWith(
        expect.objectContaining({ callId: 'call-to-rebind', ownerRevision: 2 }),
        undefined,
      );
    } finally {
      await media.onReset();
      ensureOwner.mockRestore();
      createOffer.mockRestore();
    }
  });

  it('can claim the media role after an initial registration failure', async () => {
    const portManager = createPortManager();
    const media = createMedia(portManager);
    const error = new Error('Role registration interrupted');
    vi.mocked(portManager.registerRole).mockRejectedValueOnce(error);
    try {
      await expect(media.onInit()).rejects.toBe(error);
      expect(portManager.claimRole).not.toHaveBeenCalled();

      await media.ensureMediaOwner();
      expect(portManager.registerRole).toHaveBeenCalledTimes(2);
      expect(portManager.claimRole).toHaveBeenCalledExactlyOnceWith(
        webphoneMediaOwnerRole.role,
      );
    } finally {
      await media.onReset();
    }
  });

  it('delivers the provider operations to its media session and closes it with the call', async () => {
    const portManager = createPortManager({
      isServer: true,
      state: owned(webphoneMediaOwnerRole.role, 1),
    });
    const media = createMedia(portManager);
    const previousDevices = Object.getOwnPropertyDescriptor(
      navigator,
      'mediaDevices',
    );
    const initial = createTrack('initial');
    const next = createTrack('replacement');
    const getUserMedia = vi
      .fn()
      .mockResolvedValueOnce(createStream(initial))
      .mockResolvedValueOnce(createStream(next));
    const audio = {
      setSinkId: vi.fn().mockResolvedValue(undefined),
      volume: 0,
    };
    vi.stubGlobal('RTCPeerConnection', FakePeerConnection);
    vi.stubGlobal(
      'Audio',
      class {
        constructor() {
          return audio;
        }
      },
    );
    FakePeerConnection.instances = [];
    const providerId = '00000000-0000-4000-8000-000000000001';
    const randomUUID = vi
      .spyOn(crypto, 'randomUUID')
      .mockReturnValue(providerId);
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia },
    });

    try {
      await media.onInit();
      const mediaContext = {
        callId: 'delivered-provider',
        direction: 'inbound' as const,
        stunServers: [],
      };
      const provider = media.factory(mediaContext);
      const context = { ...mediaContext, providerId, ownerRevision: 1 };
      const receive = (method: string, ...args: unknown[]) =>
        executeRoleMethod(media, method, [context, ...args]);

      await expect(receive('createAnswer', 'remote-offer')).resolves.toBe(
        'local-sdp',
      );
      const peer = FakePeerConnection.instances[0];
      expect(peer.setRemoteDescription).toHaveBeenCalledExactlyOnceWith({
        type: 'offer',
        sdp: 'remote-offer',
      });

      await receive('createOffer');
      await receive('applyAnswer', 'remote-answer');
      expect(peer.setRemoteDescription).toHaveBeenLastCalledWith({
        type: 'answer',
        sdp: 'remote-answer',
      });
      const remoteTrack = createTrack('remote');
      peer.ontrack?.call(
        peer as unknown as RTCPeerConnection,
        {
          streams: [createStream(remoteTrack)],
          track: remoteTrack,
        } as unknown as RTCTrackEvent,
      );
      await receive('changeOutputDevice', 'speaker');
      await receive('setVolume', 0.7);
      expect(audio.setSinkId).toHaveBeenLastCalledWith('speaker');
      expect(audio.volume).toBe(0.7);
      const dtmf = { insertDTMF: vi.fn() };
      Object.assign(peer.getSender(), { dtmf });
      await receive('sendDtmf', '21', 110, 70);
      expect(dtmf.insertDTMF).toHaveBeenCalledExactlyOnceWith('21', 110, 70);

      await receive('setMuted', true);
      expect(initial.enabled).toBe(false);
      await receive('changeInputDevice', 'replacement');
      expect(peer.getSender().track).toBe(next);
      expect(next.enabled).toBe(false);
      expect(initial.stop).toHaveBeenCalledOnce();

      provider.dispose();
      expect(next.stop).toHaveBeenCalledOnce();
      expect(peer.close).toHaveBeenCalledOnce();
      await expect(
        receive('applyAnswer', 'stale-answer'),
      ).rejects.toBeInstanceOf(RoleFencedError);
    } finally {
      await media.onReset();
      randomUUID.mockRestore();
      vi.unstubAllGlobals();
      if (previousDevices) {
        Object.defineProperty(navigator, 'mediaDevices', previousDevices);
      } else {
        Reflect.deleteProperty(navigator, 'mediaDevices');
      }
    }
  });

  it('forwards delegated media controls through a stable provider proxy', async () => {
    const media = createMedia(createPortManager({ isServer: true }));
    await media.onInit();
    const createOffer = vi
      .spyOn(media, 'createOffer')
      .mockResolvedValue('offer');
    const createAnswer = vi
      .spyOn(media, 'createAnswer')
      .mockResolvedValue('answer');
    const applyAnswer = vi.spyOn(media, 'applyAnswer').mockResolvedValue();
    const changeInputDevice = vi
      .spyOn(media, 'changeInputDevice')
      .mockResolvedValue();
    const changeOutputDevice = vi
      .spyOn(media, 'changeOutputDevice')
      .mockResolvedValue();
    const setMuted = vi.spyOn(media, 'setMuted').mockResolvedValue();
    const sendDtmf = vi
      .spyOn(media, 'sendDtmf')
      .mockRejectedValueOnce(new Error('DTMF sender unavailable'))
      .mockResolvedValue(undefined);
    const provider = media.factory({
      callId: 'call-proxy',
      direction: 'outbound',
      stunServers: [],
    });

    await expect(provider.createOffer({ iceRestart: true })).resolves.toBe(
      'offer',
    );
    await expect(provider.createAnswer('offer')).resolves.toBe('answer');
    await provider.applyAnswer('answer');
    await provider.changeInputDevice('microphone');
    await provider.changeOutputDevice('speaker');
    provider.setMuted(true);
    provider.sendDtmf('1', 100, 50);
    await Promise.resolve();
    provider.sendDtmf('2', 100, 50);
    provider.dispose();

    expect(createOffer).toHaveBeenCalledWith(expect.anything(), {
      iceRestart: true,
    });
    expect(createAnswer).toHaveBeenCalledWith(expect.anything(), 'offer');
    expect(applyAnswer).toHaveBeenCalledWith(expect.anything(), 'answer');
    expect(changeInputDevice).toHaveBeenCalledWith(
      expect.anything(),
      'microphone',
    );
    expect(changeOutputDevice).toHaveBeenCalledWith(
      expect.anything(),
      'speaker',
    );
    expect(setMuted).toHaveBeenCalledWith(expect.anything(), true);
    expect(sendDtmf.mock.calls).toEqual([
      [expect.anything(), '1', 100, 50],
      [expect.anything(), '2', 100, 50],
    ]);
  });

  it('applies browser playback preferences only to providers still registered on the server', async () => {
    const portManager = createPortManager({
      isServer: true,
      state: owned(webphoneMediaOwnerRole.role, 1),
    });
    const { instance: media, container } = testBed({
      main: WebphoneMedia,
      modules: [
        {
          provide: Initiator,
          useValue: { beforeInitialize: vi.fn(), shouldActivate: false },
        },
        { provide: SharedAppOptions, useValue: {} },
        { provide: PortManager, useValue: portManager },
        { provide: AudioSettings, useClass: WebphoneMediaTestAudioSettings },
      ],
    });
    const audio = container.got<WebphoneMediaTestAudioSettings>(AudioSettings)!;
    const changeOutput = vi
      .spyOn(media, 'changeOutputDevice')
      .mockRejectedValueOnce(new Error('Speaker removed'))
      .mockResolvedValue(undefined);
    const setVolume = vi
      .spyOn(media, 'setVolume')
      .mockRejectedValueOnce(new Error('Owner unavailable'))
      .mockResolvedValue(undefined);
    try {
      await media.onInit();
      media.factory({
        callId: 'ended-call',
        direction: 'outbound',
        stunServers: [],
      });
      media.factory({
        callId: 'live-call',
        direction: 'outbound',
        stunServers: [],
      });
      await media.disposeByCallId('ended-call');

      audio.setPlayback('speaker-1', 0.2);
      expect(changeOutput).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ callId: 'live-call', ownerRevision: 1 }),
        'speaker-1',
      );
      expect(setVolume).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ callId: 'live-call' }),
        0.2,
      );

      audio.setPlayback('speaker-2', 0.7);
      expect(changeOutput).toHaveBeenLastCalledWith(
        expect.objectContaining({ callId: 'live-call' }),
        'speaker-2',
      );
      expect(setVolume).toHaveBeenLastCalledWith(
        expect.objectContaining({ callId: 'live-call' }),
        0.7,
      );

      await media.onReset();
      audio.setPlayback('speaker-3', 0.4);
      expect(changeOutput).toHaveBeenCalledTimes(2);
      expect(setVolume).toHaveBeenCalledTimes(2);
    } finally {
      await media.onReset();
      changeOutput.mockRestore();
      setVolume.mockRestore();
    }
  });

  it('retries lastInteractedClient after its election settles', async () => {
    const portManager = createPortManager({ isServer: true });
    const roleState$ = new BehaviorSubject<RoleState>(
      acquiring(lastInteractedClientRole.role, 2),
    );
    portManager.roleStates.set(lastInteractedClientRole.role, roleState$);
    const media = createMedia(portManager);
    await media.onInit();
    const claim = vi
      .spyOn(media as any, '_claimMediaOwnerOnInteractedClient')
      .mockRejectedValueOnce(
        new RoleUnavailableError(lastInteractedClientRole.role),
      )
      .mockResolvedValueOnce(undefined);
    const electedClaim = vi.spyOn(
      media as any,
      '_claimMediaOwnerOnElectedClient',
    );

    const recovery = media.ensureMediaOwner();
    roleState$.next(owned(lastInteractedClientRole.role, 3));
    await recovery;

    expect(claim).toHaveBeenCalledTimes(2);
    expect(electedClaim).not.toHaveBeenCalled();
  });

  it('retries electedClient after lastInteractedClient is unavailable', async () => {
    const portManager = createPortManager({ isServer: true });
    const roleState$ = new BehaviorSubject<RoleState>(
      acquiring(systemRoles.electedClient.role, 2),
    );
    portManager.roleStates.set(systemRoles.electedClient.role, roleState$);
    const media = createMedia(portManager);
    await media.onInit();
    const interactedClaim = vi
      .spyOn(media as any, '_claimMediaOwnerOnInteractedClient')
      .mockRejectedValue(
        new RoleUnavailableError(lastInteractedClientRole.role),
      );
    let resolveElectedAttempt!: () => void;
    const electedAttempt = new Promise<void>((resolve) => {
      resolveElectedAttempt = resolve;
    });
    const electedClaim = vi
      .spyOn(media as any, '_claimMediaOwnerOnElectedClient')
      .mockImplementationOnce(async () => {
        resolveElectedAttempt();
        throw new RoleUnavailableError(systemRoles.electedClient.role);
      })
      .mockResolvedValueOnce(undefined);

    const recovery = media.ensureMediaOwner();
    await electedAttempt;
    roleState$.next(owned(systemRoles.electedClient.role, 3));
    await recovery;

    expect(interactedClaim).toHaveBeenCalledTimes(1);
    expect(electedClaim).toHaveBeenCalledTimes(2);
  });

  it('caps each role election grace period at one second', async () => {
    vi.useFakeTimers();
    try {
      const portManager = createPortManager({ isServer: true });
      portManager.roleStates.set(
        lastInteractedClientRole.role,
        new BehaviorSubject<RoleState>(
          acquiring(lastInteractedClientRole.role, 2),
        ),
      );
      portManager.roleStates.set(
        systemRoles.electedClient.role,
        new BehaviorSubject<RoleState>(
          acquiring(systemRoles.electedClient.role, 2),
        ),
      );
      const media = createMedia(portManager);
      await media.onInit();
      vi.spyOn(
        media as any,
        '_claimMediaOwnerOnInteractedClient',
      ).mockRejectedValue(
        new RoleUnavailableError(lastInteractedClientRole.role),
      );
      const electedError = new RoleUnavailableError(
        systemRoles.electedClient.role,
      );
      const electedClaim = vi
        .spyOn(media as any, '_claimMediaOwnerOnElectedClient')
        .mockRejectedValue(electedError);

      const recovery = media.ensureMediaOwner();
      const result = recovery.catch((error) => error);
      await vi.advanceTimersByTimeAsync(1_000);

      expect(electedClaim).toHaveBeenCalledTimes(1);

      await vi.advanceTimersByTimeAsync(1_000);
      await expect(result).resolves.toBe(electedError);
    } finally {
      vi.clearAllTimers();
      vi.useRealTimers();
    }
  });

  it('retains mute state until a replacement host creates its session', async () => {
    const portManager = createPortManager({ isServer: true });
    const media = createMedia(portManager);
    await media.onInit();
    const session = media.factory({
      callId: 'call-1',
      direction: 'outbound',
      stunServers: [],
    });

    session.setMuted(true);

    expect(Object.values((media as any)._providerRecords)).toEqual([
      expect.objectContaining({ muted: true }),
    ]);
  });

  it('normalizes every provisioned STUN server', () => {
    expect(
      createIceServers(['stun-a.example.com', 'stun-b.example.com']),
    ).toEqual([
      { urls: 'stun:stun-a.example.com' },
      { urls: 'stun:stun-b.example.com' },
    ]);
  });

  it('updates live providers when audio settings change', async () => {
    const audioSettings = {
      callVolume: 0.5,
      outputDeviceId: 'default',
      getInputDeviceOptions: vi.fn().mockResolvedValue(undefined),
    } as unknown as AudioSettings;
    const media = createMedia(
      createPortManager({ shared: false }),
      audioSettings,
    );
    await media.onInit();
    const session = media.factory({
      callId: 'call-1',
      direction: 'outbound',
      stunServers: [],
    });
    const setVolume = vi.spyOn(session as BrowserWebRtcSession, 'setVolume');
    const changeOutputDevice = vi.spyOn(session, 'changeOutputDevice');

    audioSettings.callVolume = 0.8;
    audioSettings.outputDeviceId = 'speaker-1';
    (media as any)._addProviderRecord('provider-1', 'call-1', 0);

    expect(setVolume).toHaveBeenCalledWith(0.8);
    expect(changeOutputDevice).toHaveBeenCalledWith('speaker-1');
  });

  it('updates an existing audio element volume and sink', async () => {
    const setSinkId = vi.fn();
    const audio = {
      sinkId: 'default',
      volume: 0.5,
      setSinkId,
    };
    const session = new BrowserWebRtcSession({
      callId: 'call-audio',
      direction: 'outbound',
      stunServers: [],
    });
    (session as any)._audio = audio;

    session.setVolume(0.8);
    await session.changeOutputDevice('speaker-1');

    expect(audio.volume).toBe(0.8);
    expect(setSinkId).toHaveBeenCalledWith('speaker-1');
  });

  it('uses processed audio tracks for initial setup and device changes', async () => {
    const originalPeerConnection = Object.getOwnPropertyDescriptor(
      globalThis,
      'RTCPeerConnection',
    );
    const originalMediaDevices = Object.getOwnPropertyDescriptor(
      navigator,
      'mediaDevices',
    );
    const initialRawTrack = createTrack('initial-raw');
    const initialProcessedTrack = createTrack('initial-processed');
    const nextRawTrack = createTrack('next-raw');
    const nextProcessedTrack = createTrack('next-processed');
    const rejectedTrack = createTrack('rejected-device');
    const fallbackRawTrack = createTrack('fallback-raw');
    const fallbackProcessedTrack = createTrack('fallback-processed');
    const initialStream = createStream(initialRawTrack);
    const nextStream = createStream(nextRawTrack);
    const fallbackStream = createStream(fallbackRawTrack);
    const noiseReduction = {
      enabled: true,
      setEnabled: vi.fn(),
      reset: vi.fn(),
      denoiser: vi.fn(async (_callId: string, stream: MediaStream) => {
        const rawTrack = stream.getAudioTracks()[0];
        if (rawTrack) stream.removeTrack(rawTrack);
        let processedTrack = fallbackProcessedTrack;
        if (stream === initialStream) {
          processedTrack = initialProcessedTrack;
        } else if (stream === nextStream) {
          processedTrack = nextProcessedTrack;
        }
        stream.addTrack(processedTrack);
      }),
    };
    const getUserMedia = vi
      .fn()
      .mockResolvedValueOnce(initialStream)
      .mockResolvedValueOnce(nextStream)
      .mockResolvedValueOnce(createStream(rejectedTrack))
      .mockResolvedValueOnce(fallbackStream);

    Object.defineProperty(globalThis, 'RTCPeerConnection', {
      configurable: true,
      value: FakePeerConnection,
    });
    FakePeerConnection.instances = [];
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia },
    });

    try {
      const session = new BrowserWebRtcSession(
        { callId: 'call-1', direction: 'outbound', stunServers: [] },
        undefined,
        noiseReduction,
      );

      await session.createOffer();
      const peerConnection = FakePeerConnection.instances[0];
      expect(peerConnection.getSenders()[0].track).toBe(initialProcessedTrack);

      await session.changeInputDevice('next-device');
      expect(peerConnection.getSenders()[0].track).toBe(nextProcessedTrack);

      const error = new Error('raw track rejected');
      peerConnection.getSender().replaceTrack.mockRejectedValueOnce(error);
      await expect(session.changeInputDevice('rejected-device')).rejects.toBe(
        error,
      );
      expect(rejectedTrack.stop).toHaveBeenCalledTimes(1);
      expect(peerConnection.getSender().track).toBe(nextProcessedTrack);
      expect(nextProcessedTrack.stop).not.toHaveBeenCalled();

      peerConnection
        .getSender()
        .replaceTrack.mockImplementationOnce(async (track) => {
          peerConnection.getSender().track = track;
        })
        .mockImplementationOnce(async () => {
          throw new Error('processed track rejected');
        });
      await session.changeInputDevice('fallback-device');
      expect(peerConnection.getSender().track).toBe(fallbackRawTrack);
      session.setMuted(true);
      expect(fallbackRawTrack.enabled).toBe(false);
      session.setMuted(false);
      expect(fallbackRawTrack.enabled).toBe(true);
      session.dispose();
    } finally {
      if (originalPeerConnection) {
        Object.defineProperty(
          globalThis,
          'RTCPeerConnection',
          originalPeerConnection,
        );
      } else {
        delete (globalThis as { RTCPeerConnection?: unknown })
          .RTCPeerConnection;
      }
      if (originalMediaDevices) {
        Object.defineProperty(navigator, 'mediaDevices', originalMediaDevices);
      }
    }
  });

  it('creates answers and retries device capture when the requested device fails', async () => {
    const originalPeerConnection = Object.getOwnPropertyDescriptor(
      globalThis,
      'RTCPeerConnection',
    );
    const originalMediaDevices = Object.getOwnPropertyDescriptor(
      navigator,
      'mediaDevices',
    );
    const getUserMedia = vi
      .fn()
      .mockResolvedValueOnce(createStream(createTrack('initial')))
      .mockRejectedValueOnce(new Error('device unavailable'))
      .mockResolvedValueOnce(createStream(createTrack('fallback')));

    Object.defineProperty(globalThis, 'RTCPeerConnection', {
      configurable: true,
      value: FakePeerConnection,
    });
    FakePeerConnection.instances = [];
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia },
    });

    try {
      const session = new BrowserWebRtcSession({
        callId: 'call-answer',
        direction: 'inbound',
        stunServers: [],
      });

      await expect(session.createAnswer('remote-sdp')).resolves.toBe(
        'local-sdp',
      );
      await session.applyAnswer('answer-sdp');
      (FakePeerConnection.instances[0] as any).getSenders = () => [];
      await session.changeInputDevice('missing-device');

      expect(getUserMedia).toHaveBeenNthCalledWith(3, {
        audio: true,
        video: false,
      });
      session.dispose();
    } finally {
      if (originalPeerConnection) {
        Object.defineProperty(
          globalThis,
          'RTCPeerConnection',
          originalPeerConnection,
        );
      } else {
        delete (globalThis as { RTCPeerConnection?: unknown })
          .RTCPeerConnection;
      }
      if (originalMediaDevices) {
        Object.defineProperty(navigator, 'mediaDevices', originalMediaDevices);
      }
    }
  });

  it('binds remote audio, sends DTMF, and disposes browser media', async () => {
    const originalPeerConnection = Object.getOwnPropertyDescriptor(
      globalThis,
      'RTCPeerConnection',
    );
    const originalMediaDevices = Object.getOwnPropertyDescriptor(
      navigator,
      'mediaDevices',
    );
    Object.defineProperty(globalThis, 'RTCPeerConnection', {
      configurable: true,
      value: FakePeerConnection,
    });
    FakePeerConnection.instances = [];
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi
          .fn()
          .mockResolvedValue(createStream(createTrack('initial'))),
      },
    });

    try {
      const session = new BrowserWebRtcSession(
        { callId: 'call-dtmf', direction: 'outbound', stunServers: [] },
        {
          outputDeviceId: 'speaker-1',
          getInputDeviceOptions: vi.fn().mockResolvedValue(undefined),
        } as unknown as AudioSettings,
      );
      await session.createOffer();
      const peerConnection = FakePeerConnection.instances[0];
      const remoteTrack = createTrack('remote');
      peerConnection.ontrack?.({
        streams: [createStream(remoteTrack)],
        track: remoteTrack,
      } as any);
      const insertDTMF = vi.fn();
      (peerConnection.getSender() as any).dtmf = { insertDTMF };

      session.sendDtmf('12', 100, 50);
      session.dispose();

      expect(insertDTMF).toHaveBeenCalledWith('12', 100, 50);
      expect(peerConnection.close).toHaveBeenCalledTimes(1);
    } finally {
      if (originalPeerConnection) {
        Object.defineProperty(
          globalThis,
          'RTCPeerConnection',
          originalPeerConnection,
        );
      } else {
        delete (globalThis as { RTCPeerConnection?: unknown })
          .RTCPeerConnection;
      }
      if (originalMediaDevices) {
        Object.defineProperty(navigator, 'mediaDevices', originalMediaDevices);
      }
    }
  });

  it.each(['end-of-candidates', 'timeout'] as const)(
    'settles ICE gathering on %s and removes its listeners',
    async (completion) => {
      vi.useFakeTimers();
      const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout');
      const originalPeerConnection = Object.getOwnPropertyDescriptor(
        globalThis,
        'RTCPeerConnection',
      );
      const originalMediaDevices = Object.getOwnPropertyDescriptor(
        navigator,
        'mediaDevices',
      );

      Object.defineProperty(globalThis, 'RTCPeerConnection', {
        configurable: true,
        value: FakePeerConnection,
      });
      FakePeerConnection.instances = [];
      FakePeerConnection.initialIceGatheringState = 'gathering';
      Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: {
          getUserMedia: vi
            .fn()
            .mockResolvedValue(createStream(createTrack('initial'))),
        },
      });

      try {
        const session = new BrowserWebRtcSession({
          callId: 'call-timeout',
          direction: 'outbound',
          stunServers: [],
        });

        const settled = vi.fn();
        const offer = session.createOffer().then(settled);
        await vi.advanceTimersByTimeAsync(0);
        const peer = FakePeerConnection.instances[0];
        expect(setTimeoutSpy).toHaveBeenCalledWith(expect.any(Function), 500);
        if (completion === 'end-of-candidates') {
          const onCandidate = peer.addEventListener.mock.calls.find(
            ([event]) => event === 'icecandidate',
          )![1];
          onCandidate({ candidate: {} });
          await Promise.resolve();
          expect(settled).not.toHaveBeenCalled();
          onCandidate({ candidate: null });
        } else {
          await vi.advanceTimersByTimeAsync(499);
          expect(settled).not.toHaveBeenCalled();
          await vi.advanceTimersByTimeAsync(1);
        }
        await offer;
        expect(settled).toHaveBeenCalledWith('local-sdp');
        expect(peer.removeEventListener).toHaveBeenCalledWith(
          'icecandidate',
          expect.any(Function),
        );
        expect(vi.getTimerCount()).toBe(0);
        session.dispose();
      } finally {
        FakePeerConnection.initialIceGatheringState = 'complete';
        if (originalPeerConnection) {
          Object.defineProperty(
            globalThis,
            'RTCPeerConnection',
            originalPeerConnection,
          );
        } else {
          delete (globalThis as { RTCPeerConnection?: unknown })
            .RTCPeerConnection;
        }
        if (originalMediaDevices) {
          Object.defineProperty(
            navigator,
            'mediaDevices',
            originalMediaDevices,
          );
        }
        setTimeoutSpy.mockRestore();
        vi.useRealTimers();
      }
    },
  );

  it('removes direct local sessions when SDK disposes them', async () => {
    const portManager = createPortManager({
      state: {
        phase: 'owned',
        role: webphoneMediaOwnerRole.role,
        revision: 1,
        owners: [{ clientId: 'client-1' }],
      },
    });
    const media = createMedia(portManager);

    await media.onInit();
    media
      .factory({ callId: 'call-1', direction: 'outbound', stunServers: [] })
      .dispose();

    expect(portManager.releaseRole).toHaveBeenCalledWith(
      webphoneMediaOwnerRole.role,
    );
  });

  it('disposes all local media providers for one call', async () => {
    const portManager = createPortManager({ shared: false });
    const media = createMedia(portManager);
    await media.onInit();
    const session = media.factory({
      callId: 'call-1',
      direction: 'outbound',
      stunServers: [],
    });
    const dispose = vi.spyOn(session, 'dispose');

    await media.disposeByCallId('call-1');

    expect(dispose).toHaveBeenCalledTimes(1);
  });

  it('retires a shared provider record when its SDK proxy is disposed', async () => {
    const portManager = createPortManager({ isServer: true });
    const media = createMedia(portManager);
    await media.onInit();
    const session = media.factory({
      callId: 'call-1',
      direction: 'outbound',
      stunServers: [],
    });

    expect(Object.values((media as any)._providerRecords)).toEqual([
      expect.objectContaining({ callId: 'call-1' }),
    ]);

    session.dispose();

    expect((media as any)._providerRecords).toEqual({});
  });

  it('disposes owner providers removed from synchronized state', async () => {
    const portManager = createPortManager({
      state: {
        phase: 'owned',
        role: webphoneMediaOwnerRole.role,
        revision: 1,
        owners: [{ clientId: 'client-1' }],
      },
    });
    const media = createMedia(portManager);
    const dispose = vi.fn();
    await media.onInit();
    (media as any)._addProviderRecord('provider-1', 'call-1', 1);
    (media as any)._sessions.set('provider-1', {
      callId: 'call-1',
      dispose,
    });

    (media as any)._removeProviderRecord('provider-1');

    expect(dispose).toHaveBeenCalledTimes(1);
    expect(portManager.releaseRole).toHaveBeenCalledWith(
      webphoneMediaOwnerRole.role,
    );
  });

  it('fences a proxy at the owner revision where it was created', async () => {
    const portManager = createPortManager({
      isServer: true,
      state: {
        phase: 'owned',
        role: webphoneMediaOwnerRole.role,
        revision: 1,
        owners: [{ clientId: 'client-1' }],
      },
    });
    const media = new WebphoneMedia(portManager, {
      callVolume: 0.5,
      outputDeviceId: 'default',
      getInputDeviceOptions: vi.fn().mockResolvedValue(undefined),
    });
    await media.onInit();
    (
      portManager as unknown as { roleState$: BehaviorSubject<RoleState> }
    ).roleState$.next({
      phase: 'owned',
      role: webphoneMediaOwnerRole.role,
      revision: 2,
      owners: [{ clientId: 'client-2' }],
    });

    await expect(
      media.createOffer({
        providerId: 'provider-1',
        callId: 'call-1',
        direction: 'outbound',
        stunServers: [],
        ownerRevision: 1,
      }),
    ).rejects.toMatchObject({ name: 'RoleFencedError' });
  });
});
