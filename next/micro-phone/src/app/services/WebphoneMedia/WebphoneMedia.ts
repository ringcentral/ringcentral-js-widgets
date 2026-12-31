import {
  action,
  delegateRole,
  lastInteractedClientRole,
  PortManager,
  RoleFencedError,
  RoleReleaseRejectedError,
  RoleUnavailableError,
  RcModule,
  state,
  systemRoles,
  injectable,
  optional,
  watch,
} from '@ringcentral-integration/next-core';
import type { RoleId, RoleState } from '@ringcentral-integration/next-core';
import {
  filter,
  firstValueFrom,
  Observable,
  of,
  Subject,
  Subscription,
  timeout,
} from 'rxjs';

import { AudioSettings } from '../AudioSettings';
import type { NoiseReductionLike } from '../AudioSettings/NoiseReductionLike';
import {
  setSinkIdSafely,
  type SinkIdMediaElement,
} from '../Webphone/setSinkId';

import { playDtmf } from './playDtmf';

export const webphoneMediaOwnerRole = {
  role: 'webphone.mediaOwner',
  allowMultiple: false,
  autoElect: false,
} as const;

type MediaDirection = 'inbound' | 'outbound';

export interface WebphoneMediaContext {
  readonly callId: string;
  readonly direction: MediaDirection;
  readonly stunServers: readonly string[];
}

export interface WebphoneWebRtcSession {
  createOffer(options?: { iceRestart?: boolean }): Promise<string>;
  createAnswer(offer: string): Promise<string>;
  applyAnswer(answer: string): Promise<void>;
  changeInputDevice(deviceId: string): Promise<void>;
  changeOutputDevice(deviceId: string): Promise<void>;
  setMuted(muted: boolean): void;
  sendDtmf(tones: string, duration?: number, interToneGap?: number): void;
  dispose(): void;
}

export type WebphoneWebRtcSessionFactory = (
  context: WebphoneMediaContext,
) => WebphoneWebRtcSession;

interface MediaProviderContext extends WebphoneMediaContext {
  readonly providerId: string;
  ownerRevision: number;
}

type MediaProviderRecord = {
  readonly callId: string;
  ownerRevision: number;
  muted: boolean;
};

export interface WebphoneMediaOwnerLoss {
  readonly ownerRevision: number;
  readonly callIds: readonly string[];
}

type ManagedAudioElement = SinkIdMediaElement & {
  autoplay?: boolean;
  playsInline?: boolean;
  srcObject?: MediaStream | null;
  pause?: () => void;
  load?: () => void;
};

const createId = () =>
  globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;

const MEDIA_OWNER_SESSION_TIMEOUT = 60_000;
const ROLE_ELECTION_GRACE_TIMEOUT = 1_000;
const ICE_GATHERING_TIMEOUT_MS = 500;

const stopStream = (stream?: MediaStream) => {
  stream?.getTracks().forEach((track) => track.stop());
};

const getAudioTrack = (stream: MediaStream) => {
  const track = stream.getAudioTracks()[0];
  if (!track) throw new Error('Microphone stream has no audio track');
  return track;
};

const getErrorLogContext = (error: unknown) => ({
  errorName: error instanceof Error ? error.name : typeof error,
});

export const createIceServers = (stunServers: readonly string[]) =>
  stunServers.map((url) => ({ urls: `stun:${url}` }));

export class BrowserWebRtcSession implements WebphoneWebRtcSession {
  private _peerConnection?: RTCPeerConnection;

  private _localStream?: MediaStream;

  private _inputTrack?: MediaStreamTrack;

  private _audio?: ManagedAudioElement;

  private _muted = false;

  private _volume: number;

  private _disposed = false;

  private readonly _dtmfController = new AbortController();

  constructor(
    private readonly _context: WebphoneMediaContext,
    private readonly _audioSettings?: AudioSettings,
    private readonly _noiseReduction?: NoiseReductionLike,
    private readonly _onDispose?: () => void,
  ) {
    this._volume = _audioSettings?.callVolume ?? 0.5;
  }

  setVolume(volume: number) {
    this._volume = volume;
    if (this._audio) this._audio.volume = volume;
  }

  get callId() {
    return this._context.callId;
  }

  async createOffer(options?: { iceRestart?: boolean }) {
    const peerConnection = await this._ensureReady();
    const description = await peerConnection.createOffer(options);
    await peerConnection.setLocalDescription(description);
    await this._waitForIceGatheringComplete(peerConnection);
    return this._getLocalSdp();
  }

  async createAnswer(offer: string) {
    const peerConnection = await this._ensurePeerConnection();
    await peerConnection.setRemoteDescription({ type: 'offer', sdp: offer });
    await this._ensureLocalStream(peerConnection);
    const description = await peerConnection.createAnswer();
    await peerConnection.setLocalDescription(description);
    await this._waitForIceGatheringComplete(peerConnection);
    return this._getLocalSdp();
  }

  async applyAnswer(answer: string) {
    const peerConnection = await this._ensurePeerConnection();
    await peerConnection.setRemoteDescription({ type: 'answer', sdp: answer });
  }

  async changeInputDevice(deviceId: string) {
    const peerConnection = await this._ensureReady();
    const nextStream = await this._getInputStream(deviceId);
    const rawTrack = getAudioTrack(nextStream);
    rawTrack.enabled = !this._muted;
    const sender = peerConnection
      .getSenders()
      .find((candidate) => candidate.track?.kind === 'audio');

    if (!sender) {
      await this._applyNoiseReduction(nextStream);
      const processedTrack = getAudioTrack(nextStream);
      processedTrack.enabled = !this._muted;
      peerConnection.addTrack(processedTrack, nextStream);
      this._inputTrack = processedTrack;
      this._replaceLocalStream(nextStream);
      return;
    }

    try {
      await sender.replaceTrack(rawTrack);
    } catch (error) {
      stopStream(nextStream);
      throw error;
    }

    const previousStream = this._localStream;
    this._localStream = nextStream;
    this._inputTrack = rawTrack;
    stopStream(previousStream);

    // ponytail: use raw audio during device swap to preserve call continuity;
    // add staged denoiser commit/rollback only if zero-unfiltered-audio is required.
    await this._applyNoiseReduction(nextStream);
    const processedTrack = getAudioTrack(nextStream);
    processedTrack.enabled = !this._muted;
    if (processedTrack !== rawTrack) {
      try {
        await sender.replaceTrack(processedTrack);
        this._inputTrack = processedTrack;
      } catch {
        // Keep the raw replacement live when optional processing cannot attach.
      }
    }
  }

  async changeOutputDevice(deviceId: string) {
    if (!this._audio) return;
    setSinkIdSafely(this._audio, deviceId);
  }

  setMuted(muted: boolean) {
    this._muted = muted;
    this._inputTrack && (this._inputTrack.enabled = !muted);
    this._localStream?.getAudioTracks().forEach((track) => {
      if (track !== this._inputTrack) track.enabled = !muted;
    });
  }

  sendDtmf(tones: string, duration?: number, interToneGap?: number) {
    this._peerConnection
      ?.getSenders()
      .find((sender) => sender.dtmf)
      ?.dtmf?.insertDTMF(tones, duration, interToneGap);
  }

  async playDtmf(tones: string, duration = 100, interToneGap = 70) {
    const sender = this._peerConnection
      ?.getSenders()
      .find((candidate) => candidate.track?.kind === 'audio')?.dtmf;
    if (this._disposed || !sender) throw new Error('DTMF sender unavailable');
    await playDtmf(
      sender,
      tones,
      this._dtmfController.signal,
      duration,
      interToneGap,
    );
  }

  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    this._dtmfController.abort();
    this._noiseReduction?.reset(this._context.callId);
    const inputTrack = this._inputTrack;
    stopStream(this._localStream);
    if (inputTrack && !this._localStream?.getTracks().includes(inputTrack)) {
      inputTrack.stop();
    }
    this._localStream = undefined;
    this._inputTrack = undefined;
    this._peerConnection?.close();
    this._peerConnection = undefined;
    if (this._audio) {
      this._audio.pause?.();
      this._audio.srcObject = null;
      this._audio.load?.();
      this._audio = undefined;
    }
    this._onDispose?.();
  }

  private async _ensureReady() {
    const peerConnection = await this._ensurePeerConnection();
    await this._ensureLocalStream(peerConnection);
    return peerConnection;
  }

  private async _ensurePeerConnection() {
    if (this._disposed) throw new Error('WebRTC session is disposed');
    if (this._peerConnection) return this._peerConnection;
    if (typeof RTCPeerConnection === 'undefined') {
      throw new Error('WebRTC is unavailable in this runtime');
    }

    const peerConnection = new RTCPeerConnection({
      iceServers: createIceServers(this._context.stunServers),
    });
    peerConnection.ontrack = ({ streams, track }) => {
      const stream = streams[0];
      if (!stream) return;
      this._ensureAudioElement().srcObject = stream;
      track.onended = () => undefined;
    };
    this._peerConnection = peerConnection;
    return peerConnection;
  }

  private async _ensureLocalStream(peerConnection: RTCPeerConnection) {
    if (this._localStream) return;
    const stream = await this._getInputStream();
    await this._applyNoiseReduction(stream);
    const track = getAudioTrack(stream);
    track.enabled = !this._muted;
    peerConnection.addTrack(track, stream);
    this._localStream = stream;
    this._inputTrack = track;
  }

  private async _getInputStream(deviceId?: string) {
    if (!globalThis.navigator?.mediaDevices?.getUserMedia) {
      throw new Error('Microphone capture is unavailable in this runtime');
    }

    const configuredConstraints = deviceId
      ? { deviceId: { exact: deviceId } }
      : await this._audioSettings?.getInputDeviceOptions();
    const audio = configuredConstraints || true;
    try {
      return await navigator.mediaDevices.getUserMedia({ audio, video: false });
    } catch (error) {
      if (!deviceId && audio === true) throw error;
      return navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    }
  }

  private _ensureAudioElement() {
    if (this._audio) return this._audio;
    const audio = new Audio() as ManagedAudioElement;
    audio.autoplay = true;
    audio.playsInline = true;
    audio.volume = this._volume;
    this._audio = audio;
    const outputDeviceId = this._audioSettings?.outputDeviceId;
    if (outputDeviceId) setSinkIdSafely(audio, outputDeviceId);
    return audio;
  }

  private _getLocalSdp() {
    const sdp = this._peerConnection?.localDescription?.sdp;
    if (!sdp) throw new Error('WebRTC did not produce a local SDP');
    return sdp;
  }

  private async _waitForIceGatheringComplete(
    peerConnection: RTCPeerConnection,
  ) {
    if (peerConnection.iceGatheringState === 'complete') return;
    await new Promise<void>((resolve) => {
      const onIceCandidate = (event: RTCPeerConnectionIceEvent) => {
        if (event.candidate === null) done();
      };
      function done() {
        clearTimeout(timeout);
        peerConnection.removeEventListener('icecandidate', onIceCandidate);
        resolve();
      }
      const timeout = setTimeout(done, ICE_GATHERING_TIMEOUT_MS);
      peerConnection.addEventListener('icecandidate', onIceCandidate);
    });
  }

  private _replaceLocalStream(stream: MediaStream) {
    const previousStream = this._localStream;
    this._localStream = stream;
    stopStream(previousStream);
  }

  private async _applyNoiseReduction(stream: MediaStream) {
    if (!this._noiseReduction?.enabled) return;
    try {
      await this._noiseReduction.denoiser(this._context.callId, stream);
    } catch {
      // Noise reduction is optional. Keep the raw microphone stream live.
    }
  }
}

@injectable({
  name: 'WebphoneMedia',
})
export class WebphoneMedia extends RcModule {
  private _roleSubscription?: Subscription;

  private _roleState?: RoleState;

  private _ownerRevision = 0;

  private _roleRegistered = false;

  private _roleRegistrationPromise?: Promise<void>;

  private _isResetting = false;

  private _mediaOwnerSessionTimeout?: ReturnType<typeof setTimeout>;

  private _sessions = new Map<string, BrowserWebRtcSession>();

  private _providerContexts = new Map<string, MediaProviderContext>();

  private _ownerLossSubject = new Subject<WebphoneMediaOwnerLoss>();

  /** Emits server-side call providers whose browser media owner disappeared. */
  readonly ownerLoss$: Observable<WebphoneMediaOwnerLoss> =
    this._ownerLossSubject.asObservable();

  @state
  private _providerRecords: Record<string, MediaProviderRecord> = {};

  constructor(
    private _portManager: PortManager,
    private _audioSettings: AudioSettings,
    @optional('NoiseReduction') private _noiseReduction?: NoiseReductionLike,
  ) {
    super();
    watch(
      this,
      () => this._providerRecords,
      (records) => {
        this._reconcileProviderSessions(records);
      },
    );
    watch(
      this,
      () => this._audioSettings.outputDeviceId,
      (deviceId) => {
        if (deviceId) {
          void this._updateOutputDevice(deviceId).catch((error) => {
            this.logger.warn('Webphone media output update failed', {
              ...getErrorLogContext(error),
            });
          });
        }
      },
    );
    watch(
      this,
      () => this._audioSettings.callVolume,
      (volume) => {
        if (volume !== undefined) this._updateVolume(volume);
      },
    );
  }

  override async onInit() {
    if (!this._portManager.shared) {
      this.logger.debug('Webphone media running in standalone mode');
      return;
    }
    this._roleSubscription = this._portManager
      .getRoleStateStreams(webphoneMediaOwnerRole.role)
      .roleState$.subscribe((state) => this._handleRoleState(state));
    await this._ensureRoleRegistered();
  }

  private _handleRoleState(state: RoleState) {
    const previousState = this._roleState;
    const wasLocalOwner = previousState
      ? this._portManager.isLocalRoleOwner(previousState)
      : false;
    const isLocalOwner = this._portManager.isLocalRoleOwner(state);
    const providerCallIds = [
      ...new Set(
        Object.values(this._providerRecords).map((record) => record.callId),
      ),
    ];
    this.logger.info('Webphone media-owner state changed', {
      from: previousState?.phase ?? 'unknown',
      to: state.phase,
      revision: state.revision,
      ownerCount: state.phase === 'owned' ? state.owners.length : 0,
      localOwner: isLocalOwner,
      providerCount: providerCallIds.length,
    });
    if (wasLocalOwner && !isLocalOwner) this._disposeSessions();
    this._roleState = state;
    this._ownerRevision = state.revision;
    this._handleOwnerLoss(previousState, state, providerCallIds);
    if (state.phase === 'owned' && isLocalOwner) {
      this._startMediaOwnerSessionTimeout();
    } else {
      this._clearMediaOwnerSessionTimeout();
    }
  }

  private _handleOwnerLoss(
    previousState: RoleState | undefined,
    state: RoleState,
    providerCallIds: string[],
  ) {
    if (
      !this._usesDelegatedMedia ||
      previousState?.phase !== 'owned' ||
      !providerCallIds.length ||
      (state.phase === 'owned' && state.revision === previousState.revision)
    ) {
      return;
    }
    this.logger.warn('Webphone media-owner lost', {
      ownerRevision: previousState.revision,
      nextRevision: state.revision,
      nextPhase: state.phase,
      affectedCallCount: providerCallIds.length,
    });
    this._ownerLossSubject.next({
      ownerRevision: previousState.revision,
      callIds: providerCallIds,
    });
  }

  override async onReset() {
    this.logger.info('Webphone media reset');
    this._roleSubscription?.unsubscribe();
    this._roleSubscription = undefined;
    this._clearMediaOwnerSessionTimeout();
    this._isResetting = true;
    this._disposeSessions();
    this._providerContexts.clear();
    this._isResetting = false;
    if (this._usesDelegatedMedia) this._clearProviderRecords();
    if (
      this._portManager.shared &&
      !this._portManager.isServer &&
      this._roleState &&
      this._portManager.isLocalRoleOwner(this._roleState)
    ) {
      await this._portManager
        .releaseRole(webphoneMediaOwnerRole.role)
        .catch(() => undefined);
    }
  }

  get factory(): WebphoneWebRtcSessionFactory {
    return (context) => this.createWebRtcSession(context);
  }

  /** Whether this browser currently owns WebRTC media. */
  get isLocalMediaOwner() {
    const state = this._portManager.getRoleState(webphoneMediaOwnerRole.role);
    return (
      !this._portManager.shared || this._portManager.isLocalRoleOwner(state)
    );
  }

  /** Whether another connected browser can take over WebRTC media. */
  get hasOtherConnectedClients() {
    if (!this._portManager.shared) return false;
    // ponytail: transport readiness is the current recovery signal;
    // add a recovery-ready role if late-client takeover failures appear.
    const state = this._portManager.getRoleState(
      systemRoles.connectedClients.role,
    );
    if (state.phase !== 'owned') return false;
    if (this._portManager.isServer) return state.owners.length > 0;
    const clientId = this._portManager.clientId;
    return (
      !!clientId && state.owners.some((owner) => owner.clientId !== clientId)
    );
  }

  async ensureMediaOwner() {
    if (!this._portManager.shared) {
      this.logger.debug('media-owner claim skipped in standalone mode');
      return;
    }
    if (!this._portManager.isWorkerMode) {
      this.logger.info(
        'claiming webphone media-owner role on shared tab server',
      );
      await this._claimMediaOwnerOnServer();
      return;
    }
    if (this._roleState?.phase === 'owned') {
      this.logger.debug('media-owner already owned', {
        owners: this._roleState.owners,
        revision: this._roleState.revision,
      });
      return;
    }
    if (!this._portManager.isServer) {
      this.logger.info('claiming webphone media-owner role', {
        clientId: this._portManager.clientId,
      });
      await this._claimMediaOwner();
      return;
    }

    try {
      this.logger.info(
        'claiming webphone media-owner role for lastInteractedClient',
      );
      await this._claimMediaOwnerAfterElection(
        lastInteractedClientRole.role,
        () => this._claimMediaOwnerOnInteractedClient(),
      );
      this.logger.info('webphone media-owner assigned to lastInteractedClient');
    } catch (error) {
      this.logger.warn(
        'lastInteractedClient media-owner claim failed; falling back to electedClient',
        getErrorLogContext(error),
      );
      try {
        await this._claimMediaOwnerAfterElection(
          systemRoles.electedClient.role,
          () => this._claimMediaOwnerOnElectedClient(),
        );
        this.logger.info('webphone media-owner assigned to electedClient');
      } catch (fallbackError) {
        this.logger.error('electedClient media-owner claim failed', {
          ...getErrorLogContext(fallbackError),
        });
        throw fallbackError;
      }
    }
  }

  private async _claimMediaOwnerAfterElection(
    role: RoleId,
    claim: () => Promise<void>,
  ) {
    const roleTransition$ =
      this._portManager.getRoleStateStreams(role).roleTransition$;
    const initialState = await firstValueFrom(roleTransition$);
    try {
      await claim();
      return;
    } catch (error) {
      if (!(error instanceof RoleUnavailableError)) throw error;
      const currentState = await firstValueFrom(roleTransition$);
      if (
        initialState.phase === 'unavailable' &&
        currentState.phase === 'unavailable' &&
        currentState.revision === initialState.revision
      )
        throw error;
      const settledState = await firstValueFrom(
        roleTransition$.pipe(
          filter(
            (state) =>
              (state.phase === 'owned' || state.phase === 'unavailable') &&
              (state.revision > initialState.revision ||
                state.phase !== initialState.phase),
          ),
          timeout({
            first: ROLE_ELECTION_GRACE_TIMEOUT,
            with: () => of(undefined),
          }),
        ),
      );
      if (settledState?.phase !== 'owned') throw error;
    }
    await claim();
  }

  createWebRtcSession(context: WebphoneMediaContext): WebphoneWebRtcSession {
    if (!this._usesDelegatedMedia) {
      const providerId = createId();
      const session = new BrowserWebRtcSession(
        context,
        this._audioSettings,
        this._noiseReduction,
        () => this._handleLocalSessionDisposed(providerId),
      );
      this._sessions.set(providerId, session);
      this._clearMediaOwnerSessionTimeout();
      return session;
    }

    const providerId = createId();
    const ownerRevision = this._ownerRevision;
    const providerContext = this._createProviderContext(
      providerId,
      context,
      ownerRevision,
    );
    this._providerContexts.set(providerId, providerContext);
    this._addProviderRecord(providerId, context.callId, ownerRevision);
    this.logger.debug('Webphone media provider registered', {
      ownerRevision,
      providerCount: this._providerContexts.size,
    });
    return {
      createOffer: (options) => this.createOffer(providerContext, options),
      createAnswer: (offer) => this.createAnswer(providerContext, offer),
      applyAnswer: (answer) => this.applyAnswer(providerContext, answer),
      changeInputDevice: (deviceId) =>
        this.changeInputDevice(providerContext, deviceId),
      changeOutputDevice: (deviceId) =>
        this.changeOutputDevice(providerContext, deviceId),
      setMuted: (muted) => {
        this._setProviderMuted(providerId, muted);
        void this.setMuted(providerContext, muted).catch(() => undefined);
      },
      sendDtmf: (tones, duration, interToneGap) => {
        void this.sendDtmf(
          providerContext,
          tones,
          duration,
          interToneGap,
        ).catch(() => undefined);
      },
      dispose: () => this._disposeProvider(providerId),
    };
  }

  /** Rebinds stable SDK media proxies to the current browser owner. */
  async rebindMediaOwner() {
    if (!this._usesDelegatedMedia) return;
    const providerCount = this._providerContexts.size;
    this.logger.info('Webphone media rebinding providers', { providerCount });
    try {
      await this.ensureMediaOwner();
      const ownerRevision = this._ownerRevision;
      for (const [providerId, context] of this._providerContexts) {
        context.ownerRevision = ownerRevision;
        this._setProviderOwnerRevision(providerId, ownerRevision);
      }
      this.logger.info('Webphone media providers rebound', {
        ownerRevision,
        providerCount,
      });
    } catch (error) {
      this.logger.error('Webphone media provider rebind failed', {
        ...getErrorLogContext(error),
        providerCount,
      });
      throw error;
    }
  }

  @delegateRole(lastInteractedClientRole)
  private async _claimMediaOwnerOnInteractedClient() {
    await this._claimMediaOwner();
  }

  @delegateRole(systemRoles.electedClient)
  private async _claimMediaOwnerOnElectedClient() {
    await this._claimMediaOwner();
  }

  @delegateRole(systemRoles.server)
  private async _claimMediaOwnerOnServer() {
    await this._claimMediaOwner();
  }

  private async _claimMediaOwner() {
    await this._ensureRoleRegistered();
    const { revision } = await this._portManager.claimRole(
      webphoneMediaOwnerRole.role,
    );
    this._ownerRevision = revision;
    this.logger.info('Webphone media-owner claim completed', { revision });
  }

  private async _ensureRoleRegistered() {
    if (this._roleRegistered) return;
    if (!this._roleRegistrationPromise) {
      this._roleRegistrationPromise = this._portManager
        .registerRole(webphoneMediaOwnerRole, {
          onRelease: () => {
            if (this._sessions.size) {
              throw new RoleReleaseRejectedError(webphoneMediaOwnerRole.role);
            }
          },
        })
        .then(() => {
          this._roleRegistered = true;
          this.logger.info('webphone media-owner role registered', {
            clientId: this._portManager.clientId,
            isServer: this._portManager.isServer,
          });
        })
        .catch((error) => {
          this.logger.error('webphone media-owner role registration failed', {
            clientId: this._portManager.clientId,
            isServer: this._portManager.isServer,
            ...getErrorLogContext(error),
          });
          throw error;
        })
        .finally(() => {
          this._roleRegistrationPromise = undefined;
        });
    }
    await this._roleRegistrationPromise;
  }

  @delegateRole(webphoneMediaOwnerRole)
  async createOffer(
    context: MediaProviderContext,
    options?: { iceRestart?: boolean },
  ) {
    return this._getSession(context).createOffer(options);
  }

  @delegateRole(webphoneMediaOwnerRole)
  async createAnswer(context: MediaProviderContext, offer: string) {
    return this._getSession(context).createAnswer(offer);
  }

  @delegateRole(webphoneMediaOwnerRole)
  async applyAnswer(context: MediaProviderContext, answer: string) {
    await this._getSession(context).applyAnswer(answer);
  }

  @delegateRole(webphoneMediaOwnerRole)
  async changeInputDevice(context: MediaProviderContext, deviceId: string) {
    await this._getSession(context).changeInputDevice(deviceId);
  }

  @delegateRole(webphoneMediaOwnerRole)
  async changeOutputDevice(context: MediaProviderContext, deviceId: string) {
    await this._getSession(context).changeOutputDevice(deviceId);
  }

  @delegateRole(webphoneMediaOwnerRole)
  async setVolume(context: MediaProviderContext, volume: number) {
    this._getSession(context).setVolume(volume);
  }

  @delegateRole(webphoneMediaOwnerRole)
  async setMuted(context: MediaProviderContext, muted: boolean) {
    this._getSession(context).setMuted(muted);
  }

  @delegateRole(webphoneMediaOwnerRole)
  async sendDtmf(
    context: MediaProviderContext,
    tones: string,
    duration?: number,
    interToneGap?: number,
  ) {
    this._getSession(context).sendDtmf(tones, duration, interToneGap);
  }

  /** Play a complete sequence on the current owner and await native completion. */
  @delegateRole(webphoneMediaOwnerRole)
  async playDtmf(callId: string, tones: string) {
    const entry = [...this._sessions].find(
      ([id, session]) =>
        session.callId === callId &&
        (!this._portManager.shared ||
          this._providerRecords[id]?.ownerRevision === this._ownerRevision),
    );
    if (!entry) throw new Error('DTMF media session unavailable');
    await entry[1].playDtmf(tones);
  }

  async disposeByCallId(callId: string) {
    if (this._usesDelegatedMedia) {
      this._removeProviderRecordsByCallId(callId);
      return;
    }
    this._disposeByCallIdLocally(callId);
  }

  private get _usesDelegatedMedia() {
    return this._portManager.shared && this._portManager.isServer;
  }

  private _createProviderContext(
    providerId: string,
    context: WebphoneMediaContext,
    ownerRevision: number,
  ): MediaProviderContext {
    return {
      ...context,
      providerId,
      ownerRevision,
    };
  }

  private _getSession(context: MediaProviderContext) {
    if (context.ownerRevision !== this._ownerRevision) {
      throw new RoleFencedError(webphoneMediaOwnerRole.role);
    }
    if (this._portManager.shared) {
      const record = this._providerRecords[context.providerId];
      if (
        !record ||
        record.callId !== context.callId ||
        record.ownerRevision !== context.ownerRevision
      ) {
        throw new RoleFencedError(webphoneMediaOwnerRole.role);
      }
    }
    let session = this._sessions.get(context.providerId);
    if (!session) {
      session = new BrowserWebRtcSession(
        context,
        this._audioSettings,
        this._noiseReduction,
      );
      this._sessions.set(context.providerId, session);
      if (this._usesDelegatedMedia) {
        session.setMuted(
          this._providerRecords[context.providerId]?.muted ?? false,
        );
      }
      this._clearMediaOwnerSessionTimeout();
    }
    return session;
  }

  private async _updateOutputDevice(deviceId: string) {
    if (this._usesDelegatedMedia) {
      await Promise.all(
        [...this._providerContexts.values()].map((context) =>
          this.changeOutputDevice(context, deviceId),
        ),
      );
      return;
    }
    await Promise.all(
      [...this._sessions.values()].map((session) =>
        session.changeOutputDevice(deviceId),
      ),
    );
  }

  private _updateVolume(volume: number) {
    if (this._usesDelegatedMedia) {
      for (const context of this._providerContexts.values()) {
        void this.setVolume(context, volume).catch((error) => {
          this.logger.warn('Webphone media volume update failed', {
            ...getErrorLogContext(error),
          });
        });
      }
      return;
    }
    for (const session of this._sessions.values()) session.setVolume(volume);
  }

  private _releaseMediaOwnerRole() {
    this._portManager
      .releaseRole(webphoneMediaOwnerRole.role)
      .catch(() => undefined);
  }

  private _startMediaOwnerSessionTimeout() {
    this._clearMediaOwnerSessionTimeout();
    if (this._sessions.size) return;
    this._mediaOwnerSessionTimeout = setTimeout(() => {
      this._mediaOwnerSessionTimeout = undefined;
      if (
        this._sessions.size ||
        !this._roleState ||
        !this._portManager.isLocalRoleOwner(this._roleState)
      ) {
        return;
      }
      this._releaseMediaOwnerRole();
    }, MEDIA_OWNER_SESSION_TIMEOUT);
  }

  private _clearMediaOwnerSessionTimeout() {
    if (!this._mediaOwnerSessionTimeout) return;
    clearTimeout(this._mediaOwnerSessionTimeout);
    this._mediaOwnerSessionTimeout = undefined;
  }

  private _handleLocalSessionDisposed(providerId: string) {
    this._sessions.delete(providerId);
    if (
      !this._isResetting &&
      !this._sessions.size &&
      this._portManager.shared &&
      !this._portManager.isServer
    ) {
      this._releaseMediaOwnerRole();
    }
  }

  private _disposeSessions() {
    for (const session of this._sessions.values()) session.dispose();
    this._sessions.clear();
  }

  private _disposeByCallIdLocally(callId: string) {
    for (const [providerId, session] of this._sessions) {
      if (session.callId !== callId) continue;
      session.dispose();
      this._sessions.delete(providerId);
    }
    if (!this._sessions.size) {
      this._releaseMediaOwnerRole();
    }
  }

  private _reconcileProviderSessions(
    records: Record<string, MediaProviderRecord>,
  ) {
    if (!this._portManager.shared || this._usesDelegatedMedia) return;
    let disposed = false;
    for (const [providerId, session] of this._sessions) {
      if (records[providerId]) continue;
      session.dispose();
      this._sessions.delete(providerId);
      disposed = true;
    }
    if (disposed && !this._sessions.size) {
      this._releaseMediaOwnerRole();
    }
  }

  @action
  private _addProviderRecord(
    providerId: string,
    callId: string,
    ownerRevision: number,
  ) {
    this._providerRecords[providerId] = {
      callId,
      ownerRevision,
      muted: false,
    };
  }

  @action
  private _removeProviderRecord(providerId: string) {
    delete this._providerRecords[providerId];
    this._providerContexts.delete(providerId);
  }

  private _disposeProvider(providerId: string) {
    this._removeProviderRecord(providerId);
    const session = this._sessions.get(providerId);
    if (!session) return;
    session.dispose();
    this._sessions.delete(providerId);
    this.logger.debug('Webphone media provider disposed', {
      providerCount: this._providerContexts.size,
    });
  }

  @action
  private _setProviderMuted(providerId: string, muted: boolean) {
    const record = this._providerRecords[providerId];
    if (record) record.muted = muted;
  }

  @action
  private _setProviderOwnerRevision(providerId: string, ownerRevision: number) {
    const record = this._providerRecords[providerId];
    if (record) record.ownerRevision = ownerRevision;
  }

  @action
  private _removeProviderRecordsByCallId(callId: string) {
    for (const [providerId, record] of Object.entries(this._providerRecords)) {
      if (record.callId === callId) this._removeProviderRecord(providerId);
    }
  }

  @action
  private _clearProviderRecords() {
    for (const providerId of Object.keys(this._providerRecords)) {
      delete this._providerRecords[providerId];
    }
    this._providerContexts.clear();
  }
}
