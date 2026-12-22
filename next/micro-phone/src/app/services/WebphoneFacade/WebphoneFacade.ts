import {
  ClientInteraction,
  action,
  fromWatchValue,
  delegate,
  delegateRole,
  getRef,
  injectable,
  load,
  optional,
  RcModule,
  state,
  systemRoles,
  userStorage,
  StoragePlugin,
  Initiator,
  type PortManager,
} from '@ringcentral-integration/next-core';
import {
  BehaviorSubject,
  filter,
  firstValueFrom,
  Observable,
  skip,
  Subject,
  Subscription,
} from 'rxjs';

import type {
  WebphoneCommandError,
  WebphoneConnectionStatus,
  WebphoneLike,
  WebphoneCallEvent,
  WebphoneNormalizedSession,
  WebphoneRecoveryEvent,
} from '../Webphone/WebphoneApi.interface';
import { webphoneMediaOwnerRole } from '../WebphoneMedia';

export type WebphoneRuntimeVersion = 'v1' | 'v2';

/** Provisional runtime values shared by FFS and explicit assignment changes. */
export const isWebphoneRuntimeVersion = (
  value: unknown,
): value is WebphoneRuntimeVersion => value === 'v1' || value === 'v2';

export type WebphoneRuntimeLoader = () => WebphoneLike | Promise<WebphoneLike>;

const webphoneConnectionStatuses = new Set<WebphoneConnectionStatus>([
  'connecting',
  'connected',
  'reconnecting',
  'disconnecting',
  'disconnected',
  'connectFailed',
  'connectError',
  'inactiveDisconnecting',
  'inactive',
]);

export const normalizeWebphoneConnectionStatus = (
  status: unknown,
): WebphoneConnectionStatus => {
  const normalized =
    typeof status === 'string'
      ? status.replace(/^connectionStatus-/, '')
      : 'disconnected';
  return webphoneConnectionStatuses.has(normalized as WebphoneConnectionStatus)
    ? (normalized as WebphoneConnectionStatus)
    : 'disconnected';
};

/** Feature flag that assigns the Webphone runtime version. */
export const WEBPHONE_RUNTIME_VERSION_FLAG = 'webphone.runtime_version';

export interface WebphoneFacadeOptions {
  /** Local development/default selector before an FFS result is available. */
  readonly runtimeVersion?: WebphoneRuntimeVersion;
  /** Disable when the default follows the current host. Assignments still persist. */
  readonly persistDefaultRuntimeVersion?: boolean;
  /** Whether the current host can run an assigned runtime. */
  readonly isRuntimeSupported?: (runtime: WebphoneRuntimeVersion) => boolean;
  /** Loads only the selected implementation, including its SDK assets. */
  readonly runtimeLoaders?: Partial<
    Readonly<Record<WebphoneRuntimeVersion, WebphoneRuntimeLoader>>
  >;
  /** @deprecated Use runtimeLoaders.v2. */
  readonly loadV2?: WebphoneRuntimeLoader;
  /** Restart all app instances after a changed assignment when idle. */
  readonly forceRestartOnRuntimeChange?: boolean;
  /** Runs before the existing global app restart; false vetoes restart. */
  readonly onAppRestart?: () => boolean | Promise<boolean>;
}

const webphoneCommandErrorCodes = new Set<WebphoneCommandError['code']>([
  'deadlineExceeded',
  'mediaOwnerUnavailable',
  'missingSession',
  'outcomeUnknown',
  'terminalSession',
  'unsupported',
  'unknown',
]);

export const normalizeWebphoneCommandError = (error: unknown) => {
  if (!(error instanceof Error) || error.name !== 'WebphoneCommandError') {
    return error;
  }
  const commandError = error as Error & {
    code?: WebphoneCommandError['code'];
    operation?: string;
    callId?: string;
    details?: WebphoneCommandError['details'];
  };
  const details = commandError.details;
  if (
    !details ||
    !webphoneCommandErrorCodes.has(details.code) ||
    typeof details.operation !== 'string' ||
    (details.callId !== undefined && typeof details.callId !== 'string')
  ) {
    return error;
  }
  commandError.code = details.code;
  commandError.operation = details.operation;
  if (details.callId !== undefined) commandError.callId = details.callId;
  return commandError;
};

const eventMethods = [
  'onCallInit',
  'onCallRing',
  'onCallStart',
  'onBeforeCallEnd',
  'onCallEnd',
  'onCallHold',
  'onBeforeCallResume',
  'onCallResume',
  'onWebphoneRegistered',
  'onWebphoneUnregistered',
] as const;

type EventMethod = (typeof eventMethods)[number];
type EventHandler = (...args: never[]) => void;
type EventRegistration = {
  handler: EventHandler;
  unsubscribe?: () => void;
};

type WebphoneCommandRequest = {
  authEpoch: string;
  args: unknown[];
};

const v2FeatureCommandMethods = new Set<string>([
  'parkToLocation',
  'pickParkLocation',
  'pickGroupCall',
  'pickCallQueueCall',
]);

const commandMethods = new Set<string>([
  'connect',
  'disconnect',
  'makeCall',
  'answer',
  'reject',
  'resume',
  'forward',
  'mute',
  'unmute',
  'hold',
  'unhold',
  'startRecord',
  'stopRecord',
  'park',
  'transfer',
  'startWarmTransfer',
  'completeWarmTransfer',
  'flip',
  'sendDTMF',
  'hangup',
  'toVoiceMail',
  'replyWithMessage',
  'switchCall',
  'pickupInboundCall',
  'updateSessionMatchedContact',
  'changeInputDevice',
  'changeOutputDevice',
  'ensureMediaOwner',
  'toggleMinimized',
  'setIncomingAudioIntoStorage',
  'loadClientAudio',
  'setRingtone',
]);

const mediaStartingCommandMethods = new Set<string>([
  'makeCall',
  'answer',
  'startWarmTransfer',
  'switchCall',
  'pickupInboundCall',
  'pickParkLocation',
  'pickGroupCall',
  'pickCallQueueCall',
]);

const errorHandlerIndexes: Readonly<Record<string, number>> = {
  mute: 1,
  hold: 1,
  unhold: 1,
  stopRecord: 1,
  hangup: 1,
};

type RuntimeCommandErrorHandler = (error: unknown) => void | Promise<void>;

const getRuntimeCommandPayload = (
  property: string,
  args: unknown[],
  canReturnErrors: boolean,
) => {
  const index = errorHandlerIndexes[property];
  const handler =
    canReturnErrors && index !== undefined ? args[index] : undefined;
  if (typeof handler !== 'function') return { args };
  return {
    args: args.slice(0, index),
    errorHandler: handler as RuntimeCommandErrorHandler,
  };
};

const defaultValues: Record<string, unknown> = {
  connectionStatus: 'disconnected',
  connectRetryCounts: 0,
  realtimeRecoveryRetryCounts: 0,
  errorCode: null,
  statusCode: null,
  device: null,
  enabled: false,
  connecting: false,
  reconnecting: false,
  connected: false,
  disconnected: true,
  disconnecting: false,
  inactive: false,
  inactiveDisconnecting: false,
  connectFailed: false,
  connectError: false,
  isUnavailable: true,
  activeSessionId: null,
  ringSessionId: null,
  activeSession: null,
  ringSession: null,
  hasCallSessions: false,
  ringingCallOnView: null,
  isOnTransfer: false,
};

export const createAuthEpoch = (): string =>
  globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;

const getRuntimeLoader = (
  options: WebphoneFacadeOptions | undefined,
  version: WebphoneRuntimeVersion,
) =>
  options?.runtimeLoaders?.[version] ??
  (version === 'v2' ? options?.loadV2 : undefined);

export const selectRuntimeVersion = (
  options?: WebphoneFacadeOptions,
  persistedRuntimeVersion?: WebphoneRuntimeVersion | null,
): WebphoneRuntimeVersion => {
  if (
    isWebphoneRuntimeVersion(persistedRuntimeVersion) &&
    options?.isRuntimeSupported?.(persistedRuntimeVersion) !== false &&
    (persistedRuntimeVersion === 'v1' ||
      getRuntimeLoader(options, persistedRuntimeVersion))
  ) {
    return persistedRuntimeVersion;
  }
  return options?.runtimeVersion ?? 'v1';
};

/**
 * Optional feature flag source for the runtime assignment, registered as
 * `FeatureFlagService` by the host app. Without it the facade keeps its
 * configured runtime.
 */
export interface WebphoneFeatureFlagSource {
  readonly authorizedDataReady$: Observable<unknown>;
}

export const getFfsRuntimeVersion = (
  flags: unknown,
): WebphoneRuntimeVersion | undefined => {
  if (!flags || typeof flags !== 'object') return undefined;
  if (!(WEBPHONE_RUNTIME_VERSION_FLAG in flags)) return undefined;
  const value = (flags as Record<string, unknown>)[
    WEBPHONE_RUNTIME_VERSION_FLAG
  ];
  return isWebphoneRuntimeVersion(value) ? value : undefined;
};

const getErrorLogContext = (error: unknown) => ({
  errorName: error instanceof Error ? error.name : typeof error,
});

/** Stable DI surface. Runtime implementation loads once per authoritative runtime. */
@injectable({
  name: 'WebphoneFacade',
})
export class WebphoneFacade extends RcModule {
  readonly isFacade = true;

  @state
  runtimeVersion: WebphoneRuntimeVersion;

  @state
  connectionStatus: WebphoneConnectionStatus = 'disconnected';

  @userStorage
  @state
  private _persistedRuntimeVersion: WebphoneRuntimeVersion | null = null;

  private _runtimeReady = false;

  @state
  private _runtimeIsUnavailable = true;

  private _runtime?: WebphoneLike;

  private _authEpoch = createAuthEpoch();

  private _authoritativeAuthEpoch?: string;

  private _acceptingCommands = false;

  private _runtimeInitialized = false;

  private _runtimeSelectionInitialized = false;

  private readonly _runtimeSelectionReadySubject = new BehaviorSubject(false);

  private _runtimeLoadPromise?: Promise<void>;

  private _runtimeHydrationPromise?: Promise<void>;

  private _runtimeSubscription?: Subscription;

  private _connectedClientsSubscription?: Subscription;

  private _featureFlagSubscription?: Subscription;

  private _restartPending = false;

  private _restartInFlight = false;

  private readonly _eventRegistrations = new Map<
    EventMethod,
    Set<EventRegistration>
  >();

  private readonly _runtimeReadySubject = new BehaviorSubject(false);

  private readonly _sessionsSubject = new BehaviorSubject<
    readonly WebphoneNormalizedSession[]
  >([]);

  private readonly _callEventsSubject = new Subject<WebphoneCallEvent>();

  private readonly _recoveryEventsSubject =
    new Subject<WebphoneRecoveryEvent>();

  private readonly _inviteSubject = new Subject<WebphoneNormalizedSession>();

  private readonly _ignoreSubject = new Subject<string>();

  readonly sessions$ = this._sessionsSubject.asObservable();

  readonly callEvents$ = this._callEventsSubject.asObservable();

  readonly recoveryEvents$ = this._recoveryEventsSubject.asObservable();

  readonly invite$ = this._inviteSubject.asObservable();

  readonly ignore$ = this._ignoreSubject.asObservable();

  readonly runtimeReady$ = this._runtimeReadySubject.asObservable();

  override get ready() {
    return super.ready && this._runtimeReady;
  }

  constructor(
    @optional('FeatureFlagService')
    private _featureFlagService: WebphoneFeatureFlagSource | undefined,
    private _initiator: Initiator,
    private _storage: StoragePlugin,
    private _clientInteraction: ClientInteraction,
    @optional('WebphoneFacadeOptions') private _options?: WebphoneFacadeOptions,
  ) {
    super();
    this._storage.enable(this);
    this.runtimeVersion = selectRuntimeVersion(_options);

    return new Proxy(this, {
      get: (target, property, receiver) => {
        if (Reflect.has(target, property)) {
          return Reflect.get(target, property, receiver);
        }
        return target._getRuntimeValue(property);
      },
    });
  }

  override async onInit() {
    const initializationEpoch = this._authEpoch;
    const portManager = getRef(this).modules?.PortManager;
    const isSharedClient = !!portManager?.shared && portManager.isClient;
    this._initializeRuntimeSelection();
    this.logger.info('Webphone facade initializing', {
      runtimeVersion: this.runtimeVersion,
    });
    if (portManager?.shared && portManager.isServer) {
      const connectedClients$ = portManager.getRoleStateStreams(
        systemRoles.connectedClients.role,
      ).roleState$;
      if (portManager.isWorkerMode) {
        await firstValueFrom(
          connectedClients$.pipe(filter(({ owners }) => owners.length > 0)),
        );
      }
      this._connectedClientsSubscription = connectedClients$
        .pipe(
          skip(1),
          filter(({ owners }) => owners.length > 0),
        )
        .subscribe(() => {
          void this._loadRuntimeOnConnectedClients(
            this.runtimeVersion,
            this._authEpoch,
            !!this._runtime,
          ).catch((error) => {
            this.logger.error('Webphone runtime late-client load failed', {
              ...getErrorLogContext(error),
              runtimeVersion: this.runtimeVersion,
            });
          });
        });
      await this._loadRuntimeOnConnectedClients(
        this.runtimeVersion,
        this._authEpoch,
        !!this._runtime,
      );
    }
    let authoritativeRuntimeLoaded = false;
    if (isSharedClient) {
      const { runtimeVersion, authEpoch, runtimeLoaded } =
        await this._getAuthoritativeRuntimeState();
      if (initializationEpoch !== this._authEpoch)
        throw new Error('Webphone authentication epoch is stale');
      this._adoptRuntimeVersion(runtimeVersion);
      this._authoritativeAuthEpoch = authEpoch;
      authoritativeRuntimeLoaded = runtimeLoaded;
    }
    await this._loadRuntimeAndHydrate(
      authoritativeRuntimeLoaded,
      isSharedClient ? this._authoritativeAuthEpoch : undefined,
    );
    await this._waitForRuntimeModule();
    if (initializationEpoch !== this._authEpoch)
      throw new Error('Webphone authentication epoch is stale');
    this._activateRuntime();
    this.logger.info('Webphone facade ready', {
      runtimeVersion: this.runtimeVersion,
    });
  }

  @delegateRole(systemRoles.connectedClients)
  async _loadRuntimeOnConnectedClients(
    runtimeVersion: WebphoneRuntimeVersion,
    authEpoch: string,
    authoritativeRuntimeLoaded = false,
  ) {
    // Let the client's own initialization report its configuration error.
    if (this._options?.isRuntimeSupported?.(runtimeVersion) === false) return;
    const initializationEpoch = this._authEpoch;
    this._adoptRuntimeVersion(runtimeVersion);
    this._authoritativeAuthEpoch = authEpoch;
    await this._loadRuntimeAndHydrate(authoritativeRuntimeLoaded, authEpoch);
    if (
      initializationEpoch !== this._authEpoch ||
      authEpoch !== this._authoritativeAuthEpoch
    )
      throw new Error('Webphone authentication epoch is stale');
    this._activateRuntime();
  }

  @delegate('server')
  async _getAuthoritativeRuntimeState() {
    if (!this._runtimeSelectionInitialized) {
      await firstValueFrom(
        this._runtimeSelectionReadySubject.pipe(filter(Boolean)),
      );
    }
    return {
      runtimeVersion: this.runtimeVersion,
      authEpoch: this._authEpoch,
      runtimeLoaded: !!this._runtime,
    };
  }

  private _activateRuntime() {
    if (this._runtimeReady) return;
    this._acceptingCommands = true;
    this._runtimeReady = true;
    this._subscribeRuntimeState();
    this._runtimeReadySubject.next(true);
    this._runtimeInitialized = true;
    this.logger.info('Webphone facade runtime activated', {
      runtimeVersion: this.runtimeVersion,
    });
  }

  override async onReset() {
    this.logger.info('Webphone facade resetting', {
      runtimeVersion: this.runtimeVersion,
    });
    this._acceptingCommands = false;
    this._authEpoch = createAuthEpoch();
    this._authoritativeAuthEpoch = undefined;
    this._runtimeHydrationPromise = undefined;
    this._runtimeSubscription?.unsubscribe();
    this._runtimeSubscription = undefined;
    this._connectedClientsSubscription?.unsubscribe();
    this._connectedClientsSubscription = undefined;
    this._featureFlagSubscription?.unsubscribe();
    this._featureFlagSubscription = undefined;
    this._restartPending = false;
    await this._runtime?.disconnect().catch(() => undefined);
    this._sessionsSubject.next([]);
    this._runtimeReady = false;
    this._runtimeReadySubject.next(false);
  }

  get connected() {
    return this.connectionStatus === 'connected';
  }

  get connecting() {
    return this.connectionStatus === 'connecting';
  }

  get disconnected() {
    return this.connectionStatus === 'disconnected';
  }

  get disconnecting() {
    return this.connectionStatus === 'disconnecting';
  }

  get reconnecting() {
    return this.connectionStatus === 'reconnecting';
  }

  get inactive() {
    return this.connectionStatus === 'inactive';
  }

  get inactiveDisconnecting() {
    return this.connectionStatus === 'inactiveDisconnecting';
  }

  get connectFailed() {
    return this.connectionStatus === 'connectFailed';
  }

  get connectError() {
    return this.connectionStatus === 'connectError';
  }

  get isUnavailable() {
    return this._runtimeIsUnavailable;
  }

  /** Test-only access to the selected concrete runtime. */
  getRuntime() {
    if (!this._runtime) {
      throw new Error('Webphone runtime is not ready');
    }
    return this._runtime;
  }

  private _loadRuntime() {
    this._runtimeLoadPromise ??= this._loadRuntimeOnce();
    return this._runtimeLoadPromise;
  }

  private async _loadRuntimeAndHydrate(
    authoritativeRuntimeLoaded: boolean,
    authoritativeAuthEpoch?: string,
  ) {
    const epoch = this._authEpoch;
    const checkEpoch = () => {
      if (
        epoch !== this._authEpoch ||
        (authoritativeAuthEpoch &&
          authoritativeAuthEpoch !== this._authoritativeAuthEpoch)
      ) {
        throw new Error('Webphone authentication epoch is stale');
      }
    };
    await this._loadRuntime();
    checkEpoch();
    const portManager = getRef(this).modules?.PortManager;
    if (this._runtimeHydrationPromise) {
      await this._runtimeHydrationPromise;
    } else if (
      authoritativeRuntimeLoaded &&
      portManager?.shared &&
      portManager.isClient &&
      !this._runtimeInitialized
    ) {
      // A late reducer starts with defaults; the worker may have no new action
      // to resend its existing ready/connected state. Initial startup must keep
      // loading clients before the worker's runtime reducer exists.
      const pending = portManager.portDetector.syncFullState({
        forceSync: true,
      });
      this._runtimeHydrationPromise = pending;
      try {
        await pending;
      } finally {
        if (this._runtimeHydrationPromise === pending)
          this._runtimeHydrationPromise = undefined;
      }
    }
    checkEpoch();
  }

  private async _loadRuntimeOnce() {
    this.logger.info('Webphone facade loading runtime', {
      runtimeVersion: this.runtimeVersion,
    });
    let runtime: WebphoneLike | undefined;
    const loader = getRuntimeLoader(this._options, this.runtimeVersion);
    if (loader) {
      runtime = await loader();
    } else if (this.runtimeVersion === 'v1') {
      const { Webphone: WebphoneV1 } = await import('../Webphone');
      if (!getRef(this).container?.got('WebphoneV1')) {
        await load(this, [{ provide: 'WebphoneV1', useClass: WebphoneV1 }]);
      }
      runtime = getRef(this).container?.got('WebphoneV1') as
        | WebphoneLike
        | undefined;
    } else {
      throw new Error(
        `Webphone ${this.runtimeVersion === 'v2' ? 'V2' : this.runtimeVersion} runtime loader is not configured`,
      );
    }

    if (!runtime) {
      throw new Error(`Webphone ${this.runtimeVersion} runtime did not load`);
    }

    this._runtime = runtime;
    this._attachEventHandlers(runtime);
    this.logger.info('Webphone facade runtime loaded', {
      runtimeVersion: this.runtimeVersion,
    });
  }

  private async _waitForRuntimeModule() {
    const runtime = this._runtime;
    if (!runtime || runtime.ready !== false) return;

    const ready$ = (runtime as WebphoneLike & { ready$?: Observable<unknown> })
      .ready$;
    if (!ready$) {
      throw new Error('Webphone runtime does not expose module readiness');
    }
    this.logger.debug('Webphone facade waiting for runtime readiness', {
      runtimeVersion: this.runtimeVersion,
    });
    await firstValueFrom(ready$.pipe(filter(() => runtime.ready)));
  }

  private _subscribeRuntimeState() {
    if (!this._runtime || this._runtimeSubscription) return;

    const runtime = this._runtime;
    const authEpoch = this._authEpoch;
    const portManager = getRef(this).modules?.PortManager;
    const subscriptions = new Subscription();
    if (runtime instanceof RcModule) {
      subscriptions.add(
        fromWatchValue(
          runtime,
          () => [runtime.connectionStatus, runtime.isUnavailable] as const,
          { multiple: true },
        ).subscribe(([connectionStatus, isUnavailable]) => {
          this._setRuntimeConnectionState(
            normalizeWebphoneConnectionStatus(connectionStatus),
            isUnavailable ?? true,
          );
        }),
      );
    } else {
      this._setRuntimeConnectionState(
        normalizeWebphoneConnectionStatus(runtime.connectionStatus),
        runtime.isUnavailable ?? true,
      );
    }
    this._subscribeRuntimeSessions(runtime, subscriptions, authEpoch);
    this._subscribeRuntimeEvents(
      runtime,
      subscriptions,
      authEpoch,
      portManager,
    );
    this._subscribeRuntimeStreams(
      runtime,
      subscriptions,
      authEpoch,
      portManager,
    );
    this._runtimeSubscription = subscriptions;
  }

  private _subscribeRuntimeSessions(
    runtime: WebphoneLike,
    subscriptions: Subscription,
    authEpoch: string | undefined,
  ) {
    const sessions$ =
      runtime.sessions$ ?? fromWatchValue(runtime, () => runtime.sessions);
    subscriptions.add(
      sessions$.subscribe((sessions) => {
        if (this._acceptingCommands && authEpoch === this._authEpoch) {
          this._sessionsSubject.next(sessions);
          void this._maybeRestartOnRuntimeChange();
        }
      }),
    );
  }

  private _subscribeRuntimeEvents(
    runtime: WebphoneLike,
    subscriptions: Subscription,
    authEpoch: string | undefined,
    portManager?: PortManager,
  ) {
    if (runtime.callEvents$) {
      subscriptions.add(
        runtime.callEvents$.subscribe((event) => {
          if (this._acceptingCommands && authEpoch === this._authEpoch) {
            this._callEventsSubject.next(event);
          }
        }),
      );
    }
    if (runtime.recoveryEvents$) {
      subscriptions.add(
        runtime.recoveryEvents$.subscribe((event) => {
          if (!this._acceptingCommands || authEpoch !== this._authEpoch) return;
          this._handleRuntimeRecoveryEvent(event, portManager);
        }),
      );
    }
  }

  private _handleRuntimeRecoveryEvent(
    event: WebphoneRecoveryEvent,
    portManager?: PortManager,
  ) {
    if (!portManager?.shared || !portManager.isServer) {
      this._recoveryEventsSubject.next(event);
      return;
    }
    void this._publishRecoveryEvent(event).catch((error) => {
      this.logger.warn('Webphone recovery event delivery failed', {
        ...getErrorLogContext(error),
      });
    });
  }

  private _subscribeRuntimeStreams(
    runtime: WebphoneLike,
    subscriptions: Subscription,
    authEpoch: string | undefined,
    portManager?: PortManager,
  ) {
    const invite$ = (runtime as unknown as { invite$?: Observable<unknown> })
      .invite$;
    if (invite$) {
      subscriptions.add(
        invite$.subscribe((session) => {
          if (this._acceptingCommands && authEpoch === this._authEpoch) {
            this._inviteSubject.next(session as WebphoneNormalizedSession);
          }
        }),
      );
    }
    if (!portManager?.shared || portManager.isServer) {
      const ignore$ = (runtime as unknown as { ignore$?: Observable<string> })
        .ignore$;
      if (ignore$) {
        subscriptions.add(
          ignore$.subscribe((sessionId) => {
            if (this._acceptingCommands && authEpoch === this._authEpoch) {
              this._ignoreSubject.next(sessionId);
            }
          }),
        );
      }
    }
  }

  @action
  private _setRuntimeVersion(runtimeVersion: WebphoneRuntimeVersion) {
    this.runtimeVersion = runtimeVersion;
  }

  @action
  private _setRuntimeConnectionState(
    connectionStatus: WebphoneConnectionStatus,
    isUnavailable: boolean,
  ) {
    this.connectionStatus = connectionStatus;
    this._runtimeIsUnavailable = isUnavailable;
  }

  @action
  private _setPersistedRuntimeVersion(
    runtimeVersion: WebphoneRuntimeVersion | null,
  ) {
    this._persistedRuntimeVersion = runtimeVersion;
  }

  private _initializeRuntimeSelection() {
    if (!this._runtimeSelectionInitialized) {
      if (!this._isAuthoritativeRuntime()) {
        this._runtimeSelectionInitialized = true;
        this._runtimeSelectionReadySubject.next(true);
        return;
      }
      const persistedRuntimeVersion = this._persistedRuntimeVersion;
      const initialRuntimeVersion = selectRuntimeVersion(
        this._options,
        persistedRuntimeVersion,
      );
      if (
        !persistedRuntimeVersion &&
        this._options?.persistDefaultRuntimeVersion !== false
      ) {
        this._setPersistedRuntimeVersion(initialRuntimeVersion);
      }
      if (this.runtimeVersion !== initialRuntimeVersion) {
        this._setRuntimeVersion(initialRuntimeVersion);
      }
      this._runtimeSelectionInitialized = true;
      this._runtimeSelectionReadySubject.next(true);
    }

    const featureFlagService = this._featureFlagService;
    if (!featureFlagService) return;

    const applyFlags = (data: unknown) => {
      if (!data || typeof data !== 'object') return;
      const runtimeVersion = getFfsRuntimeVersion(
        (data as { flags?: unknown }).flags,
      );
      if (
        runtimeVersion &&
        this._options?.isRuntimeSupported?.(runtimeVersion) !== false
      ) {
        this._applyRuntimeVersion(runtimeVersion);
      }
    };
    this._featureFlagSubscription =
      featureFlagService.authorizedDataReady$.subscribe({
        next: applyFlags,
        error: (error) => {
          this.logger.warn('Webphone runtime FFS subscription failed', {
            ...getErrorLogContext(error),
          });
        },
      });
  }

  private _adoptRuntimeVersion(runtimeVersion: WebphoneRuntimeVersion) {
    if (this._hasRuntimeStarted() && this.runtimeVersion !== runtimeVersion) {
      throw new Error(
        `Webphone runtime version mismatch: expected ${runtimeVersion}, received ${this.runtimeVersion}`,
      );
    }
    if (this.runtimeVersion !== runtimeVersion) {
      this._setRuntimeVersion(runtimeVersion);
    }
  }

  /** Persist an assignment; an enabled automatic restart waits for calls to end. */
  async changeRuntimeVersion(
    runtimeVersion: WebphoneRuntimeVersion,
  ): Promise<void> {
    if (!isWebphoneRuntimeVersion(runtimeVersion)) {
      throw new TypeError('Webphone runtime must be v1 or v2');
    }
    const portManager = getRef(this).modules?.PortManager;
    if (portManager?.shared && portManager.isClient) {
      await delegate(this as WebphoneFacade, 'changeRuntimeVersion', [
        runtimeVersion,
      ]);
      return;
    }
    this._applyRuntimeVersion(runtimeVersion);
  }

  private _applyRuntimeVersion(runtimeVersion: WebphoneRuntimeVersion) {
    if (!this._isAuthoritativeRuntime()) return;
    const assignmentChanged = this._persistedRuntimeVersion !== runtimeVersion;
    if (!assignmentChanged) return;
    this._setPersistedRuntimeVersion(runtimeVersion);
    if (!this._hasRuntimeStarted()) {
      if (this.runtimeVersion !== runtimeVersion) {
        this._setRuntimeVersion(runtimeVersion);
      }
      return;
    }
    if (this.runtimeVersion === runtimeVersion) {
      this._restartPending = false;
      return;
    }
    if (this._options?.forceRestartOnRuntimeChange !== true) {
      return;
    }
    this._restartPending = true;
    void this._maybeRestartOnRuntimeChange();
  }

  private _hasRuntimeStarted() {
    return (
      !!this._runtimeLoadPromise || !!this._runtime || this._runtimeInitialized
    );
  }

  private async _maybeRestartOnRuntimeChange() {
    if (
      !this._restartPending ||
      this._restartInFlight ||
      this._sessionsSubject.value.length > 0 ||
      !this._isAuthoritativeRuntime()
    ) {
      return;
    }
    this._restartPending = false;
    this._restartInFlight = true;
    const authEpoch = this._authEpoch;
    try {
      let shouldRestart = true;
      try {
        shouldRestart = (await this._options?.onAppRestart?.()) !== false;
      } catch (error) {
        this.logger.error('Webphone app restart hook failed', {
          ...getErrorLogContext(error),
        });
      }
      if (!shouldRestart) {
        this.logger.info('Webphone app restart vetoed by onAppRestart');
        return;
      }
      if (
        authEpoch !== this._authEpoch ||
        !this._isAuthoritativeRuntime() ||
        this._persistedRuntimeVersion === this.runtimeVersion
      ) {
        return;
      }
      if (this._sessionsSubject.value.length > 0) {
        this._restartPending = true;
        return;
      }
      await this._initiator.reloadAllClients();
    } catch (error) {
      this.logger.error('Webphone app restart failed', {
        ...getErrorLogContext(error),
      });
    } finally {
      this._restartInFlight = false;
      if (this._restartPending) void this._maybeRestartOnRuntimeChange();
    }
  }

  private _isAuthoritativeRuntime() {
    const portManager = getRef(this).modules?.PortManager;
    return !portManager?.shared || portManager.isServer;
  }

  @delegateRole(webphoneMediaOwnerRole)
  private async _publishRecoveryEvent(event: WebphoneRecoveryEvent) {
    this._recoveryEventsSubject.next(event);
  }

  private _attachEventHandlers(runtime: WebphoneLike) {
    for (const [method, registrations] of this._eventRegistrations) {
      for (const registration of registrations) {
        const register = runtime[method] as unknown as (
          handler: EventHandler,
        ) => (() => void) | undefined;
        registration.unsubscribe = register.call(runtime, (...args) => {
          if (this._acceptingCommands) {
            registration.handler(...args);
          }
        });
      }
    }
  }

  private _getRuntimeValue(property: string | symbol) {
    if (
      typeof property === 'string' &&
      eventMethods.includes(property as EventMethod)
    ) {
      return this._registerEventHandler.bind(this, property as EventMethod);
    }

    const runtime = this._runtime;
    const legacyValue = this._getLegacyRuntimeValue(property, runtime);
    if (legacyValue.handled) return legacyValue.value;
    if (typeof property === 'string' && v2FeatureCommandMethods.has(property)) {
      if (this.runtimeVersion === 'v1') return undefined;
      return (...args: unknown[]) => this._invokeCommand(property, args);
    }
    if (typeof property === 'string' && commandMethods.has(property)) {
      return (...args: unknown[]) => this._invokeCommand(property, args);
    }
    const runtimeValue = this._getRuntimePropertyValue(property, runtime);
    if (runtimeValue.handled) return runtimeValue.value;

    if (property === 'sessions') return this._sessionsSubject.value;
    if (typeof property === 'string' && property in defaultValues) {
      return defaultValues[property];
    }
    return undefined;
  }

  private _getLegacyRuntimeValue(
    property: string | symbol,
    runtime?: WebphoneLike,
  ) {
    if (
      property === 'useWebphoneMainTab' &&
      typeof runtime?.useWebphoneMainTab !== 'function'
    ) {
      return { handled: true, value: () => undefined };
    }
    if (
      property === 'switchWebphoneInstance' &&
      typeof runtime?.switchWebphoneInstance !== 'function'
    ) {
      return { handled: true, value: async () => false };
    }
    return { handled: false, value: undefined };
  }

  private _getRuntimePropertyValue(
    property: string | symbol,
    runtime?: WebphoneLike,
  ) {
    if (!runtime) return { handled: false, value: undefined };
    const value = runtime[property as keyof WebphoneLike];
    if (typeof value !== 'function') return { handled: true, value };
    return {
      handled: true,
      value: (...args: unknown[]) => {
        const authEpoch = this._authEpoch;
        if (!this._acceptingCommands || authEpoch !== this._authEpoch) {
          return Promise.reject(
            new Error('Webphone authentication epoch is stale'),
          );
        }
        const result = (
          value as unknown as (...args: unknown[]) => unknown
        ).apply(runtime, args);
        if (
          !result ||
          typeof (result as PromiseLike<unknown>).then !== 'function'
        ) {
          return result;
        }
        return Promise.resolve(result).then((resolved) => {
          if (authEpoch !== this._authEpoch) {
            throw new Error('Webphone authentication epoch is stale');
          }
          return resolved;
        });
      },
    };
  }

  private async _invokeCommand(property: string, args: unknown[]) {
    const portManager = getRef(this).modules?.PortManager;
    const isSharedClient = !!portManager?.shared && portManager.isClient;
    const runtimeVersion = this.runtimeVersion;
    const usesDelegatedRuntime = runtimeVersion !== 'v1' && isSharedClient;
    const localAuthEpoch = this._authEpoch;
    const authEpoch = usesDelegatedRuntime
      ? this._authoritativeAuthEpoch
      : this._authEpoch;
    if (!authEpoch || (usesDelegatedRuntime && !this._acceptingCommands)) {
      throw new Error('Webphone authentication epoch is stale');
    }
    const { args: commandArgs, errorHandler } = getRuntimeCommandPayload(
      property,
      args,
      usesDelegatedRuntime,
    );
    const request: WebphoneCommandRequest = { authEpoch, args: commandArgs };

    try {
      return await (usesDelegatedRuntime
        ? this._invokeDelegatedCommand(property, request, localAuthEpoch)
        : this._executeRuntimeCommand(property, request));
    } catch (error) {
      return this._reportCommandFailure(
        property,
        usesDelegatedRuntime,
        error,
        errorHandler,
      );
    }
  }

  private async _reportCommandFailure(
    property: string,
    delegated: boolean,
    error: unknown,
    errorHandler?: RuntimeCommandErrorHandler,
  ) {
    const commandError = normalizeWebphoneCommandError(error);
    this.logger.warn(
      delegated
        ? 'Webphone facade delegated command failed'
        : 'Webphone facade command failed',
      { command: property, ...getErrorLogContext(commandError) },
    );
    if (!errorHandler) throw commandError;
    await errorHandler(commandError);
  }

  private async _invokeDelegatedCommand(
    property: string,
    request: WebphoneCommandRequest,
    localAuthEpoch: string | undefined,
  ) {
    const checkAuthEpoch = () => {
      if (
        localAuthEpoch !== this._authEpoch ||
        request.authEpoch !== this._authoritativeAuthEpoch
      )
        throw new Error('Webphone authentication epoch is stale');
    };
    if (mediaStartingCommandMethods.has(property)) {
      try {
        await this._clientInteraction?.ensureCurrentClient();
      } catch (error) {
        this.logger.warn('current client interaction claim failed', {
          ...getErrorLogContext(error),
        });
      }
    }

    const result = await delegate(
      this as WebphoneFacade,
      '_executeRuntimeCommand',
      [property, request],
    );
    checkAuthEpoch();
    return result;
  }

  /** Internal server endpoint for serializable Webphone commands. */
  async _executeRuntimeCommand(
    property: string,
    request: WebphoneCommandRequest,
  ) {
    if (
      (!commandMethods.has(property) &&
        !v2FeatureCommandMethods.has(property)) ||
      (v2FeatureCommandMethods.has(property) && this.runtimeVersion === 'v1')
    ) {
      throw new Error(`Unsupported Webphone command '${property}'`);
    }
    if (request.authEpoch !== this._authEpoch) {
      throw new Error('Webphone authentication epoch is stale');
    }
    if (!this._runtimeInitialized) {
      await firstValueFrom(this.runtimeReady$.pipe(filter(Boolean)));
    }
    const runtime = this._runtime;
    const value = runtime?.[property as keyof WebphoneLike];
    if (!runtime || typeof value !== 'function') {
      throw new Error('Webphone runtime is not ready');
    }
    if (!this._acceptingCommands || request.authEpoch !== this._authEpoch) {
      throw new Error('Webphone authentication epoch is stale');
    }

    const result = (
      value as unknown as (...commandArgs: unknown[]) => unknown
    ).apply(runtime, request.args);
    const resolved = await Promise.resolve(result);
    if (request.authEpoch !== this._authEpoch) {
      throw new Error('Webphone authentication epoch is stale');
    }
    this.logger.debug('Webphone facade command completed', {
      command: property,
    });
    return resolved;
  }

  private _registerEventHandler(
    method: EventMethod,
    handler: EventHandler,
  ): () => void {
    const registration: EventRegistration = { handler };
    const registrations = this._eventRegistrations.get(method) ?? new Set();
    registrations.add(registration);
    this._eventRegistrations.set(method, registrations);

    if (this._runtime) {
      const register = this._runtime[method] as unknown as (
        handler: EventHandler,
      ) => (() => void) | undefined;
      registration.unsubscribe = register.call(this._runtime, (...args) => {
        if (this._acceptingCommands) {
          registration.handler(...args);
        }
      });
    }

    return () => {
      registration.unsubscribe?.();
      registrations.delete(registration);
      if (!registrations.size) this._eventRegistrations.delete(method);
    };
  }
}
