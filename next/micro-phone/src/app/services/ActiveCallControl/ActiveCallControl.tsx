import type ExtensionTelephonySessionsEvent from '@rc-ex/core/lib/definitions/ExtensionTelephonySessionsEvent';
import { callDirection } from '@ringcentral-integration/commons/enums/callDirections';
import {
  SubscriptionFilter,
  subscriptionFilters,
} from '@ringcentral-integration/commons/enums/subscriptionFilters';
import { trackEvents } from '@ringcentral-integration/commons/enums/trackEvents';
import type { Call as ICall } from '@ringcentral-integration/commons/interfaces/Call.interface';
import { validateNumbers } from '@ringcentral-integration/commons/lib/validateNumbers';
import type {
  RateLimiter,
  WebSocketSubscription as Subscription,
} from '@ringcentral-integration/micro-auth/src/app/services';
import {
  AccountInfo,
  Analytics,
  AppFeatures,
  AvailabilityMonitor,
  Client,
  ExtensionInfo,
  Presence,
  RegionSettings,
  track,
} from '@ringcentral-integration/micro-auth/src/app/services';
import {
  NumberValidate,
  type ValidateParsingResult,
} from '@ringcentral-integration/micro-contacts/src/app/services';
import {
  Brand,
  Locale,
  Toast,
} from '@ringcentral-integration/micro-core/src/app/services';
import {
  ModalView,
  useModalItemView,
} from '@ringcentral-integration/micro-core/src/app/views';
import {
  action,
  ClientInteraction,
  computed,
  delegate,
  dynamic,
  fromWatch,
  fromWatchValue,
  getRef,
  inject,
  injectable,
  optional,
  portal,
  PortManager,
  RcModule,
  RouterPlugin,
  state,
  takeUntilAppDestroy,
  watch,
} from '@ringcentral-integration/next-core';
import { sleep } from '@ringcentral-integration/utils';
import { LeaveConferenceCall } from '@ringcentral-integration/widgets/components/CallLogCallCtrlComponent/LeaveConferenceCall';
import React from 'react';
import type { Unsubscribe } from 'redux';
import { RingCentralCallControl } from 'ringcentral-call-control';
import {
  type Party,
  PartyStatusCode,
  type ReplyWithTextParams,
  type Session as TelephonySession,
} from 'ringcentral-call-control/lib/Session';
import { EMPTY, filter, merge, share, switchMap, take, tap } from 'rxjs';

import { CallingSettings } from '../CallingSettings';
import {
  createConferenceParticipantRemovalId,
  PreinsertCall,
} from '../PreinsertCall';
import type { WebphoneLike } from '../Webphone';
import { sessionStatus } from '../Webphone/sessionStatus';
import { validateForwardTarget } from '../Webphone/webphoneHelper';

import type {
  ActiveCallControlOptions,
  ActiveCallControlSessionData,
  ActiveSession,
  ICurrentDeviceCallsMap,
  IPickUpCallDataMap,
  IPickUpCallParams,
  ITransferCallSessionMapping,
  ModuleMakeCallParams,
  TelephonySessionsCallAnsweredElsewhereEvent,
  TelephonySessionsMissedCallsEvent,
} from './ActiveCallControl.interface';
import { CallControlEvents } from './callControlEvents';
import {
  checkIfConferenceCall,
  checkRingOutCallDirection,
  CONFERENCE_ORIGIN_TYPE,
  conflictError,
  findConferenceParticipants,
  getWebphoneReplyMessageOption,
  isConnectedCall,
  isProceeding,
  isRecording,
  normalizeSession,
  normalizeToActiveCallControlSession,
} from './helpers';
import { t } from './i18n';

const DEFAULT_TTL = 30 * 60 * 1000;
const DEFAULT_TIME_TO_RETRY = 62 * 1000;
const DEFAULT_BUSY_TIMEOUT = 3 * 1000;
const DEFAULT_CONF_ACCEPT_TIMEOUT = 5 * 1000;
export const MAXIMUM_CONF_PARTICIPANTS = 10;
const telephonySessionsEndPoint = /\/telephony\/sessions$/;
const startRingEndPoint = /start-ring$/;
const stopRingEndPoint = /stop-ring$/;

@injectable({
  name: 'ActiveCallControl',
})
export class ActiveCallControl extends RcModule {
  @dynamic('RateLimiter') _rateLimiter?: RateLimiter;
  onCallIgnoreFunc?: (partyId: string) => void;
  private _onCallEndFunc?: () => void;
  public _onCallSwitchedFunc?: (sessionId: string) => void;

  private _timeoutId: ReturnType<typeof setTimeout> | null = null;
  private _stopWatchingSubscription?: Unsubscribe;

  private _ttl = this._activeCallControlOptions?.ttl ?? DEFAULT_TTL;
  private _timeToRetry =
    this._activeCallControlOptions?.timeToRetry ?? DEFAULT_TIME_TO_RETRY;
  private _promise: Promise<void> | null = null;
  private _rcCallControl: RingCentralCallControl | null = null;
  private _mergingConferenceSessionIds = new Set<string>();
  private _permissionCheck =
    this._activeCallControlOptions?.permissionCheck ?? true;

  @state
  pickUpCallDataMap: IPickUpCallDataMap = {};

  @state
  transferCallMapping: ITransferCallSessionMapping = {};

  @state
  private pendingTransfers: Record<string, true> = {};

  isTransferPending(telephonySessionId: string) {
    if (this.pendingTransfers[telephonySessionId]) return true;
    const session = this._findWebphoneSession(telephonySessionId);
    if (!session || session.callStatus === sessionStatus.finished) return false;
    return !!session.isForwarding;
  }

  @action
  private setTransferPending(telephonySessionId: string, pending: boolean) {
    if (pending) this.pendingTransfers[telephonySessionId] = true;
    else delete this.pendingTransfers[telephonySessionId];
  }

  @state
  data: {
    activeSessionId: string | null;
    busyTimestamp: number;
    timestamp: number;
    sessions: ActiveCallControlSessionData[];
  } = {
    activeSessionId: null,
    busyTimestamp: 0,
    timestamp: 0,
    sessions: [],
  };

  @state
  private ringMessages: Record<
    string,
    ExtensionTelephonySessionsEvent['body']
  > = {};

  @action
  addRingMessage(
    telephonySessionId: string,
    message: ExtensionTelephonySessionsEvent['body'],
  ) {
    this.ringMessages[telephonySessionId] = message;
  }

  @action
  removeRingMessage(telephonySessionId: string) {
    delete this.ringMessages[telephonySessionId];
  }

  // TODO: non spring-ui only feature, will be removed in the future
  @portal
  private drawer = this._modalView.create({
    view: () => {
      // eslint-disable-next-line react-hooks/rules-of-hooks
      const { props } = useModalItemView<{ telephonySessionId: string }>();
      const { telephonySessionId } = props.payload!;

      return (
        <LeaveConferenceCall
          onEndCallForEveryOne={() => {
            this.endCall(telephonySessionId, false);
            this.closeDrawer();
          }}
          onLeaveCall={() => {
            this.endCall(telephonySessionId, true);
            this.closeDrawer();
          }}
          currentLocale={this._locale.currentLocale}
        />
      );
    },

    props: () => ({
      type: 'drawer',
      disableBackdropClick: false,
    }),
  });

  openDrawer(telephonySessionId: string) {
    this._modalView.open(this.drawer, {
      telephonySessionId: telephonySessionId,
    });
  }

  closeDrawer() {
    this._modalView.close(this.drawer);
  }

  constructor(
    private _preInsertCall: PreinsertCall,
    private _portManager: PortManager,
    private _toast: Toast,
    private _brand: Brand,
    private _client: Client,
    private _presence: Presence,
    private _accountInfo: AccountInfo,
    @inject('Subscription') private _subscription: Subscription,
    private _extensionInfo: ExtensionInfo,
    private _numberValidate: NumberValidate,
    private _regionSettings: RegionSettings,
    private _appFeatures: AppFeatures,
    private _modalView: ModalView,
    private _locale: Locale,
    @inject('Webphone') private _webphone: WebphoneLike,
    private _callingSettings: CallingSettings,
    @optional() private _clientInteraction?: ClientInteraction,
    @optional() private _analytics?: Analytics,
    @optional()
    private _availabilityMonitor?: AvailabilityMonitor,
    @optional('ActiveCallControlOptions')
    private _activeCallControlOptions?: ActiveCallControlOptions,
    @optional() private _router?: RouterPlugin,
  ) {
    super();
    if (this._portManager.shared) {
      this._portManager.onServer(() => {
        this.bindServerListener();
      });
    } else {
      this.bindServerListener();
    }

    if (process.env.THEME_SYSTEM === 'spring-ui') {
      this._preInsertCall.listenPreinsertFromWebphone();
    }

    this._webphone.useWebphoneMainTab();

    const filters: SubscriptionFilter[] = [
      subscriptionFilters.telephonySessions,
      subscriptionFilters.startRing,
      subscriptionFilters.stopRing,
    ];

    if (process.env.THEME_SYSTEM === 'spring-ui') {
      filters.push(subscriptionFilters.callAnsweredElsewhere);
      filters.push(subscriptionFilters.missedCalls);
    }

    this._subscription.register(this, {
      filters,
    });
  }

  fromCallAnsweredElsewhere = (telephonySessionId: string) => {
    return this._subscription
      .fromMessage$<TelephonySessionsCallAnsweredElsewhereEvent>(
        'call-answered-elsewhere',
      )
      .pipe(filter((data) => data.telephonySessionId === telephonySessionId));
  };

  fromMissedCalls = (telephonySessionId: string) => {
    return this._subscription
      .fromMessage$<TelephonySessionsMissedCallsEvent>('missed-calls')
      .pipe(filter((data) => data.telephonySessionId === telephonySessionId));
  };

  override async onInitOnce() {
    this._initRecoverySync();
  }

  override async onInit() {
    if (!this.hasPermission) return;
    this._rcCallControl = this._initRcCallControl();
    this._iniSubscription();

    await this.fetchData();
  }

  private _iniSubscription() {
    this._stopWatchingSubscription = watch(
      this,
      () =>
        this._subscription.message as
          | ExtensionTelephonySessionsEvent
          | undefined,
      (message) => this._handleSubscription(message),
    );
  }

  private _initRecoverySync() {
    const recoverFetch$ = merge(
      // After the WebSocket has been closed and re-established, the
      // subscription is recreated by WebSocketSubscription, but events during
      // the outage window are lost. Refetch active sessions so calls that
      // started or ended while disconnected are still tracked and logged.
      this._subscription.subscriptionRecovered$.pipe(
        tap(() => {
          this.logger.log(`subscription recovered`);
        }),
      ),
    ).pipe(tap(() => this.fetchData()));

    this.readyState$
      .pipe(
        switchMap((ready) =>
          ready ? fromWatchValue(this, () => this.hasPermission) : EMPTY,
        ),
        switchMap((hasPermission) => (hasPermission ? recoverFetch$ : EMPTY)),
        takeUntilAppDestroy,
      )
      .subscribe();
  }

  private _initRcCallControl() {
    const rcCallControl = new RingCentralCallControl({
      sdk: this._client.service,
      preloadDevices: false,
      preloadSessions: false,
      extensionInfo: {
        ...this._extensionInfo.info,
        account: this._accountInfo.info,
        // TODO: add info type in 'AccountInfo'
      } as any,
    });

    rcCallControl.on('new', (session: TelephonySession) => {
      this.logger.log(`new telephony session received`, {
        telephonySessionId: session.id,
      });
      this._newSessionHandler(session);
    });

    // TODO: should fix the issue about the WebRTC outbound call with wrong sequences of telephony sessions then call log section will not show issue

    return rcCallControl;
  }

  override onReset() {
    this._stopWatchingSubscription?.();
    this._stopWatchingSubscription = undefined;
    this.resetState();
  }

  @action
  resetState() {
    this.data.activeSessionId = null;
    this.data.busyTimestamp = 0;
    this.data.timestamp = 0;
    this.data.sessions = [];
  }

  @delegate('server')
  async fetchData() {
    if (!this._promise) {
      this._promise = this._fetchData();
    }
    await this._promise;
  }

  _clearTimeout() {
    if (this._timeoutId) clearTimeout(this._timeoutId);
  }

  private _handleSubscription(message?: ExtensionTelephonySessionsEvent) {
    if (message?.event && startRingEndPoint.test(message.event)) {
      const telephonySessionId = message.body?.telephonySessionId;

      if (telephonySessionId) {
        this.addRingMessage(telephonySessionId, message.body);
      }
    }
    if (message?.event && stopRingEndPoint.test(message.event)) {
      const telephonySessionId = message.body?.telephonySessionId;
      if (telephonySessionId) {
        this.removeRingMessage(telephonySessionId);
      }
    }
    if (message?.event && telephonySessionsEndPoint.test(message.event)) {
      if (!this.ready || !this.hasPermission || !message.body) {
        // Instrumentation: distinguishes "event arrived but dropped" from
        // "event never arrived" when investigating missed call logs.
        this.logger.warn(`telephony session event dropped`, {
          telephonySessionId: message.body?.telephonySessionId,
          partyStatus: (message.body as any)?.parties?.[0]?.status?.code,
          ready: this.ready,
          hasPermission: this.hasPermission,
          hasBody: !!message.body,
        });
        return;
      }
      message = checkRingOutCallDirection(message);
      const cloneMsg = JSON.parse(JSON.stringify(message));
      this._rcCallControl?.onNotificationEvent(cloneMsg);
    }
  }

  private _retry(t = this.timeToRetry) {
    this._clearTimeout();
    this._timeoutId = setTimeout(() => {
      this._timeoutId = null;
      if (!this.timestamp || Date.now() - this.timestamp > this.ttl) {
        this.fetchData();
      }
    }, t);
  }

  @delegate('server')
  private async _fetchData() {
    try {
      this.logger.log('fetchData');
      await this._syncData();

      this._promise = null;
    } catch (error) {
      this.logger.error('fetchData error', error);
      this._promise = null;

      this._retry();
    }
  }

  private async _syncData() {
    try {
      const activeCalls = this._presence.calls;
      await this._rcCallControl?.loadSessions(activeCalls);
      await this.updateActiveSessions();
      const sessions = this._rcCallControl?.sessions;
      if (sessions) {
        sessions.forEach((session) => {
          this._newSessionHandler(session);
        });
        this.logger.log('sync data success', {
          sessionsLength: sessions.length,
        });
      } else {
        this.logger.log('no active sessions found');
      }
    } catch (error) {
      this.logger.log('sync data error:', error);
      throw error;
    }
  }

  private _updateSessionsStatusHandler = async ({
    party,
  }: {
    party: Party;
  }) => {
    await this.updateActiveSessions();

    // spring-ui not handle those logic inside the active call control
    // TODO: remove those logic after all project switch to spring-ui
    if (process.env.THEME_SYSTEM !== 'spring-ui') {
      // setActiveSessionId on call answered
      if (party.status.code === PartyStatusCode.answered) {
        const telephonySession = this.sessions.find(
          (x) => x.party.id === party.id,
        );
        if (
          telephonySession &&
          telephonySession.telephonySessionId !== this.activeSessionId
        ) {
          this.setActiveSessionId(telephonySession.telephonySessionId);
        }
      }
    }
  };

  private _updateSessionsHandler = async () => {
    await this.updateActiveSessions();
  };

  @delegate('server')
  async updateActiveSessions() {
    const sessions = this._rcCallControl?.sessions || [];

    const callControlSessions = sessions
      .filter((session) => isConnectedCall(session))
      .map((session) => {
        const conferenceSessions = findConferenceParticipants(
          session,
          sessions,
          this._extensionInfo.info,
          process.env.THEME_SYSTEM === 'spring-ui'
            ? (_, partyId) => {
                return this._preInsertCall.checkParticipantStillExist(
                  session,
                  partyId,
                );
              }
            : undefined,
        );

        return normalizeToActiveCallControlSession(
          session,
          conferenceSessions,
          // only process data in new version app, old version keep original logic
          process.env.THEME_SYSTEM === 'spring-ui'
            ? this._numberValidate.getPartyExtensionNumber
            : undefined,
        );
      })
      .filter((session) =>
        this.skipConferenceCall ? !session.isConferenceCall : true,
      )
      .filter((session) => !this._mergingConferenceSessionIds.has(session.id));
    this._updateActiveSessions(JSON.parse(JSON.stringify(callControlSessions)));
  }

  @action
  private _updateActiveSessions(
    callControlSessions: ActiveCallControlSessionData[],
  ) {
    this.data.timestamp = Date.now();
    this.data.sessions = callControlSessions;
  }

  private _newSessionHandler(session: TelephonySession) {
    session.removeListener(
      CallControlEvents.status,
      this._updateSessionsStatusHandler,
    );
    session.removeListener(
      CallControlEvents.muted,
      this._updateSessionsHandler,
    );
    session.removeListener(
      CallControlEvents.recordings,
      this._updateSessionsHandler,
    );
    session.on(CallControlEvents.status, this._updateSessionsStatusHandler);
    session.on(CallControlEvents.muted, this._updateSessionsHandler);
    session.on(CallControlEvents.recordings, this._updateSessionsHandler);
    // Handle the session update at the end of function to reduce the probability of empty rc call
    // sessions
    this._updateSessionsHandler();
  }

  @action
  removeActiveSession() {
    this.data.activeSessionId = null;
  }

  setActiveSessionId(telephonySessionId: string) {
    if (!telephonySessionId || this.data.activeSessionId === telephonySessionId)
      return;

    this._setActiveSessionId(telephonySessionId);
  }

  @action
  private _setActiveSessionId(telephonySessionId: string) {
    this.data.activeSessionId = telephonySessionId;
  }

  private _getTrackEventName(name: string) {
    // in spring-ui always be same name
    if (process.env.THEME_SYSTEM === 'spring-ui') return name;

    // TODO: remove those logic after all project switch to spring-ui
    const currentPath = this._router?.currentPath;
    const CallLogSection = getRef(this).modules?.CallLogSection;
    const showCallLog = CallLogSection?.show;
    const showNotification = CallLogSection?.showNotification;

    if (showNotification) {
      return `${name}/Call notification page`;
    }
    if (showCallLog) {
      return `${name}/Call log page`;
    }
    if (currentPath === '/calls') {
      return `${name}/All calls page`;
    }
    if (currentPath.includes('/simplifycallctrl')) {
      return `${name}/Small call control`;
    }
    return name;
  }

  @action
  setCallControlBusyTimestamp() {
    this.data.busyTimestamp = Date.now();
  }

  @action
  clearCallControlBusyTimestamp() {
    this.data.busyTimestamp = 0;
  }

  private muteErrorHandle = async (error: any) => {
    // TODO: fix error handling with instanceof
    if (error.response && !error.response._text) {
      error.response._text = await error.response.clone().text();
    }
    if (conflictError(error)) {
      this._toast.warning({
        message: t('muteConflictError'),
      });
    } else if (!(await this._availabilityMonitor?.checkIfHAError(error))) {
      this._showGeneralError();
    }
  };

  @delegate('mainClient')
  private async muteWithWebphone(currentDeviceWebphoneId: string) {
    await this._webphone.mute(currentDeviceWebphoneId, this.muteErrorHandle);
  }

  @delegate('server')
  @track((that: ActiveCallControl) => [
    that._getTrackEventName(trackEvents.mute),
  ])
  async mute(telephonySessionId: string) {
    try {
      this.setCallControlBusyTimestamp();
      const currentDeviceWebphoneId =
        this._getCurrentDeviceCallsBySessionId(telephonySessionId);
      // if current device call, using webphone mute directly
      if (currentDeviceWebphoneId) {
        await this.muteWithWebphone(currentDeviceWebphoneId);
      }
      const session = this._getSessionById(telephonySessionId)!;
      await session.mute();
    } catch (error: any) {
      await this.muteErrorHandle(error);
    }
    this.clearCallControlBusyTimestamp();
  }

  @delegate('server')
  @track((that: ActiveCallControl) => [
    that._getTrackEventName(trackEvents.unmute),
  ])
  async unmute(telephonySessionId: string) {
    try {
      this.setCallControlBusyTimestamp();
      const currentDeviceWebphoneId =
        this._getCurrentDeviceCallsBySessionId(telephonySessionId);
      // if current device call, using webphone mute directly
      if (currentDeviceWebphoneId) {
        // No need to handle error here, webphone will handle it
        await this._webphone.unmute(currentDeviceWebphoneId);
      }
      const session = this._getSessionById(telephonySessionId)!;
      await session.unmute();
      this.clearCallControlBusyTimestamp();
    } catch (error: any) {
      // TODO: fix error handling with instanceof
      if (error.response && !error.response._text) {
        error.response._text = await error.response.clone().text();
      }
      if (conflictError(error)) {
        this._toast.warning({
          message: t('unMuteConflictError'),
        });
      } else if (!(await this._availabilityMonitor?.checkIfHAError(error))) {
        this._showGeneralError();
      }
      this.clearCallControlBusyTimestamp();
    }
  }

  async transferUnmuteHandler(telephonySessionId: string) {
    try {
      const session = this._getSessionById(telephonySessionId);
      if (session?.party?.muted) {
        await session.unmute();
      }
    } catch (error) {
      this.logger.error('transfer unmute error', error);
      // https://jira_domain/browse/NTP-1308
      // Unmute before transfer due to we can not sync the mute status after transfer.
    }
  }

  @delegate('server')
  @track((that: ActiveCallControl) => [
    that._getTrackEventName(trackEvents.record),
  ])
  async startRecord(telephonySessionId: string) {
    try {
      this.setCallControlBusyTimestamp();
      const session = this._getSessionById(telephonySessionId)!;
      const currentDeviceWebphoneId =
        this._getCurrentDeviceCallsBySessionId(telephonySessionId);
      // Call control record API failed when conference call(PLA-80490)
      // use webphone API instead
      if (currentDeviceWebphoneId && session.origin?.type === 'Conference') {
        await this._webphone.startRecord(currentDeviceWebphoneId);
      } else {
        const recordingId = this.getRecordingId(session);
        if (!recordingId) {
          await session.createRecord();
        } else {
          await session.resumeRecord(recordingId);
        }
      }
      this.clearCallControlBusyTimestamp();
      return true;
    } catch (error: any) {
      // TODO: fix error handling with instanceof
      this.clearCallControlBusyTimestamp();
      const { errors = [] } = (await error.response.clone().json()) || {};
      if (errors.length) {
        for (const error of errors) {
          this.logger.error('record fail:', error);
        }
        if (process.env.THEME_SYSTEM === 'spring-ui') {
          this._toast.danger({
            message: t('recordErrorWithoutCode'),
          });
          return;
        }
        this._toast.danger({
          message: t('recordError', {
            errorCode: errors[0].errorCode,
          }),
        });
      }
    }
  }

  getRecordingId(session: TelephonySession) {
    const recording = session.recordings[0];
    const recodingId = recording && recording.id;
    return recodingId;
  }

  activeCallTelephonyIdChange$ = fromWatch(
    this,
    () => this.activeSession?.telephonySessionId,
  ).pipe(share());

  sessionsMap$ = fromWatchValue(this, () => this.sessionsMap).pipe(share());

  private bindServerListener() {
    // TODO: old version app, will be removed in the future
    if (process.env.THEME_SYSTEM !== 'spring-ui') {
      fromWatch(this, () => this.activeCallTelephonyIdChange$)
        .pipe(
          tap(() => this.closeDrawer()),
          takeUntilAppDestroy,
        )
        .subscribe();

      return;
    }

    this._preInsertCall.listenPreinsertServerHandler(this.sessionsMap$, {
      dropTelephonySession: async (telephonySessionId) => {
        await this._getSessionById(telephonySessionId)?.drop();
      },
    });
  }

  private stopRecordErrorHandle = async (error: any) => {
    this.logger.log('stop record error:', error);

    this._toast.danger({
      message: t('pauseRecordError'),
    });
  };

  @delegate('mainClient')
  private async stopRecordWithWebphone(currentDeviceWebphoneId: string) {
    await this._webphone.stopRecord(
      currentDeviceWebphoneId,
      this.stopRecordErrorHandle,
    );
  }

  @delegate('server')
  @track((that: ActiveCallControl) => [
    that._getTrackEventName(trackEvents.stopRecord),
  ])
  async stopRecord(telephonySessionId: string) {
    try {
      this.setCallControlBusyTimestamp();
      const session = this._getSessionById(telephonySessionId)!;
      const currentDeviceWebphoneId =
        this._getCurrentDeviceCallsBySessionId(telephonySessionId);
      // if current device call, using webphone record directly
      if (currentDeviceWebphoneId && session.origin?.type === 'Conference') {
        await this.stopRecordWithWebphone(currentDeviceWebphoneId);
      } else {
        const recordingId = this.getRecordingId(session);
        await session.pauseRecord(recordingId);
      }
    } catch (error) {
      await this.stopRecordErrorHandle(error);
    }
    this.clearCallControlBusyTimestamp();
  }

  private _hangUpErrorHandle = async (error: any) => {
    // TODO: fix error handling with instanceof
    this.logger.error('hangup error', error);
    if (!(await this._availabilityMonitor?.checkIfHAError(error))) {
      this._showGeneralError();
    }
  };

  @delegate('mainClient')
  private async _hangupWithWebphone(currentDeviceWebphoneId: string) {
    await this._webphone.hangup(
      currentDeviceWebphoneId,
      this._hangUpErrorHandle,
    );
  }

  @delegate('server')
  @track((that: ActiveCallControl) => [
    that._getTrackEventName(trackEvents.hangup),
  ])
  async checkIfConferenceCall(telephonySessionId: string) {
    const session = this._getSessionById(telephonySessionId)!;
    return checkIfConferenceCall(session);
  }

  //TODO refactor to move leave conf as host as separate optional module
  @delegate('server')
  async hangUp(telephonySessionId: string, hangupOnlyHost?: boolean) {
    if (process.env.THEME_SYSTEM !== 'spring-ui') {
      const isConferenceCall =
        await this.checkIfConferenceCall(telephonySessionId);
      const enableLeaveConferenceAsHost = this.enableLeaveConferenceAsHost;

      // isLeaveConferenceAsHostEnabled
      if (isConferenceCall && enableLeaveConferenceAsHost) {
        this.openDrawer(telephonySessionId);
        return;
      }
    }
    await this.endCall(telephonySessionId, hangupOnlyHost);
  }

  @delegate('server')
  async endCall(telephonySessionId: string, hangupOnlyHost?: boolean) {
    // TODO: when the call is preinsert call, should wait the call connected, then hangup in the background
    try {
      this.setCallControlBusyTimestamp();
      const currentDeviceWebphoneId =
        this._getCurrentDeviceCallsBySessionId(telephonySessionId);
      const session = this._getSessionById(telephonySessionId)!;
      const isConferenceCall =
        await this.checkIfConferenceCall(telephonySessionId);
      if (isConferenceCall && hangupOnlyHost) {
        session.removeParty(session.party.id, { keepConferenceAlive: true });
        return;
      }

      // if current device call, using webphone mute directly
      if (currentDeviceWebphoneId) {
        this.logger.log(`end call with webphone`);
        await this._hangupWithWebphone(currentDeviceWebphoneId);
      } else {
        await session.drop();
      }

      this._onCallEndFunc?.();
      // in spring-ui, when end call, the list will refresh, so no need to sleep here
      if (process.env.THEME_SYSTEM !== 'spring-ui') {
        // avoid hung up sync slow and user click multiple times, because the call state will sync with socket will take a while.
        await sleep(800);
      }
    } catch (error: any) {
      await this._hangUpErrorHandle(error);
    }
    this.clearCallControlBusyTimestamp();
  }

  @delegate('server')
  @track((that: ActiveCallControl) => [
    that._getTrackEventName(trackEvents.voicemail),
  ])
  async reject(telephonySessionId: string) {
    try {
      this.setCallControlBusyTimestamp();

      const session = this._getSessionById(telephonySessionId)!;
      // !If is a queue call, ignore is performed
      if (session.party.queueCall) {
        return await this.ignore(telephonySessionId);
      }

      this.logger.log(`to voicemail with session`);
      await session.toVoicemail();
      this.clearCallControlBusyTimestamp();
    } catch (error: any) {
      // TODO: fix error handling with instanceof
      if (!(await this._availabilityMonitor?.checkIfHAError(error))) {
        this._showGeneralError();
      }
      this.clearCallControlBusyTimestamp();
    }
  }

  @delegate('mainClient')
  private async _switch(telephonySessionId: string) {
    try {
      await this.transferUnmuteHandler(telephonySessionId);
      const activeCall = this._presence.calls.find(
        (call) => call.telephonySessionId === telephonySessionId,
      )!;
      await this._webphone.switchCall(
        activeCall as any,
        this._regionSettings.homeCountryId,
      );
      return this.getSession(telephonySessionId)?.sessionId;
    } catch (error: any) {
      // TODO: fix error handling with instanceof
      if (!(await this._availabilityMonitor?.checkIfHAError(error))) {
        this._showGeneralError();
      }
    }
  }

  @delegate('server')
  @track((that: ActiveCallControl) => [
    that._getTrackEventName(trackEvents.confirmSwitch),
  ])
  async switch(telephonySessionId: string) {
    this.setCallControlBusyTimestamp();
    const switchedSessionId = await this._switch(telephonySessionId);
    this.clearCallControlBusyTimestamp();
    if (switchedSessionId) {
      this._onCallSwitchedFunc?.(switchedSessionId);
    }

    return switchedSessionId;
  }

  private holdErrorHandle = async (error: any) => {
    // TODO: fix error handling with instanceof
    if (error.response && !error.response._text) {
      error.response._text = await error.response.clone().text();
    }
    if (conflictError(error)) {
      this._toast.warning({
        message: t('holdConflictError'),
      });
    } else if (!(await this._availabilityMonitor?.checkIfHAError(error))) {
      this._showGeneralError();
    }
  };

  @delegate('mainClient')
  private async holdWithWebphone(currentDeviceWebphoneId: string) {
    await this._webphone.hold(currentDeviceWebphoneId, this.holdErrorHandle);
  }

  @delegate('server')
  @track((that: ActiveCallControl) => [
    that._getTrackEventName(trackEvents.hold),
  ])
  async hold(telephonySessionId: string) {
    this.setCallControlBusyTimestamp();
    try {
      const session = this._getSessionById(telephonySessionId)!;
      const currentDeviceWebphoneId =
        this._getCurrentDeviceCallsBySessionId(telephonySessionId);
      // if current device call, using webphone directly
      if (currentDeviceWebphoneId) {
        await this.holdWithWebphone(currentDeviceWebphoneId);
      } else {
        await session.hold();
      }
    } catch (error: any) {
      this.holdErrorHandle(error);
    }
    this.clearCallControlBusyTimestamp();
  }

  private unholdErrorHandle = async (error: any) => {
    // TODO: fix error handling with instanceof
    if (error.response && !error.response._text) {
      error.response._text = await error.response.clone().text();
    }
    if (conflictError(error)) {
      this._toast.warning({
        message: t('unHoldConflictError'),
      });
    } else if (!(await this._availabilityMonitor?.checkIfHAError(error))) {
      this._showGeneralError();
    }
  };

  @delegate('mainClient')
  private async _unholdWithWebphone(currentDeviceWebphoneId: string) {
    const session = this._webphone.sessions.find(
      (item) => item.id === currentDeviceWebphoneId,
    );
    if (session?.isOnHold) {
      await this._webphone.unhold(
        currentDeviceWebphoneId,
        this.unholdErrorHandle,
      );
      return true;
    }
    return false;
  }

  @delegate('server')
  @track((that: ActiveCallControl) => [
    that._getTrackEventName(trackEvents.unhold),
  ])
  async unhold(telephonySessionId: string) {
    this.setCallControlBusyTimestamp();
    try {
      const currentDeviceWebphoneId =
        this._getCurrentDeviceCallsBySessionId(telephonySessionId);
      let result: boolean | undefined;
      // if current device call, using webphone directly
      if (currentDeviceWebphoneId) {
        result = await this._unholdWithWebphone(currentDeviceWebphoneId);
      }
      if (!currentDeviceWebphoneId || !result) {
        const session = this._getSessionById(telephonySessionId)!;
        await session.unhold();
      }

      // spring-ui not handle those logic inside the active call control
      // TODO: remove those logic after all project switch to spring-ui
      if (process.env.THEME_SYSTEM !== 'spring-ui') {
        this.setActiveSessionId(telephonySessionId);
      }
    } catch (error: any) {
      await this.unholdErrorHandle(error);
    }
    this.clearCallControlBusyTimestamp();
  }

  @delegate('mainClient')
  private async _replyWithMessage(
    params: ReplyWithTextParams,
    currentDeviceWebphoneId: string,
  ) {
    if (params.replyWithText === '') {
      this._toast.danger({ message: t('replyEmptyError'), ttl: 3000 });
      return;
    }

    const webphoneReplyOption = getWebphoneReplyMessageOption(params);
    try {
      const result = await this._webphone.replyWithMessage(
        currentDeviceWebphoneId,
        webphoneReplyOption,
      );
      if (result) {
        this._toast.success({ message: t('replyCompleted') });
      }
    } catch (error) {
      this.logger.error('replyWithMessage error', error);
      this._showGeneralError();
    }
  }

  @delegate('server')
  @track((_, params: ReplyWithTextParams) => {
    return [
      trackEvents.executionReplyWithMessage,
      {
        'message type': params.replyWithPattern ? 'Pattern' : 'Custom',
      },
    ];
  })
  async replyWithMessage(
    params: ReplyWithTextParams,
    telephonySessionId: string,
  ) {
    this.setCallControlBusyTimestamp();
    const session = this._getSessionById(telephonySessionId);
    if (!session) {
      return false;
    }
    const currentDeviceWebphoneId =
      this._getCurrentDeviceCallsBySessionId(telephonySessionId);
    try {
      await this._replyWithMessage(params, currentDeviceWebphoneId);
    } finally {
      this.clearCallControlBusyTimestamp();
    }
  }

  @delegate('server')
  async toVoicemail(voicemailId: string, telephonySessionId: string) {
    if (this.isTransferPending(telephonySessionId)) return false;
    this.setTransferPending(telephonySessionId, true);
    try {
      const session = this._getSessionById(telephonySessionId);
      if (!session) {
        return false;
      }
      await session.transfer({ voicemail: voicemailId });
      this._toast.success({ message: t('transferCompleted') });
      return true;
    } catch (error) {
      this.logger.error('toVoicemail error', error);
      this._toast.warning({ message: t('toVoiceMailError') });
      return false;
    } finally {
      this.setTransferPending(telephonySessionId, false);
    }
  }

  @delegate('server')
  @track(
    trackEvents.transferCompleteTransfer,
    process.env.THEME_SYSTEM === 'spring-ui',
  )
  async completeWarmTransfer(telephonySession: string) {
    try {
      this.setCallControlBusyTimestamp();

      const { isOriginal, relatedTelephonySessionId } =
        this.transferCallMapping[telephonySession];

      const session = this._getSessionById(
        isOriginal ? telephonySession : relatedTelephonySessionId,
      )!;
      const transferSession = this._getSessionById(
        isOriginal ? relatedTelephonySessionId : telephonySession,
      );

      if (!transferSession) {
        return false;
      }
      await session.bridge({
        telephonySessionId: transferSession.id,
        partyId: transferSession.party.id,
      });
      this.clearCallControlBusyTimestamp();
      this._toast.success({ message: t('transferCompleted') });
    } catch (error) {
      this.logger.error('warmTransfer error', error);
      this._showGeneralError();
      this.clearCallControlBusyTimestamp();
    }
  }

  @delegate('server')
  @track(trackEvents.transfer)
  async transfer(transferNumber: string, telephonySessionId: string) {
    if (this.isTransferPending(telephonySessionId)) return false;
    this.setTransferPending(telephonySessionId, true);
    try {
      const phoneNumber = await this.getValidPhoneNumber(transferNumber);
      if (phoneNumber) {
        const session = this._getSessionById(telephonySessionId)!;
        const params: { phoneNumber?: string; extensionNumber?: string } = {};
        if (phoneNumber.startsWith('+')) {
          params.phoneNumber = phoneNumber;
        } else {
          params.extensionNumber = phoneNumber;
        }
        await session.transfer(params);
        this._toast.success({
          message: t('transferCompleted'),
        });
        return true;
      }
    } catch (error: any) {
      // TODO: fix error handling with instanceof
      if (!(await this._availabilityMonitor?.checkIfHAError(error))) {
        this._toast.warning({ message: t('transferError') });
      }
    } finally {
      this.setTransferPending(telephonySessionId, false);
    }
    return false;
  }

  async getValidPhoneNumber(phoneNumber: string, withMainNumber?: boolean) {
    let validPhoneNumber: string | undefined;
    if (!this._permissionCheck) {
      const validatedResult = validateNumbers({
        allowRegionSettings: !!this._brand.brandConfig.allowRegionSettings,
        areaCode: this._regionSettings.areaCode,
        countryCode: this._regionSettings.countryCode,
        phoneNumbers: [phoneNumber],
      });
      validPhoneNumber = validatedResult[0];
    } else {
      const isEDPEnabled = this._appFeatures?.isEDPEnabled;
      const validatedResult = isEDPEnabled
        ? this._numberValidate.validate([phoneNumber])
        : await this._numberValidate.validateNumbers([phoneNumber]);

      if (!validatedResult.result) {
        this._numberValidate.handleValidateToasts(validatedResult);

        return;
      }

      if (isEDPEnabled) {
        const parsedNumbers = await this._numberValidate.parseNumbers([
          phoneNumber,
        ]);
        validPhoneNumber =
          parsedNumbers?.[0].availableExtension ??
          parsedNumbers?.[0].parsedNumber;
      } else {
        validPhoneNumber = (validatedResult as ValidateParsingResult)
          .numbers?.[0]?.e164;
      }
    }

    let result = validPhoneNumber;
    if (withMainNumber && validPhoneNumber?.indexOf('+') === -1) {
      result = [this._accountInfo.mainCompanyNumber, validPhoneNumber].join(
        '*',
      );
    }

    return result;
  }

  @delegate('server')
  async flip(flipValue: string, telephonySessionId: string) {
    try {
      this.setCallControlBusyTimestamp();
      const session = this._getSessionById(telephonySessionId)!;
      await session.flip({ callFlipId: flipValue });
      this.clearCallControlBusyTimestamp();
    } catch (error) {
      this.logger.error('flip error', error);
      this.clearCallControlBusyTimestamp();
      throw error;
    }
  }

  private async _validateForwardNumber(forwardNumber: string) {
    if (!this._permissionCheck) {
      return validateNumbers({
        allowRegionSettings: this._brand.brandConfig.allowRegionSettings!,
        areaCode: this._regionSettings.areaCode,
        countryCode: this._regionSettings.countryCode,
        phoneNumbers: [forwardNumber],
      })[0];
    }

    return validateForwardTarget(
      forwardNumber,
      this._numberValidate,
      this._appFeatures?.isEDPEnabled,
    );
  }

  @delegate('server')
  @track((that: ActiveCallControl) => [
    that._getTrackEventName(trackEvents.confirmForward),
  ])
  async forward(forwardNumber: string, telephonySessionId: string) {
    if (this.isTransferPending(telephonySessionId)) return;
    const session = this._getSessionById(telephonySessionId);
    if (!session) {
      return false;
    }
    this.setTransferPending(telephonySessionId, true);
    try {
      const validPhoneNumber = await this._validateForwardNumber(forwardNumber);
      if (validPhoneNumber === false) return false;
      if (!validPhoneNumber) return;

      const currentDeviceWebphoneId =
        this._getCurrentDeviceCallsBySessionId(telephonySessionId);
      if (!currentDeviceWebphoneId) {
        return await session.forward(
          forwardNumber.length > 5
            ? { phoneNumber: forwardNumber }
            : { extensionNumber: forwardNumber },
        );
      }
      const result = await this._webphone.forward(
        currentDeviceWebphoneId,
        validPhoneNumber,
      );
      if (result === false) return false;
      this._toast.success({
        message: t('forwardSuccess'),
      });
      if (typeof this._onCallEndFunc === 'function') {
        this._onCallEndFunc();
      }
      return true;
    } catch (e) {
      this.logger.error('forward failed', e);
      if ((e as { code?: string } | null)?.code === 'outcomeUnknown') {
        this._toast.warning({ message: t('forwardUnconfirmed') });
        return;
      }
      this._toast.warning({
        message: t('failWithoutStatusCode', {
          brandName: this._brand.name,
        }),
      });
      return false;
    } finally {
      this.setTransferPending(telephonySessionId, false);
    }
  }

  // DTMF handing by webphone session temporary, due to rc call session doesn't support currently
  @delegate('server')
  async sendDTMF(dtmfValue: string, telephonySessionId: string) {
    try {
      const currentDeviceWebphoneId =
        this._getCurrentDeviceCallsBySessionId(telephonySessionId);
      // if current device call, using webphone directly
      if (currentDeviceWebphoneId) {
        await this._webphone.sendDTMF(dtmfValue, currentDeviceWebphoneId);
      }
    } catch (error) {
      this.logger.log('send dtmf error', error);
      throw error;
    }
  }

  @action
  setPickUpCallData(data: IPickUpCallDataMap) {
    this.pickUpCallDataMap = { ...data };
  }

  @delegate('server')
  private async _answer(telephonySessionId: string, needPickupCall = false) {
    try {
      this.setCallControlBusyTimestamp();

      const currentDeviceWebphoneId =
        this._getCurrentDeviceCallsBySessionId(telephonySessionId);

      // if current device call, using webphone directly
      if (currentDeviceWebphoneId && !needPickupCall) {
        await this._webphone.answer(currentDeviceWebphoneId);
      } else {
        const data = this.pickUpCallDataMap[telephonySessionId];
        await this.pickUpCall(telephonySessionId, data);
      }
    } finally {
      this.clearCallControlBusyTimestamp();
    }
  }

  public async pickUpCall(
    telephonySessionId: string,
    data?: IPickUpCallParams,
  ) {
    const session = this.ringMessages[telephonySessionId] ?? {};
    await this._webphone.pickupInboundCall(
      data ?? {
        serverId: session.serverId!,
        sessionId: session.sessionId!,
        telephonySessionId: session.telephonySessionId!,
        // @ts-ignore
        toNumber: session.to!,
        // @ts-ignore
        fromNumber: session.from!,
      },
    );
  }

  @track((that: ActiveCallControl) => [
    that._getTrackEventName(trackEvents.answer),
  ])
  async answer(telephonySessionId: string) {
    await this._ensureCurrentClientForAnswer();
    const currentDeviceWebphoneId =
      this._getCurrentDeviceCallsBySessionId(telephonySessionId);
    let needPickupCall: boolean | undefined = false;
    if (currentDeviceWebphoneId) {
      needPickupCall = await this._webphone.switchWebphoneInstance();
    }
    try {
      await this._answer(telephonySessionId, needPickupCall);
    } catch (error) {
      this.logger.log('answer failed.', error);
    }
  }

  @track((that: ActiveCallControl) => [
    that._getTrackEventName(trackEvents.holdAndAnswer),
  ])
  async answerAndHold(telephonySessionId: string) {
    await this._ensureCurrentClientForAnswer();
    const currentDeviceWebphoneId =
      this._getCurrentDeviceCallsBySessionId(telephonySessionId);
    let needPickupCall: boolean | undefined = false;
    if (currentDeviceWebphoneId) {
      needPickupCall = await this._webphone.switchWebphoneInstance();
    }
    // currently, the logic is same as answer
    try {
      await this._answer(telephonySessionId, needPickupCall);
    } catch (error) {
      this.logger.log('answer hold failed.', error);
    }
  }

  @delegate('server')
  @track((that: ActiveCallControl) => [
    that._getTrackEventName(trackEvents.ignore),
  ])
  async ignore(telephonySessionId: string) {
    const currentDeviceWebphoneId =
      this._getCurrentDeviceCallsBySessionId(telephonySessionId);
    if (!currentDeviceWebphoneId) {
      this.logger.log('not in current device, not able to ignore.');
      return;
    }

    this.setCallControlBusyTimestamp();

    try {
      const session = this._getSessionById(telephonySessionId)!;
      await this._webphone.reject(currentDeviceWebphoneId);
      this.onCallIgnoreFunc?.(session.party.id);
      // hack for update sessions, then incoming call log page can re-render
      setTimeout(async () => await this.updateActiveSessions(), 0);
    } catch (error) {
      this.logger.log('ignore failed.', error);
    }

    this.clearCallControlBusyTimestamp();
  }

  async answerAndEnd(telephonySessionId: string, needPickupCall = false) {
    await this._ensureCurrentClientForAnswer();
    await this._answerAndEndOnServer(telephonySessionId, needPickupCall);
  }

  @delegate('server')
  @track((that: ActiveCallControl) => [
    that._getTrackEventName(trackEvents.endAndAnswer),
  ])
  private async _answerAndEndOnServer(
    telephonySessionId: string,
    needPickupCall = false,
  ) {
    try {
      if (this.busy) return;
      const currentActiveCalls = this._rcCallControl!.sessions.filter((s) => {
        const currentDeviceWebphoneId = this._getCurrentDeviceCallsBySessionId(
          s.id,
        );
        return (
          s.id !== telephonySessionId &&
          currentDeviceWebphoneId &&
          (s.party?.status?.code === PartyStatusCode.answered ||
            (s.party?.direction === callDirection.outbound &&
              s.party?.status?.code === PartyStatusCode.proceeding))
        );
      });
      for (const s of currentActiveCalls) {
        await this.hangUp(s.id);
      }

      await this._answer(telephonySessionId, needPickupCall);
    } catch (error) {
      this.logger.error('answer and end fail.', error);
    }
  }

  private async _ensureCurrentClientForAnswer() {
    try {
      await this._clientInteraction?.ensureCurrentClient();
    } catch (error) {
      this.logger.warn('current client interaction claim failed', { error });
    }
  }

  // TODO: after full migrate to spring-ui, can remove the condition
  // only spring-ui track at root, others track from view
  @delegate('server')
  @track(trackEvents.transferAskFirst, process.env.THEME_SYSTEM === 'spring-ui')
  async startWarmTransfer(transferNumber: string, telephonySessionId: string) {
    try {
      this.setCallControlBusyTimestamp();
      const toNumber = await this.getValidPhoneNumber(transferNumber);
      if (!toNumber) {
        throw new Error('Invalid phone number');
      }
      return this.makeCall({
        toNumber,
        transferSessionId: telephonySessionId,
      });
    } catch (error) {
      this.logger.log('start warm transfer failed.', error);
      this._toast.danger({
        message: t('somethingWentWrong'),
      });
    } finally {
      this.clearCallControlBusyTimestamp();
    }
  }

  @action
  setWarmTransferMapping(originalId: string, transferredId: string) {
    this.transferCallMapping[originalId] = {
      relatedTelephonySessionId: transferredId,
      isOriginal: true,
    };
    this.transferCallMapping[transferredId] = {
      relatedTelephonySessionId: originalId,
      isOriginal: false,
    };
  }

  @action
  cleanCurrentWarmTransferData(cleanCalls: ICall[]) {
    cleanCalls.forEach((call) => {
      const telephonySessionId = call.telephonySessionId!;
      const transferringData = this.transferCallMapping[telephonySessionId];

      if (transferringData) {
        this.logger.log(`clean not exist warm transfer call`, {
          telephonySessionId,
          ...transferringData,
        });

        delete this.transferCallMapping[call.telephonySessionId!];
        delete this.transferCallMapping[
          transferringData.relatedTelephonySessionId
        ];
      }
    });
  }

  // TODO: similar logic in apps/micro-phone/src/app/services/Call/Call.ts:475 should unify
  private async getDefaultFromNumber() {
    const isWebphone = this._callingSettings.isWebphoneMode;

    if (isWebphone) {
      return this._callingSettings.fromNumber;
    }

    const theFromNumber = this._callingSettings.myLocation;

    if (theFromNumber && theFromNumber.length > 0) {
      const [formatted] =
        (await this._numberValidate.parseNumbers([theFromNumber])) || [];
      return formatted?.parsedNumber;
    }

    return undefined;
  }

  @delegate('server')
  async makeCall(params: ModuleMakeCallParams) {
    try {
      // pre-push a call into all call
      const result = await this._webphone.makeCall({
        fromNumber:
          params.fromNumber || (await this.getDefaultFromNumber()) || undefined,
        homeCountryId: params.homeCountryId!,
        toNumber: params.toNumber!,
      });

      if (result && result.id && params.transferSessionId) {
        this._watchWebphoneSessionPartyData(
          result.id,
          params.transferSessionId,
        );
      }
      return result;
    } catch (error) {
      this.logger.log('make call fail.', error);
    }

    return null;
  }

  @delegate('mainClient')
  private async _watchWebphoneSessionPartyData(
    webphoneSessionId: string,
    transferSessionId?: string,
  ) {
    this._webphone.sessions$
      .pipe(
        filter((sessions) =>
          sessions.some(
            (session) =>
              session.id === webphoneSessionId &&
              Boolean(session.partyData?.sessionId),
          ),
        ),
        take(1),
      )
      .subscribe((sessions) => {
        const session = sessions.find((item) => item.id === webphoneSessionId);
        const telephonySessionId = session?.partyData?.sessionId;
        if (telephonySessionId) {
          void this._onWebphoneSessionProgress(
            telephonySessionId,
            transferSessionId,
          );
        }
      });
  }

  /**
   * merge two calls into a conference
   *
   * @returns the conference telephonySessionId
   */
  @delegate('server')
  async mergeCalls(
    telephonySessionId: string,
    telephonySessionIdToMergeWith: string,
  ): Promise<string | undefined> {
    const session = this._getSessionById(telephonySessionId);
    const mergeWithSession = this._getSessionById(
      telephonySessionIdToMergeWith,
    );
    if (!session || !mergeWithSession) {
      this.logger.log(
        'mergeCalls: session not found',
        !session,
        !mergeWithSession,
      );
      return;
    }

    const sourceSession = this.getSession(telephonySessionId);
    const mergeWithSessionData = this.getSession(telephonySessionIdToMergeWith);
    if (
      (sourceSession &&
        sourceSession.conferenceParticipants.length >=
          MAXIMUM_CONF_PARTICIPANTS) ||
      (mergeWithSessionData &&
        mergeWithSessionData.conferenceParticipants.length >=
          MAXIMUM_CONF_PARTICIPANTS)
    ) {
      this._toast.danger({
        message: t('tooManyParticipants'),
      });
      return;
    }

    // https://developers.ringcentral.com/guide/voice/conference
    if (
      session.origin.type !== CONFERENCE_ORIGIN_TYPE &&
      mergeWithSession.origin.type !== CONFERENCE_ORIGIN_TYPE
    ) {
      let mergingConferenceSessionId: string | undefined;
      try {
        this.setCallControlBusyTimestamp();
        const conferenceSession = await this._createConferenceSession();

        if (process.env.THEME_SYSTEM === 'spring-ui') {
          mergingConferenceSessionId = conferenceSession.id as string;
        }

        await conferenceSession.bringInParty({
          partyId: session.party.id,
          sessionId: session.sessionId,
        });
        this.logger.log(`bringInParty`, session);
        // pre inset the session to avoid the that show in end call
        if (process.env.THEME_SYSTEM === 'spring-ui') {
          this._preInsertCall.setPreinsert(session.id, 'bringInParty');
        }

        await conferenceSession.bringInParty({
          partyId: mergeWithSession.party.id,
          sessionId: mergeWithSession.sessionId,
        });
        this.logger.log(`bringInParty`, mergeWithSession);

        if (process.env.THEME_SYSTEM === 'spring-ui') {
          this._preInsertCall.setPreinsert(mergeWithSession.id, 'bringInParty');
        }

        this._toast.success({
          message: t('callsMerged'),
        });

        return conferenceSession.id as string;
      } catch (err) {
        this.logger.log('error in mergeCalls', err);

        this._toast.danger({
          message: t('somethingWentWrong'),
        });
      } finally {
        if (mergingConferenceSessionId) {
          this._mergingConferenceSessionIds.delete(mergingConferenceSessionId);
          await this._updateSessionsHandler();
        }
        this.clearCallControlBusyTimestamp();
      }
      return;
    }
    try {
      this.setCallControlBusyTimestamp();

      const conferenceSessionId = await this.addPartyToSession(
        session,
        mergeWithSession,
      );

      this._toast.success({
        message: t('callsMerged'),
      });
      return conferenceSessionId;
    } catch (err) {
      this.logger.log('error in mergeCalls one', err);
      this._toast.danger({
        message: t('somethingWentWrong'),
      });
    } finally {
      this.clearCallControlBusyTimestamp();
    }
  }

  private async addPartyToSession(
    session: TelephonySession,
    mergeWithSession: TelephonySession,
  ) {
    if (session.origin.type === CONFERENCE_ORIGIN_TYPE) {
      await session.bringInParty({
        partyId: mergeWithSession.party.id,
        sessionId: mergeWithSession.id,
      });

      if (process.env.THEME_SYSTEM === 'spring-ui') {
        this._preInsertCall.setPreinsert(mergeWithSession.id, 'bringInParty');
      }
      return session.id;
    }

    if (mergeWithSession.origin.type === CONFERENCE_ORIGIN_TYPE) {
      await mergeWithSession.bringInParty({
        partyId: session.party.id,
        sessionId: session.id,
      });
      if (process.env.THEME_SYSTEM === 'spring-ui') {
        this._preInsertCall.setPreinsert(session.id, 'bringInParty');
      }

      return mergeWithSession.id;
    }
  }

  private async _createConferenceSession() {
    const conferenceSession = await this._rcCallControl!.createConference();
    // hide the new conference session from the session list until the
    // merge in mergeCalls completes, it only becomes a merged call after
    // the parties are brought in
    if (process.env.THEME_SYSTEM === 'spring-ui') {
      this._mergingConferenceSessionIds.add(conferenceSession.id);
    }
    try {
      const voiceCallToken = conferenceSession.data.voiceCallToken;
      await this._initConferenceVoiceCall(voiceCallToken);
    } catch (error) {
      this._mergingConferenceSessionIds.delete(conferenceSession.id);
      throw error;
    }
    return conferenceSession;
  }

  @delegate('server')
  async _initConferenceVoiceCall(voiceCallToken: string) {
    const webphoneSession = await this.makeCall({
      toNumber: voiceCallToken,
      homeCountryId: this._regionSettings.homeCountryId,
    });

    if (webphoneSession) {
      // Wait for the conference webphone session to be accepted
      await this._waitForWebphoneSessionAccepted(webphoneSession.id);
    }

    return webphoneSession;
  }

  @delegate('mainClient')
  async _waitForWebphoneSessionAccepted(webphoneSessionId: string) {
    if (
      !this._webphone.sessions.some(
        (session) => session.id === webphoneSessionId,
      )
    ) {
      throw new Error('conferencing session not found');
    }

    return this._waitForWebphoneSessionEvents(webphoneSessionId);
  }

  private _waitForWebphoneSessionEvents(webphoneSessionId: string) {
    return new Promise<string>((resolve, reject) => {
      let settled = false;

      const cleanup = () => {
        clearTimeout(timeoutId);
        unsubscribeStart();
        unsubscribeEnd();
      };
      const settle = (error?: Error) => {
        if (settled) return;
        settled = true;
        cleanup();
        if (error) reject(error);
        else resolve(webphoneSessionId);
      };

      const unsubscribeStart = this._webphone.onCallStart((session) => {
        if (session.id === webphoneSessionId) settle();
      });
      // V1 callback stays until V1 retirement; callEvents$ migration deferred.
      const unsubscribeEnd = this._webphone.onCallEnd(
        // NOSONAR
        (session) => {
          if (session.id === webphoneSessionId) {
            this.logger.log(
              '[waitForWebphoneSessionAccepted] call ended',
              session,
            );
            settle(new Error('conferencing failed'));
          }
        },
      );
      const timeoutId = setTimeout(() => {
        this.logger.log('[waitForWebphoneSessionAccepted] timeout');
        settle(new Error('conferencing timeout'));
      }, DEFAULT_CONF_ACCEPT_TIMEOUT);

      const currentSession = this._webphone.sessions.find(
        (session) => session.id === webphoneSessionId,
      );
      if (currentSession?.callStatus === sessionStatus.connected) {
        settle();
      }
      if (currentSession?.callStatus === sessionStatus.finished) {
        settle(new Error('conferencing failed'));
      }
    });
  }

  @delegate('server')
  @track(trackEvents.clickConfirmRemoveParticipant)
  async removeConferenceParticipant(
    telephonySessionId: string,
    removedPartyId: string,
  ) {
    try {
      this.setCallControlBusyTimestamp();
      const confSession = this._getSessionById(telephonySessionId)!;
      await confSession.removeParty(removedPartyId);

      if (process.env.THEME_SYSTEM === 'spring-ui') {
        await this._preInsertCall.setPreinsert(
          createConferenceParticipantRemovalId(
            telephonySessionId,
            removedPartyId,
          ),
          'partyRemoved',
        );
        await this.updateActiveSessions();
      }
    } catch (error) {
      this.logger.log('removeConferenceParticipant error', error);
      this._toast.danger({
        message: t('somethingWentWrong'),
      });
    } finally {
      this.clearCallControlBusyTimestamp();
    }
  }

  @delegate('server')
  private async _onWebphoneSessionProgress(
    telephonySessionId: string,
    transferSessionId?: string,
  ) {
    // For SpringUI: Always set warm transfer mapping if transferSessionId is provided
    // Keep original logic for other projects
    if (process.env.THEME_SYSTEM === 'spring-ui') {
      if (telephonySessionId && transferSessionId) {
        this.setWarmTransferMapping(transferSessionId, telephonySessionId);
      }
    } else {
      // spring-ui not handle those logic inside the active call control
      // TODO: remove those logic after all project switch to spring-ui
      if (this.activeSessionId !== telephonySessionId) {
        this.setActiveSessionId(telephonySessionId);

        if (transferSessionId) {
          this.setWarmTransferMapping(transferSessionId, telephonySessionId);
        }
      }
    }
  }

  /**
   * get active session by telephonySessionId
   */
  getActiveSession(telephonySessionId: string | null) {
    if (!telephonySessionId) {
      return undefined;
    }
    return this.activeSessions[telephonySessionId];
  }

  getSession(telephonySessionId: string) {
    return this.sessionsMap[telephonySessionId];
  }

  /**
   * Get the active session(accepted call)
   */
  @computed(({ activeSessionId, activeSessions }: ActiveCallControl) => [
    activeSessionId,
    activeSessions,
  ])
  get activeSession() {
    return this.getActiveSession(this.activeSessionId);
  }

  @computed(({ sessions }: ActiveCallControl) => [sessions])
  get ringSessions() {
    if (!this.sessions) {
      return [];
    }
    return this.sessions.filter((session: ActiveCallControlSessionData) =>
      isProceeding(session),
    );
  }

  @computed((that: ActiveCallControl) => [that.sessions, that.timestamp])
  get activeSessions() {
    return this.sessions.reduce(
      (acc, session) => {
        const webphoneSession = this._findWebphoneSession(
          session.telephonySessionId,
        );

        acc[session.id!] = normalizeSession(session, webphoneSession);
        return acc;
      },
      {} as Record<string, ActiveSession>,
    );
  }

  @computed((that: ActiveCallControl) => [that._presence.calls])
  get sessionIdToTelephonySessionIdMapping() {
    return this._presence.calls.reduce(
      (accumulator, call) => {
        const { telephonySessionId, sessionId } = call;
        accumulator[sessionId!] = telephonySessionId!;
        return accumulator;
      },
      {} as Record<string, string>,
    );
  }

  @computed((that: ActiveCallControl) => [that._webphone.sessions])
  get currentDeviceCallsMap(): ICurrentDeviceCallsMap {
    if (!this._webphone) {
      return {};
    }
    const currentDeviceCallsMap = {} as ICurrentDeviceCallsMap;
    this._webphone.sessions.forEach((session) => {
      const telephonySessionId = session.partyData?.sessionId!;
      currentDeviceCallsMap[telephonySessionId] = session.id;
    });
    return currentDeviceCallsMap;
  }

  /**
   * Mitigation strategy for avoiding 404/409 on call control endpoints.
   * This should gradually move towards per session controls rather than
   * a global busy timeout.
   */
  get busy() {
    return Date.now() - this.busyTimestamp < DEFAULT_BUSY_TIMEOUT;
  }

  // This should reflect on the app permissions setting in DWP
  get hasPermission() {
    return this._appFeatures.hasCallControl;
  }

  get timeToRetry() {
    return this._timeToRetry;
  }

  get ttl() {
    return this._ttl;
  }

  get hasCallInRecording() {
    return this.sessions.some((session) => isRecording(session));
  }

  get activeSessionId() {
    return this.data.activeSessionId;
  }

  get busyTimestamp() {
    return this.data.busyTimestamp;
  }

  get timestamp() {
    return this.data.timestamp;
  }

  get sessions() {
    return this.data.sessions;
  }

  @computed
  get sessionsMap() {
    return this.sessions.reduce(
      (acc, session) => {
        acc[session.telephonySessionId] = session;
        return acc;
      },
      {} as Record<string, ActiveCallControlSessionData | undefined>,
    );
  }

  @track(trackEvents.dialpadOpen)
  dialpadOpenTrack() {
    //
  }

  @track(trackEvents.dialpadClose)
  dialpadCloseTrack() {
    //
  }

  @track((that: ActiveCallControl) => [
    that._getTrackEventName(trackEvents.clickTransfer),
  ])
  clickTransferTrack() {
    //
  }

  @track((that: ActiveCallControl) => [
    that._getTrackEventName(trackEvents.forward),
  ])
  clickForwardTrack() {
    //
  }

  @track((that: ActiveCallControl, entry: string) => [
    trackEvents.phoneConferenceCallMerge,
    { entry },
  ])
  clickConferenceCallMerge(_entry: string) {
    //
  }

  @track((that: ActiveCallControl, path: string) => {
    const target = that._analytics!.getTrackTarget()!;
    return [trackEvents.openEntityDetailLink, { path: path || target.router }];
  })
  openEntityDetailLinkTrack(_path: string) {
    //
  }

  @track((that: ActiveCallControl) => [
    that._getTrackEventName(trackEvents.switch),
  ])
  clickSwitchTrack() {
    //
  }

  private _getSessionById(telephonySessionId: string) {
    return this._rcCallControl!.sessions.find(
      (s) => s.id === telephonySessionId,
    );
  }

  public _findWebphoneSession(telephonySessionId: string) {
    return this._webphone.sessions.find(
      (x) => x.partyData?.sessionId === telephonySessionId,
    );
  }

  private _getCurrentDeviceCallsBySessionId(telephonySessionId: string) {
    return this.currentDeviceCallsMap[telephonySessionId];
  }

  private _showGeneralError() {
    this._toast.warning({ message: t('generalError') });
  }

  getTelephonySessionIdBySessionId = (sessionId: string) =>
    this.sessionIdToTelephonySessionIdMapping[sessionId];

  get skipConferenceCall() {
    return Boolean(this._activeCallControlOptions?.skipConferenceCall);
  }

  get enableLeaveConferenceAsHost() {
    return Boolean(
      this._activeCallControlOptions?.getEnableLeaveConferenceAsHost?.(),
    );
  }
}
