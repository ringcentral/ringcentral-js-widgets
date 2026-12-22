import {
  ClientInteraction,
  getRef,
  injectable,
  Initiator,
  ModuleStatus,
  PortManager,
  RcModule,
  action,
  state,
  StoragePlugin,
  type ReactantModuleOptions,
  testBed,
} from '@ringcentral-integration/next-core';
import { PortDetector } from 'reactant-share';
import { BehaviorSubject, filter, firstValueFrom, of, Subject } from 'rxjs';
import { type Mock, vi } from 'vitest';

import {
  WEBPHONE_REPLY_TYPES,
  type WebphoneCallEvent,
  type WebphoneLike,
  type WebphoneNormalizedSession,
  type WebphoneRecoveryEvent,
} from '../Webphone/WebphoneApi.interface';

import {
  createAuthEpoch,
  getFfsRuntimeVersion,
  normalizeWebphoneCommandError,
  normalizeWebphoneConnectionStatus,
  selectRuntimeVersion,
  WebphoneFacade,
  type WebphoneRuntimeVersion,
} from './WebphoneFacade';

const session: WebphoneNormalizedSession = {
  id: 'call-1',
  callId: 'call-1',
  direction: 'Inbound',
  callStatus: 'connecting',
  to: '+15550001',
  toUserName: 'Support',
  from: '+15550002',
  fromNumber: '+15550002',
  fromUserName: 'Caller',
  fromTag: 'from-tag',
  toTag: 'to-tag',
  startTime: 0,
  creationTime: 0,
  isOnHold: false,
  isOnMute: false,
  isOnFlip: false,
  isOnTransfer: false,
  isToVoicemail: false,
  isForwarded: false,
  isReplied: false,
  recordStatus: 'idle',
  contactMatch: null,
  minimized: false,
  partyData: null,
  lastActiveTime: 0,
  cached: false,
  removed: false,
  callQueueName: '',
  warmTransferSessionId: '',
};

@injectable({ name: 'ReactiveTestWebphoneRuntime' })
class ReactiveTestWebphoneRuntime extends RcModule {
  @state
  connectionStatus = 'disconnected';

  @state
  isUnavailable = true;

  @state
  sessions: readonly WebphoneNormalizedSession[] = [];

  override get ready() {
    return true;
  }

  @action
  setConnectionState(connectionStatus: string, isUnavailable: boolean) {
    this.connectionStatus = connectionStatus;
    this.isUnavailable = isUnavailable;
  }

  @action
  setSessions(sessions: readonly WebphoneNormalizedSession[]) {
    this.sessions = sessions;
  }

  async disconnect() {}
}

const createFacadeTestBed = (
  modules: ReactantModuleOptions[] = [],
  {
    featureFlagService = {
      authorizedDataReady$: of(undefined),
    },
    initiator = {
      beforeInitialize: vi.fn(),
      reloadAllClients: vi.fn(),
      shouldActivate: false,
    },
  }: {
    featureFlagService?: unknown;
    initiator?: unknown;
  } = {},
) =>
  testBed({
    main: WebphoneFacade,
    modules: [
      { provide: 'FeatureFlagService', useValue: featureFlagService },
      { provide: Initiator, useValue: initiator },
      { provide: StoragePlugin, useValue: { enable: vi.fn() } },
      { provide: ClientInteraction, useValue: {} },
      ...modules,
    ],
  });

describe('Webphone facade contract', () => {
  it('rehydrates typed command fields from the safe error details envelope', () => {
    const error = Object.assign(new Error('park failed'), {
      name: 'WebphoneCommandError',
      details: {
        code: 'deadlineExceeded',
        operation: 'parkToLocation',
        callId: 'call-1',
      },
    });

    expect(normalizeWebphoneCommandError(error)).toMatchObject({
      code: 'deadlineExceeded',
      operation: 'parkToLocation',
      callId: 'call-1',
      details: error.details,
    });
  });

  it('preserves an error whose command details do not match the envelope', () => {
    const error = Object.assign(new Error('Incomplete command details'), {
      name: 'WebphoneCommandError',
      details: { code: 'missingSession', operation: 'hangup', callId: 7 },
    });

    expect(normalizeWebphoneCommandError(error)).toBe(error);
    expect(error).not.toHaveProperty('code');
  });

  it('keeps normalized sessions structured-clone safe', () => {
    const event: WebphoneCallEvent = {
      type: 'callRing',
      session,
      activeSession: null,
      ringSession: session,
    };

    expect(JSON.parse(JSON.stringify(event))).toEqual(event);
  });

  it('keeps reply-with-message modes SDK-gated', () => {
    expect(WEBPHONE_REPLY_TYPES).toEqual([0, 1, 2, 4, 5]);
  });

  it('defaults runtime selection to V1 and allows the local V2 spike override', () => {
    const loadV2 = vi.fn();
    expect(selectRuntimeVersion()).toBe('v1');
    expect(selectRuntimeVersion({ runtimeVersion: 'v2' })).toBe('v2');
    expect(selectRuntimeVersion({ runtimeVersion: 'v1', loadV2 }, 'v2')).toBe(
      'v2',
    );
    expect(
      selectRuntimeVersion(
        { runtimeVersion: 'v1', runtimeLoaders: { v2: loadV2 } },
        'v2',
      ),
    ).toBe('v2');
    expect(
      selectRuntimeVersion(
        { runtimeVersion: 'v2', runtimeLoaders: { v2: loadV2 } },
        'v1',
      ),
    ).toBe('v1');
    expect(loadV2).not.toHaveBeenCalled();
    expect(getFfsRuntimeVersion({})).toBeUndefined();
    expect(getFfsRuntimeVersion(undefined)).toBeUndefined();
    expect(
      getFfsRuntimeVersion({
        rcint: true,
        'webphone.runtime_version': 'v2',
      }),
    ).toBe('v2');
    expect(
      getFfsRuntimeVersion({
        'webphone.runtime_version': 'v1',
      }),
    ).toBe('v1');
    expect(
      getFfsRuntimeVersion({
        'webphone.runtime_version': true,
      }),
    ).toBeUndefined();
  });

  it.each(['v1', 'v2'] as const)(
    'accepts the string FFS assignment %s',
    (runtimeVersion) => {
      expect(
        getFfsRuntimeVersion({
          'webphone.runtime_version': runtimeVersion,
        }),
      ).toBe(runtimeVersion);
    },
  );

  it.each([false, null, 1, '', 'v3', 'V2', 'toString'])(
    'ignores unsupported FFS assignment %s',
    (value) => {
      expect(
        getFfsRuntimeVersion({
          'webphone.runtime_version': value,
        }),
      ).toBeUndefined();
    },
  );

  it.each(['v1', 'v2'] as const)(
    'loads only the initial FFS-assigned %s runtime',
    async (runtimeVersion) => {
      const runtime = {
        ready: true,
        sessions: [],
        sessions$: of([]),
      } as unknown as WebphoneLike;
      const runtimeLoaders = {
        v1: vi.fn(() => runtime),
        v2: vi.fn(() => runtime),
      };
      const facade = createFacadeTestBed(
        [
          {
            provide: 'WebphoneFacadeOptions',
            useValue: { runtimeVersion: 'v2', runtimeLoaders },
          },
        ],
        {
          featureFlagService: {
            authorizedDataReady$: of({
              flags: {
                'webphone.runtime_version': runtimeVersion,
              },
            }),
          },
        },
      ).instance;

      await facade.onInit();

      expect(facade.runtimeVersion).toBe(runtimeVersion);
      for (const version of ['v1', 'v2'] as const) {
        expect(runtimeLoaders[version]).toHaveBeenCalledTimes(
          version === runtimeVersion ? 1 : 0,
        );
      }
    },
  );

  it('falls back to defaults when cached V2 has no loader', () => {
    expect(selectRuntimeVersion(undefined, 'v2')).toBe('v1');
    expect(selectRuntimeVersion({ runtimeVersion: 'v1' }, 'v2')).toBe('v1');
  });

  it('preserves a cached SDK selection only when its loader is available', () => {
    const loader = vi.fn();
    expect(
      selectRuntimeVersion(
        { runtimeVersion: 'v1', runtimeLoaders: { v2: loader } },
        'v2',
      ),
    ).toBe('v2');
    expect(loader).not.toHaveBeenCalled();
  });

  it('ignores invalid cached values even when they name a loader map prototype property', () => {
    expect(
      selectRuntimeVersion(
        { runtimeLoaders: {} },
        'toString' as WebphoneRuntimeVersion,
      ),
    ).toBe('v1');
  });

  it.each(['v1', 'v2'] as const)(
    'awaits only the selected %s loader and reuses its runtime',
    async (runtimeVersion) => {
      const runtime = {
        ready: true,
        sessions: [],
        sessions$: of([]),
        disconnect: vi.fn().mockResolvedValue(undefined),
      } as unknown as WebphoneLike;
      let resolveRuntime!: (value: WebphoneLike) => void;
      const runtimeReady = new Promise<WebphoneLike>((resolve) => {
        resolveRuntime = resolve;
      });
      const runtimeLoaders = {
        v1: vi.fn(() => runtimeReady),
        v2: vi.fn(() => runtimeReady),
      };
      const loadV2 = vi.fn();
      const facade = createFacadeTestBed([
        {
          provide: 'WebphoneFacadeOptions',
          useValue: { runtimeVersion, runtimeLoaders, loadV2 },
        },
      ]).instance;

      const initialize = facade.onInit();
      expect(() => facade.getRuntime()).toThrow(
        'Webphone runtime is not ready',
      );
      expect(runtimeLoaders[runtimeVersion]).toHaveBeenCalledTimes(1);
      for (const version of ['v1', 'v2'] as const) {
        if (version !== runtimeVersion) {
          expect(runtimeLoaders[version]).not.toHaveBeenCalled();
        }
      }
      expect(loadV2).not.toHaveBeenCalled();

      resolveRuntime(runtime);
      await initialize;
      expect(facade.getRuntime()).toBe(runtime);

      await facade.onReset();
      await facade.onInit();
      expect(runtimeLoaders[runtimeVersion]).toHaveBeenCalledTimes(1);
      expect(facade.getRuntime()).toBe(runtime);
    },
  );

  it('surfaces SDK loading failures without starting a fallback runtime', async () => {
    const error = new Error('SDK artifact unavailable');
    const fallback = vi.fn();
    const facade = createFacadeTestBed([
      {
        provide: 'WebphoneFacadeOptions',
        useValue: {
          runtimeVersion: 'v2',
          runtimeLoaders: {
            v1: fallback,
            v2: vi.fn().mockRejectedValue(error),
          },
        },
      },
    ]).instance;

    await expect(facade.onInit()).rejects.toBe(error);
    expect(fallback).not.toHaveBeenCalled();
    expect(() => facade.getRuntime()).toThrow('Webphone runtime is not ready');
  });

  it('rejects an SDK selection without a loader', async () => {
    const facade = createFacadeTestBed([
      {
        provide: 'WebphoneFacadeOptions',
        useValue: { runtimeVersion: 'v2' },
      },
    ]).instance;

    await expect(facade.onInit()).rejects.toThrow(
      'Webphone V2 runtime loader is not configured',
    );
  });

  it('initializes V1 when cached V2 has no loader', async () => {
    const runtime = {
      ready: true,
      sessions: [],
      sessions$: of([]),
    } as unknown as WebphoneLike;
    const facade = createFacadeTestBed([
      { provide: 'WebphoneV1', useValue: runtime },
      {
        provide: 'WebphoneFacadeOptions',
        useValue: { runtimeVersion: 'v1' },
      },
    ]).instance as unknown as WebphoneLike & {
      onInit(): Promise<void>;
      _persistedRuntimeVersion: 'v1' | 'v2' | null;
    };

    facade._persistedRuntimeVersion = 'v2';
    await facade.onInit();

    expect(facade.runtimeVersion).toBe('v1');
    expect(facade.getRuntime()).toBe(runtime);
  });

  it('normalizes V1 connection status values for the facade contract', () => {
    expect(
      normalizeWebphoneConnectionStatus('connectionStatus-connecting'),
    ).toBe('connecting');
    expect(normalizeWebphoneConnectionStatus('connected')).toBe('connected');
    expect(normalizeWebphoneConnectionStatus('unknown')).toBe('disconnected');
  });

  it('does not persist client runtime adoption', () => {
    const facade = createFacadeTestBed([
      {
        provide: 'WebphoneFacadeOptions',
        useValue: { runtimeVersion: 'v1' },
      },
    ]).instance as unknown as WebphoneLike & {
      _adoptRuntimeVersion(runtimeVersion: 'v1' | 'v2'): void;
      _isAuthoritativeRuntime: () => boolean;
      _persistedRuntimeVersion: 'v1' | 'v2' | null;
    };

    facade._isAuthoritativeRuntime = () => false;
    facade._adoptRuntimeVersion('v2');

    expect(facade.runtimeVersion).toBe('v2');
    expect(facade._persistedRuntimeVersion).toBeNull();
  });

  it('ignores a missing FFS assignment', async () => {
    const authorizedData$ = new BehaviorSubject<unknown>(undefined);
    const runtime = {
      ready: true,
      sessions: [],
      sessions$: of([]),
      disconnect: vi.fn().mockResolvedValue(undefined),
    } as unknown as WebphoneLike;
    const facade = createFacadeTestBed(
      [
        {
          provide: 'WebphoneFacadeOptions',
          useValue: {
            runtimeVersion: 'v2',
            runtimeLoaders: { v2: () => runtime },
          },
        },
      ],
      {
        featureFlagService: { authorizedDataReady$: authorizedData$ },
      },
    ).instance as unknown as WebphoneLike & {
      onInit(): Promise<void>;
      _persistedRuntimeVersion: 'v1' | 'v2' | null;
    };

    await facade.onInit();
    authorizedData$.next({ flags: {} });

    expect(facade.runtimeVersion).toBe('v2');
    expect(facade._persistedRuntimeVersion).toBe('v2');
  });

  it('can use a host-dependent default without storing it as an assignment', async () => {
    const runtime = {
      ready: true,
      sessions: [],
      sessions$: of([]),
    } as unknown as WebphoneLike;
    const facade = createFacadeTestBed([
      {
        provide: 'WebphoneFacadeOptions',
        useValue: {
          runtimeVersion: 'v2',
          runtimeLoaders: { v2: () => runtime },
          persistDefaultRuntimeVersion: false,
        },
      },
    ]).instance as unknown as WebphoneLike & {
      onInit(): Promise<void>;
      changeRuntimeVersion(runtime: WebphoneRuntimeVersion): Promise<void>;
      _persistedRuntimeVersion: WebphoneRuntimeVersion | null;
    };

    await facade.onInit();
    expect(facade.runtimeVersion).toBe('v2');
    expect(facade._persistedRuntimeVersion).toBeNull();
    await facade.changeRuntimeVersion('v2');
    expect(facade._persistedRuntimeVersion).toBe('v2');
  });

  it.each([null, 'v2'] as const)(
    'ignores unsupported automatic assignments with saved runtime %s',
    async (savedRuntime) => {
      const v1 = { ready: true, sessions: [], sessions$: of([]) };
      const loadUnsupported = vi.fn();
      const authorizedData$ = new BehaviorSubject({
        flags: { 'webphone.runtime_version': 'v2' },
      });
      const facade = createFacadeTestBed(
        [
          {
            provide: 'WebphoneFacadeOptions',
            useValue: {
              runtimeVersion: 'v1',
              persistDefaultRuntimeVersion: false,
              runtimeLoaders: { v1: () => v1, v2: loadUnsupported },
              isRuntimeSupported: (runtime: WebphoneRuntimeVersion) =>
                runtime !== 'v2',
            },
          },
        ],
        { featureFlagService: { authorizedDataReady$: authorizedData$ } },
      ).instance as unknown as WebphoneLike & {
        onInit(): Promise<void>;
        _persistedRuntimeVersion: WebphoneRuntimeVersion | null;
      };
      facade._persistedRuntimeVersion = savedRuntime;
      await facade.onInit();
      expect(facade.runtimeVersion).toBe('v1');
      expect(facade._persistedRuntimeVersion).toBe(savedRuntime);
      expect(loadUnsupported).not.toHaveBeenCalled();
    },
  );

  it('does not use a client local selector before server adoption', () => {
    const facade = createFacadeTestBed([
      {
        provide: 'WebphoneFacadeOptions',
        useValue: { runtimeVersion: 'v1' },
      },
    ]).instance as unknown as WebphoneLike & {
      _initializeRuntimeSelection(): void;
      _isAuthoritativeRuntime: () => boolean;
      _persistedRuntimeVersion: 'v1' | 'v2' | null;
    };

    facade._isAuthoritativeRuntime = () => false;
    facade._persistedRuntimeVersion = 'v2';
    facade._initializeRuntimeSelection();

    expect(facade.runtimeVersion).toBe('v1');
  });

  it('refreshes authoritative state when a shared client reinitializes', async () => {
    const runtime = {
      sessions: [],
      sessions$: of([]),
      disconnect: vi.fn().mockResolvedValue(undefined),
    } as unknown as WebphoneLike;
    const authoritativeState = {
      runtimeVersion: 'v2' as const,
      authEpoch: 'server-auth-epoch',
    };
    const facade = createFacadeTestBed([
      {
        provide: 'WebphoneFacadeOptions',
        useValue: {
          runtimeVersion: 'v2',
          runtimeLoaders: { v2: () => runtime },
        },
      },
    ]).instance as unknown as WebphoneLike & {
      _authoritativeAuthEpoch?: string;
      _getAuthoritativeRuntimeState: Mock;
      onInit(): Promise<void>;
      onReset(): Promise<void>;
    };
    (getRef(facade).modules as { PortManager?: PortManager }).PortManager = {
      shared: true,
      isClient: true,
      isServer: false,
    } as PortManager;
    facade._getAuthoritativeRuntimeState = vi
      .fn()
      .mockResolvedValue(authoritativeState);

    await facade.onInit();
    await facade.onReset();
    expect(facade._authoritativeAuthEpoch).toBeUndefined();

    await facade.onInit();

    expect(facade._getAuthoritativeRuntimeState).toHaveBeenCalledTimes(2);
    expect(facade._authoritativeAuthEpoch).toBe(authoritativeState.authEpoch);
  });

  it('rejects authoritative runtime changes after loading starts', () => {
    const facade = createFacadeTestBed([
      {
        provide: 'WebphoneFacadeOptions',
        useValue: { runtimeVersion: 'v1' },
      },
    ]).instance as unknown as WebphoneLike & {
      _adoptRuntimeVersion(runtimeVersion: 'v1' | 'v2'): void;
      _runtimeLoadPromise?: Promise<void>;
    };

    facade._runtimeLoadPromise = Promise.resolve();

    expect(() => facade._adoptRuntimeVersion('v2')).toThrow(
      'Webphone runtime version mismatch',
    );
    expect(facade.runtimeVersion).toBe('v1');
  });

  it.each(['v1', 'v2'] as const)(
    'stages an explicit %s assignment until idle and selects it on restart',
    async (targetVersion) => {
      const initialVersion = targetVersion === 'v1' ? 'v2' : 'v1';
      const sessions$ = new BehaviorSubject<
        readonly WebphoneNormalizedSession[]
      >([session]);
      const runtime = {
        ready: true,
        sessions: [session],
        sessions$,
        disconnect: vi.fn().mockResolvedValue(undefined),
      } as unknown as WebphoneLike;
      const runtimeLoaders = {
        v1: vi.fn(() => runtime),
        v2: vi.fn(() => runtime),
      };
      const reloadAllClients = vi.fn().mockResolvedValue(undefined);
      const getModules = (): ReactantModuleOptions[] => [
        {
          provide: 'WebphoneFacadeOptions',
          useValue: {
            runtimeVersion: initialVersion,
            runtimeLoaders,
            forceRestartOnRuntimeChange: true,
          },
        },
      ];
      const facade = createFacadeTestBed(getModules(), {
        initiator: {
          beforeInitialize: vi.fn(),
          reloadAllClients,
          shouldActivate: false,
        },
      }).instance as unknown as WebphoneLike & {
        changeRuntimeVersion(version: WebphoneRuntimeVersion): Promise<void>;
        onInit(): Promise<void>;
        _persistedRuntimeVersion: WebphoneRuntimeVersion | null;
      };

      await facade.onInit();
      await facade.changeRuntimeVersion(targetVersion);

      expect(facade.runtimeVersion).toBe(initialVersion);
      expect(facade._persistedRuntimeVersion).toBe(targetVersion);
      expect(runtimeLoaders[targetVersion]).not.toHaveBeenCalled();
      expect(reloadAllClients).not.toHaveBeenCalled();

      sessions$.next([]);
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(reloadAllClients).toHaveBeenCalledTimes(1);

      const restarted = createFacadeTestBed(getModules())
        .instance as unknown as typeof facade;
      restarted._persistedRuntimeVersion = facade._persistedRuntimeVersion;
      await restarted.onInit();
      expect(restarted.runtimeVersion).toBe(targetVersion);
      expect(runtimeLoaders[targetVersion]).toHaveBeenCalledTimes(1);
    },
  );

  it('rejects invalid explicit assignments without persisting them', async () => {
    const facade = createFacadeTestBed().instance as unknown as WebphoneLike & {
      changeRuntimeVersion(version: WebphoneRuntimeVersion): Promise<void>;
      _persistedRuntimeVersion: WebphoneRuntimeVersion | null;
    };
    await expect(
      facade.changeRuntimeVersion('v3' as WebphoneRuntimeVersion),
    ).rejects.toThrow('Webphone runtime must be v1 or v2');
    expect(facade.runtimeVersion).toBe('v1');
    expect(facade._persistedRuntimeVersion).toBeNull();
  });

  it('restarts when FFS changes during runtime loading', async () => {
    const reloadAllClients = vi.fn().mockResolvedValue(undefined);
    const facade = createFacadeTestBed(
      [
        {
          provide: 'WebphoneFacadeOptions',
          useValue: {
            runtimeVersion: 'v1',
            forceRestartOnRuntimeChange: true,
          },
        },
      ],
      {
        initiator: {
          beforeInitialize: vi.fn(),
          reloadAllClients,
          shouldActivate: false,
        },
      },
    ).instance as unknown as WebphoneLike & {
      _applyRuntimeVersion(runtimeVersion: 'v1' | 'v2'): void;
      _runtimeLoadPromise?: Promise<void>;
    };

    facade._runtimeLoadPromise = new Promise(() => undefined);
    facade._applyRuntimeVersion('v2');
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(reloadAllClients).toHaveBeenCalledTimes(1);
  });

  it('persists FFS changes without restarting by default', async () => {
    const reloadAllClients = vi.fn().mockResolvedValue(undefined);
    const facade = createFacadeTestBed(
      [
        {
          provide: 'WebphoneFacadeOptions',
          useValue: { runtimeVersion: 'v1' },
        },
      ],
      {
        initiator: {
          beforeInitialize: vi.fn(),
          reloadAllClients,
          shouldActivate: false,
        },
      },
    ).instance as unknown as WebphoneLike & {
      _applyRuntimeVersion(runtimeVersion: 'v1' | 'v2'): void;
      _persistedRuntimeVersion: 'v1' | 'v2' | null;
      _runtimeLoadPromise?: Promise<void>;
    };

    facade._runtimeLoadPromise = Promise.resolve();
    facade._applyRuntimeVersion('v2');
    await Promise.resolve();

    expect(facade._persistedRuntimeVersion).toBe('v2');
    expect(reloadAllClients).not.toHaveBeenCalled();
  });

  it('drains another FFS restart queued during reload', async () => {
    let finishFirstReload!: () => void;
    const reloadAllClients = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            finishFirstReload = resolve;
          }),
      )
      .mockResolvedValue(undefined);
    const facade = createFacadeTestBed(
      [
        {
          provide: 'WebphoneFacadeOptions',
          useValue: {
            runtimeVersion: 'v1',
            forceRestartOnRuntimeChange: true,
          },
        },
      ],
      {
        initiator: {
          beforeInitialize: vi.fn(),
          reloadAllClients,
          shouldActivate: false,
        },
      },
    ).instance as unknown as WebphoneLike & {
      _applyRuntimeVersion(runtimeVersion: 'v1' | 'v2'): void;
      _runtimeLoadPromise?: Promise<void>;
    };

    facade._runtimeLoadPromise = Promise.resolve();
    facade._applyRuntimeVersion('v2');
    await Promise.resolve();
    facade._applyRuntimeVersion('v1');
    facade._applyRuntimeVersion('v2');
    finishFirstReload();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(reloadAllClients).toHaveBeenCalledTimes(2);
  });

  it('clears deferred restart when FFS returns to the loaded runtime', () => {
    const facade = createFacadeTestBed([
      {
        provide: 'WebphoneFacadeOptions',
        useValue: {
          runtimeVersion: 'v1',
          forceRestartOnRuntimeChange: true,
        },
      },
    ]).instance as unknown as WebphoneLike & {
      _applyRuntimeVersion(runtimeVersion: 'v1' | 'v2'): void;
      _runtimeLoadPromise?: Promise<void>;
      _restartPending: boolean;
      _sessionsSubject: BehaviorSubject<readonly WebphoneNormalizedSession[]>;
    };

    facade._runtimeLoadPromise = Promise.resolve();
    facade._sessionsSubject.next([session]);
    facade._applyRuntimeVersion('v2');
    expect(facade._restartPending).toBe(true);

    facade._applyRuntimeVersion('v1');

    expect(facade._restartPending).toBe(false);
  });

  it('tracks connection and session state for runtimes without a session stream', async () => {
    const facade = createFacadeTestBed([
      ReactiveTestWebphoneRuntime,
      {
        provide: 'WebphoneFacadeOptions',
        useFactory: (runtime: ReactiveTestWebphoneRuntime) => ({
          runtimeVersion: 'v2',
          runtimeLoaders: { v2: () => runtime as unknown as WebphoneLike },
        }),
        deps: [ReactiveTestWebphoneRuntime],
      },
    ]).instance as unknown as WebphoneLike & {
      onInit(): Promise<void>;
      onReset(): Promise<void>;
      getRuntime(): ReactiveTestWebphoneRuntime;
    };

    await facade.onInit();
    expect(facade.connected).toBe(false);
    expect(facade.isUnavailable).toBe(true);

    const runtime = facade.getRuntime();
    runtime.setConnectionState('connected', false);
    await Promise.resolve();

    expect(facade.connected).toBe(true);
    expect(facade.disconnected).toBe(false);
    expect(facade.isUnavailable).toBe(false);

    runtime.setConnectionState('disconnecting', false);
    expect(facade.disconnecting).toBe(true);
    expect(facade.inactiveDisconnecting).toBe(false);
    runtime.setConnectionState('inactiveDisconnecting', true);
    expect(facade.inactiveDisconnecting).toBe(true);
    expect(facade.disconnecting).toBe(false);

    runtime.setSessions([session]);
    expect(await firstValueFrom(facade.sessions$!)).toEqual([session]);
    runtime.setSessions([]);
    expect(await firstValueFrom(facade.sessions$!)).toEqual([]);
    await facade.onReset();
  });

  it('delivers local recovery and ignored-call events until the facade resets', async () => {
    const recoveryEvents$ = new Subject<WebphoneRecoveryEvent>();
    const ignore$ = new Subject<string>();
    const disconnect = vi
      .fn()
      .mockRejectedValue(new Error('Runtime already closed'));
    const runtime = {
      sessions$: of([]),
      recoveryEvents$,
      ignore$,
      disconnect,
    } as unknown as WebphoneLike;
    const facade = createFacadeTestBed([
      {
        provide: 'WebphoneFacadeOptions',
        useValue: {
          runtimeVersion: 'v2',
          runtimeLoaders: { v2: () => runtime },
        },
      },
    ]).instance;
    const recovered = vi.fn();
    const ignored = vi.fn();
    const recovery = facade.recoveryEvents$.subscribe(recovered);
    const ignores = facade.ignore$.subscribe(ignored);

    try {
      await facade.onInit();
      recoveryEvents$.next({ recoveredCallCount: 1 });
      ignore$.next('ignored-call');
      expect(recovered).toHaveBeenCalledExactlyOnceWith({
        recoveredCallCount: 1,
      });
      expect(ignored).toHaveBeenCalledExactlyOnceWith('ignored-call');

      await expect(facade.onReset()).resolves.toBeUndefined();
      expect(disconnect).toHaveBeenCalledOnce();
      recoveryEvents$.next({ recoveredCallCount: 2 });
      ignore$.next('obsolete-call');
      expect(recovered).toHaveBeenCalledOnce();
      expect(ignored).toHaveBeenCalledOnce();
    } finally {
      recovery.unsubscribe();
      ignores.unsubscribe();
      recoveryEvents$.complete();
      ignore$.complete();
    }
  });

  it('keeps the active runtime usable when flag refresh and client restart fail', async () => {
    const authorizedDataReady$ = new Subject();
    const reloadAllClients = vi
      .fn()
      .mockRejectedValue(new Error('Reload unavailable'));
    const runtime = {
      sessions$: of([]),
      disconnect: vi.fn().mockResolvedValue(undefined),
      hangup: vi.fn().mockResolvedValue(undefined),
    } as unknown as WebphoneLike;
    const facade = createFacadeTestBed(
      [
        {
          provide: 'WebphoneFacadeOptions',
          useValue: {
            runtimeVersion: 'v2',
            runtimeLoaders: { v2: () => runtime },
            forceRestartOnRuntimeChange: true,
          },
        },
      ],
      {
        featureFlagService: { authorizedDataReady$ },
        initiator: {
          beforeInitialize: vi.fn(),
          shouldActivate: false,
          reloadAllClients,
        },
      },
    ).instance as WebphoneFacade & WebphoneLike;
    try {
      await facade.onInit();
      authorizedDataReady$.error(new Error('Flags unavailable'));
      await facade.changeRuntimeVersion('v1');

      expect(reloadAllClients).toHaveBeenCalledOnce();
      expect(facade.runtimeVersion).toBe('v2');
      await expect(facade.hangup('call-1')).resolves.toBeUndefined();
    } finally {
      authorizedDataReady$.complete();
      await facade.onReset();
    }
  });

  it('defers forced restart until sessions end', async () => {
    const authorizedData$ = new BehaviorSubject<unknown>(undefined);
    const sessions$ = new BehaviorSubject<readonly WebphoneNormalizedSession[]>(
      [session],
    );
    const runtime = {
      ready: true,
      sessions: [session],
      sessions$,
      disconnect: vi.fn().mockResolvedValue(undefined),
    } as unknown as WebphoneLike;
    const onAppRestart = vi.fn().mockResolvedValue(true);
    const reloadAllClients = vi.fn().mockResolvedValue(undefined);
    const facade = createFacadeTestBed(
      [
        {
          provide: 'WebphoneV1',
          useValue: runtime,
        },
        {
          provide: 'WebphoneFacadeOptions',
          useValue: {
            runtimeVersion: 'v1',
            forceRestartOnRuntimeChange: true,
            onAppRestart,
            runtimeLoaders: { v2: () => runtime },
          },
        },
      ],
      {
        featureFlagService: {
          authorizedFlags: {},
          authorizedDataReady$: authorizedData$,
        },
        initiator: {
          beforeInitialize: vi.fn(),
          reloadAllClients,
          shouldActivate: false,
        },
      },
    ).instance as unknown as WebphoneLike & {
      onInit(): Promise<void>;
    };

    await facade.onInit();
    authorizedData$.next({
      flags: {
        'webphone.runtime_version': 'v2',
      },
    });
    await Promise.resolve();

    expect(onAppRestart).not.toHaveBeenCalled();
    expect(reloadAllClients).not.toHaveBeenCalled();

    sessions$.next([]);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(onAppRestart).toHaveBeenCalledTimes(1);
    expect(reloadAllClients).toHaveBeenCalledTimes(1);
  });

  it.each(['new call', 'reset', 'original assignment'] as const)(
    'rechecks restart conditions after the hook when there is a %s',
    async (change) => {
      const sessions$ = new BehaviorSubject<
        readonly WebphoneNormalizedSession[]
      >([]);
      const runtime = {
        ready: true,
        sessions: [],
        sessions$,
        disconnect: vi.fn().mockResolvedValue(undefined),
      } as unknown as WebphoneLike;
      let finishHook!: (value: boolean) => void;
      const onAppRestart = vi
        .fn()
        .mockImplementationOnce(
          () =>
            new Promise<boolean>((resolve) => {
              finishHook = resolve;
            }),
        )
        .mockResolvedValue(true);
      const reloadAllClients = vi.fn().mockResolvedValue(undefined);
      const facade = createFacadeTestBed(
        [
          {
            provide: 'WebphoneFacadeOptions',
            useValue: {
              runtimeVersion: 'v1',
              runtimeLoaders: { v1: () => runtime },
              forceRestartOnRuntimeChange: true,
              onAppRestart,
            },
          },
        ],
        {
          initiator: {
            beforeInitialize: vi.fn(),
            reloadAllClients,
            shouldActivate: false,
          },
        },
      ).instance;
      await facade.onInit();
      await facade.changeRuntimeVersion('v2');
      await vi.waitFor(() => expect(finishHook).toBeDefined());

      if (change === 'new call') sessions$.next([session]);
      else if (change === 'reset') await facade.onReset();
      else await facade.changeRuntimeVersion('v1');
      finishHook(true);
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(reloadAllClients).not.toHaveBeenCalled();

      if (change === 'new call') {
        sessions$.next([]);
        await vi.waitFor(() =>
          expect(reloadAllClients).toHaveBeenCalledTimes(1),
        );
      }
    },
  );

  it('continues global restart after hook errors and honors an explicit veto', async () => {
    const reloadAllClients = vi.fn().mockResolvedValue(undefined);
    const createFacade = (onAppRestart: () => boolean | Promise<boolean>) => {
      const authorizedData$ = new BehaviorSubject<unknown>(undefined);
      const runtime = {
        ready: true,
        sessions: [],
        sessions$: of([]),
        disconnect: vi.fn().mockResolvedValue(undefined),
      } as unknown as WebphoneLike;
      const facade = createFacadeTestBed(
        [
          {
            provide: 'WebphoneV1',
            useValue: runtime,
          },
          {
            provide: 'WebphoneFacadeOptions',
            useValue: {
              runtimeVersion: 'v1',
              forceRestartOnRuntimeChange: true,
              onAppRestart,
              runtimeLoaders: { v2: () => runtime },
            },
          },
        ],
        {
          featureFlagService: {
            authorizedFlags: {},
            authorizedDataReady$: authorizedData$,
          },
          initiator: {
            beforeInitialize: vi.fn(),
            reloadAllClients,
            shouldActivate: false,
          },
        },
      ).instance as unknown as WebphoneLike & {
        onInit(): Promise<void>;
      };
      return { facade, authorizedData$ };
    };

    const error = createFacade(() => Promise.reject(new Error('hook failed')));
    await error.facade.onInit();
    error.authorizedData$.next({
      flags: {
        'webphone.runtime_version': 'v2',
      },
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(reloadAllClients).toHaveBeenCalledTimes(1);

    reloadAllClients.mockClear();
    const veto = createFacade(() => false);
    await veto.facade.onInit();
    veto.authorizedData$.next({
      flags: {
        'webphone.runtime_version': 'v2',
      },
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(reloadAllClients).not.toHaveBeenCalled();
  });

  it.each(['v2'] as const)(
    'exposes feature commands for %s while preserving the V1 boundary',
    (version) => {
      const v1 = createFacadeTestBed([
        {
          provide: 'WebphoneFacadeOptions',
          useValue: { runtimeVersion: 'v1' },
        },
      ]).instance as unknown as WebphoneLike;
      const v2 = createFacadeTestBed([
        {
          provide: 'WebphoneFacadeOptions',
          useValue: {
            runtimeVersion: version,
            runtimeLoaders: { [version]: () => ({}) },
          },
        },
      ]).instance as unknown as WebphoneLike;

      expect(v1.parkToLocation).toBeUndefined();
      expect(v1.pickGroupCall).toBeUndefined();
      expect(v2.parkToLocation).toEqual(expect.any(Function));
      expect(v2.pickGroupCall).toEqual(expect.any(Function));
    },
  );

  it('creates a new opaque epoch for each authentication boundary', () => {
    expect(createAuthEpoch()).not.toBe(createAuthEpoch());
  });

  it('keeps one runtime and one event registration across reset/init', async () => {
    const handlers = new Set<(...args: never[]) => void>();
    const snapshots: Array<readonly WebphoneNormalizedSession[]> = [];
    const runtime = {
      ready: true,
      sessions: [session],
      sessions$: of([session]),
      onCallStart: (handler: (...args: never[]) => void) => {
        handlers.add(handler);
        return () => handlers.delete(handler);
      },
      disconnect: vi.fn().mockResolvedValue(undefined),
    } as unknown as WebphoneLike;
    const loadV2 = vi.fn().mockReturnValue(runtime);
    const facade = createFacadeTestBed([
      {
        provide: 'WebphoneFacadeOptions',
        useValue: { runtimeVersion: 'v2', loadV2 },
      },
    ]).instance as unknown as WebphoneLike & {
      onInit(): Promise<void>;
      onReset(): Promise<void>;
      status: ModuleStatus;
    };
    const handler = vi.fn();
    const snapshotSubscription = facade.sessions$.subscribe((value) =>
      snapshots.push(value),
    );
    const unsubscribe = facade.onCallStart(handler);

    await facade.onInit();
    facade.status = ModuleStatus.Ready;
    expect(facade.ready).toBe(true);
    const lateHandler = vi.fn();
    const unsubscribeLate = facade.onCallStart(lateHandler);
    handlers.forEach((registeredHandler) => registeredHandler());
    expect(lateHandler).toHaveBeenCalledOnce();
    unsubscribeLate();
    expect(handlers.size).toBe(1);
    handler.mockClear();
    await facade.onReset();
    await facade.onInit();

    expect(facade.isFacade).toBe(true);
    expect(facade.runtimeVersion).toBe('v2');
    expect(facade.getRuntime()).toBe(runtime);
    expect(loadV2).toHaveBeenCalled();
    expect(snapshots[snapshots.length - 1]).toEqual([session]);
    expect(handlers.size).toBe(1);
    handlers.forEach((registeredHandler) => registeredHandler());
    expect(handler).toHaveBeenCalledTimes(1);

    unsubscribe();
    snapshotSubscription.unsubscribe();
    expect(handlers.size).toBe(0);
  });

  it('rejects stale commands and stale async completion after reset', async () => {
    let resolveCall!: (value: { id: string }) => void;
    const runtime = {
      sessions: [],
      sessions$: of([]),
      makeCall: vi.fn().mockImplementation(
        () =>
          new Promise<{ id: string }>((resolve) => {
            resolveCall = resolve;
          }),
      ),
      disconnect: vi.fn().mockResolvedValue(undefined),
    } as unknown as WebphoneLike;
    const facade = createFacadeTestBed([
      {
        provide: 'WebphoneFacadeOptions',
        useValue: {
          runtimeVersion: 'v2',
          runtimeLoaders: { v2: () => runtime },
        },
      },
    ]).instance as unknown as WebphoneLike & {
      onInit(): Promise<void>;
      status: ModuleStatus;
      onReset(): Promise<void>;
    };

    await facade.onInit();
    const staleMakeCall = facade.makeCall;
    await facade.onReset();
    await expect(staleMakeCall({} as never)).rejects.toThrow('stale');
    expect(runtime.makeCall).not.toHaveBeenCalled();

    await facade.onInit();
    const pendingCall = facade.makeCall({} as never);
    await facade.onReset();
    resolveCall({ id: 'stale' });
    await expect(pendingCall).rejects.toThrow('stale');
  });

  it('rejects stale command envelopes at the authoritative receiver', async () => {
    const runtime = {
      sessions: [],
      sessions$: of([]),
      hangup: vi.fn().mockResolvedValue(undefined),
      disconnect: vi.fn().mockResolvedValue(undefined),
    } as unknown as WebphoneLike;
    const facade = createFacadeTestBed([
      {
        provide: 'WebphoneFacadeOptions',
        useValue: {
          runtimeVersion: 'v2',
          runtimeLoaders: { v2: () => runtime },
        },
      },
    ]).instance as unknown as WebphoneLike & {
      _authEpoch: string;
      _executeRuntimeCommand(
        property: string,
        request: { authEpoch: string; args: unknown[] },
      ): Promise<unknown>;
      onInit(): Promise<void>;
      onReset(): Promise<void>;
    };

    await facade.onInit();
    const staleAuthEpoch = facade._authEpoch;
    await facade.onReset();
    await facade.onInit();

    await expect(
      facade._executeRuntimeCommand('hangup', {
        authEpoch: staleAuthEpoch,
        args: ['stale-call'],
      }),
    ).rejects.toThrow('stale');
    expect(runtime.hangup).not.toHaveBeenCalled();
  });

  it('waits for the selected runtime module to initialize', async () => {
    const ready$ = new BehaviorSubject(false);
    const runtime = {
      ready: false,
      ready$,
      sessions: [],
      sessions$: of([]),
      connect: vi.fn().mockResolvedValue(undefined),
      disconnect: vi.fn().mockResolvedValue(undefined),
    } as unknown as WebphoneLike;
    const facade = createFacadeTestBed([
      {
        provide: 'WebphoneFacadeOptions',
        useValue: {
          runtimeVersion: 'v2',
          runtimeLoaders: { v2: () => runtime },
        },
      },
    ]).instance as unknown as WebphoneLike & {
      onInit(): Promise<void>;
    };

    const initialize = facade.onInit();
    await Promise.resolve();
    expect(facade.ready).toBe(false);

    (runtime as unknown as { ready: boolean }).ready = true;
    ready$.next(true);
    await initialize;

    facade.status = ModuleStatus.Ready;
    expect(facade.ready).toBe(true);
  });

  it('keeps V2 compatibility methods available when a runtime omits them', async () => {
    const runtime = {
      sessions: [],
      sessions$: of([]),
    } as unknown as WebphoneLike;
    const facade = createFacadeTestBed([
      {
        provide: 'WebphoneFacadeOptions',
        useValue: {
          runtimeVersion: 'v2',
          runtimeLoaders: { v2: () => runtime },
        },
      },
    ]).instance as unknown as WebphoneLike & {
      onInit(): Promise<void>;
      switchWebphoneInstance(): Promise<boolean>;
      useWebphoneMainTab(): void;
    };

    await facade.onInit();

    expect(await facade.switchWebphoneInstance()).toBe(false);
    expect(facade.useWebphoneMainTab()).toBeUndefined();
  });

  it('fences legacy runtime methods and their pending results on logout', async () => {
    const pendingSwitch = Promise.withResolvers<boolean>();
    const runtime = {
      sessions$: of([]),
      disconnect: vi.fn().mockResolvedValue(undefined),
      useWebphoneMainTab: vi.fn(),
      switchWebphoneInstance: vi
        .fn()
        .mockResolvedValueOnce(true)
        .mockReturnValueOnce(pendingSwitch.promise),
    };
    const facade = createFacadeTestBed([
      {
        provide: 'WebphoneFacadeOptions',
        useValue: {
          runtimeVersion: 'v2',
          runtimeLoaders: { v2: () => runtime },
        },
      },
    ]).instance as WebphoneFacade &
      Pick<WebphoneLike, 'useWebphoneMainTab' | 'switchWebphoneInstance'>;

    try {
      await facade.onInit();
      expect(facade.useWebphoneMainTab!()).toBeUndefined();
      expect(runtime.useWebphoneMainTab.mock.contexts).toEqual([runtime]);
      const switchInstance = facade.switchWebphoneInstance!;
      await expect(switchInstance()).resolves.toBe(true);

      const result = switchInstance();
      await facade.onReset();
      pendingSwitch.resolve(true);
      await expect(result).rejects.toThrow(
        'Webphone authentication epoch is stale',
      );
      await expect(switchInstance()).rejects.toThrow(
        'Webphone authentication epoch is stale',
      );
      expect(runtime.switchWebphoneInstance).toHaveBeenCalledTimes(2);
    } finally {
      pendingSwitch.resolve(false);
      await facade.onReset();
    }
  });

  it('logs a late client load failure and accepts a later client update', async () => {
    const connectedClients$ = new BehaviorSubject({ owners: [] as unknown[] });
    const runtime = {
      ready: true,
      sessions$: of([]),
      disconnect: vi.fn().mockResolvedValue(undefined),
    };
    const facade = createFacadeTestBed([
      {
        provide: 'WebphoneFacadeOptions',
        useValue: {
          runtimeVersion: 'v2',
          runtimeLoaders: { v2: () => runtime },
        },
      },
    ]).instance;
    (getRef(facade).modules as { PortManager?: PortManager }).PortManager = {
      shared: true,
      isServer: true,
      isClient: false,
      isWorkerMode: false,
      getRoleStateStreams: () => ({ roleState$: connectedClients$ }),
    } as unknown as PortManager;
    const failure = new Error('Client runtime unavailable');
    const failureLogged = Promise.withResolvers<void>();
    const retryStarted = Promise.withResolvers<void>();
    const loadClients = vi
      .spyOn(facade, '_loadRuntimeOnConnectedClients')
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(failure)
      .mockImplementationOnce(async () => retryStarted.resolve())
      .mockResolvedValue(undefined);
    const log = vi
      .spyOn(facade['logger'], 'error')
      .mockImplementation(() => failureLogged.resolve());
    try {
      await facade.onInit();
      expect(facade.getRuntime()).toBe(runtime);
      connectedClients$.next({ owners: [{ clientId: 'late-client' }] });
      await failureLogged.promise;
      expect(log).toHaveBeenCalledWith(
        'Webphone runtime late-client load failed',
        expect.objectContaining({
          errorName: 'Error',
          runtimeVersion: 'v2',
        }),
      );
      expect(facade.getRuntime()).toBe(runtime);

      connectedClients$.next({ owners: [{ clientId: 'next-client' }] });
      await retryStarted.promise;
      expect(loadClients).toHaveBeenCalledTimes(3);
      await facade.onReset();
      expect(connectedClients$.observed).toBe(false);
      connectedClients$.next({ owners: [{ clientId: 'after-reset' }] });
      expect(loadClients).toHaveBeenCalledTimes(3);
    } finally {
      await facade.onReset();
      connectedClients$.complete();
      loadClients.mockRestore();
      log.mockRestore();
    }
  });

  it('holds an authoritative runtime state request until runtime selection', async () => {
    const runtime = {
      sessions$: of([]),
      disconnect: vi.fn().mockResolvedValue(undefined),
    };
    const facade = createFacadeTestBed([
      { provide: PortDetector, useValue: { isClient: false } },
      {
        provide: 'WebphoneFacadeOptions',
        useValue: {
          runtimeVersion: 'v2',
          runtimeLoaders: { v2: () => runtime },
        },
      },
    ]).instance;
    const receiveState = vi.fn();
    const state = facade._getAuthoritativeRuntimeState().then(receiveState);

    try {
      await Promise.resolve();
      expect(receiveState).not.toHaveBeenCalled();
      await facade.onInit();
      await state;
      expect(receiveState).toHaveBeenCalledExactlyOnceWith({
        runtimeVersion: 'v2',
        authEpoch: expect.any(String),
        runtimeLoaded: false,
      });
      await expect(
        facade._getAuthoritativeRuntimeState(),
      ).resolves.toMatchObject({ runtimeLoaded: true });
    } finally {
      await facade.onReset();
    }
  });
});

describe.each(['v1', 'v2'] as const)(
  '%s client runtime hydration',
  (version) => {
    const createClient = (runtimeLoaded = true) => {
      const runtime = {
        ready: true,
        connectionStatus: 'connected',
        isUnavailable: false,
        sessions: [],
        sessions$: of([]),
        disconnect: vi.fn().mockResolvedValue(undefined),
      } as unknown as WebphoneLike;
      const loader = vi.fn().mockResolvedValue(runtime);
      const syncFullState = vi.fn().mockResolvedValue(undefined);
      const facade = createFacadeTestBed([
        {
          provide: 'WebphoneFacadeOptions',
          useValue: {
            runtimeVersion: version,
            runtimeLoaders: { [version]: loader },
          },
        },
      ]).instance as unknown as WebphoneFacade & {
        _getAuthoritativeRuntimeState: Mock;
      };
      (getRef(facade).modules as { PortManager?: PortManager }).PortManager = {
        shared: true,
        isServer: false,
        isClient: true,
        portDetector: { syncFullState },
      } as unknown as PortManager;
      facade.status = ModuleStatus.Ready;
      facade._getAuthoritativeRuntimeState = vi.fn().mockResolvedValue({
        runtimeVersion: version,
        authEpoch: 'worker-auth-epoch',
        runtimeLoaded,
      });
      return { facade, runtime, loader, syncFullState };
    };

    it('waits for one shared snapshot before readiness and preserves an initialized runtime', async () => {
      const { facade, runtime, loader, syncFullState } = createClient();
      let finish!: () => void;
      syncFullState.mockReturnValue(
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
      );
      const first = facade.onInit();
      const concurrent = facade.onInit();
      await vi.waitFor(() => expect(syncFullState).toHaveBeenCalledTimes(1));
      expect(syncFullState).toHaveBeenCalledWith({ forceSync: true });
      expect(facade.ready).toBe(false);
      finish();
      await Promise.all([first, concurrent]);
      expect(facade.ready).toBe(true);
      expect(facade.connected).toBe(true);
      expect(facade.getRuntime()).toBe(runtime);
      await facade.onInit();
      expect(loader).toHaveBeenCalledTimes(1);
      expect(syncFullState).toHaveBeenCalledTimes(1);
      expect(runtime.disconnect).not.toHaveBeenCalled();
    });

    it('does not request runtime state before the worker has installed its reducer', async () => {
      const { facade, syncFullState } = createClient(false);
      await facade.onInit();
      expect(facade.ready).toBe(true);
      expect(syncFullState).not.toHaveBeenCalled();
    });

    it('does not activate an obsolete snapshot after authentication reset', async () => {
      const { facade, syncFullState } = createClient();
      let finish!: () => void;
      syncFullState.mockReturnValue(
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
      );
      const initializing = facade.onInit().catch((error: unknown) => error);
      await vi.waitFor(() => expect(syncFullState).toHaveBeenCalledTimes(1));
      await facade.onReset();
      finish();
      expect(await initializing).toMatchObject({
        message: 'Webphone authentication epoch is stale',
      });
      expect(facade.ready).toBe(false);
    });

    it('rejects a stale authoritative response before loading a runtime', async () => {
      const { facade, loader, syncFullState } = createClient();
      let respond!: (value: unknown) => void;
      facade._getAuthoritativeRuntimeState.mockReturnValue(
        new Promise((resolve) => {
          respond = resolve;
        }),
      );
      const initializing = facade.onInit().catch((error: unknown) => error);
      await facade.onReset();
      respond({
        runtimeVersion: version,
        authEpoch: 'obsolete-worker-epoch',
        runtimeLoaded: true,
      });
      expect(await initializing).toMatchObject({
        message: 'Webphone authentication epoch is stale',
      });
      expect(loader).not.toHaveBeenCalled();
      expect(syncFullState).not.toHaveBeenCalled();
      expect(facade.ready).toBe(false);
    });

    it('does not activate after reset while concrete runtime readiness is pending', async () => {
      const { facade, runtime } = createClient();
      const ready$ = new BehaviorSubject(false);
      Object.assign(runtime, { ready: false, ready$ });
      const waiting = vi.spyOn(
        facade as unknown as { _waitForRuntimeModule(): Promise<void> },
        '_waitForRuntimeModule',
      );
      const initializing = facade.onInit().catch((error: unknown) => error);
      await vi.waitFor(() => expect(waiting).toHaveBeenCalledTimes(1));
      await facade.onReset();
      Object.assign(runtime, { ready: true });
      ready$.next(true);
      expect(await initializing).toMatchObject({
        message: 'Webphone authentication epoch is stale',
      });
      expect(facade.ready).toBe(false);
      ready$.complete();
    });

    it('surfaces snapshot failure and retries without loading a second runtime', async () => {
      const { facade, runtime, loader, syncFullState } = createClient();
      syncFullState.mockRejectedValueOnce(new Error('snapshot failed'));
      await expect(facade.onInit()).rejects.toThrow('snapshot failed');
      expect(facade.ready).toBe(false);
      await facade.onInit();
      expect(facade.ready).toBe(true);
      expect(facade.getRuntime()).toBe(runtime);
      expect(loader).toHaveBeenCalledTimes(1);
      expect(syncFullState).toHaveBeenCalledTimes(2);
    });
  },
);
