import type { TelephonyStatus } from '@ringcentral-integration/commons/enums/telephonyStatus';
import { telephonyStatus as telephonyStatuses } from '@ringcentral-integration/commons/enums/telephonyStatus';
import { recordStatus } from '@ringcentral-integration/commons/modules/Webphone/recordStatus';
import { sessionStatus } from '@ringcentral-integration/commons/modules/Webphone/sessionStatus';
import type { SessionReplyOptions } from '@ringcentral-integration/commons/modules/Webphone/Webphone.interface';
import {
  isConferenceSession,
  normalizeSession,
} from '@ringcentral-integration/commons/modules/Webphone/webphoneHelper';
import { getTestRunnerMock } from '@ringcentral-integration/test-utils/lib/testRunnerMock';
import type { EventEmitter } from 'node:events';
import { includes } from 'ramda';

import type { UserAgent } from './Webphone';

type SessionEventListener = Parameters<EventEmitter['on']>[1];
type SessionUserAgent = Pick<UserAgent, 'sessions'>;

const runnerMock = getTestRunnerMock();

export const CONFERENCE_SESSION_ID =
  'Y3MxNzI2MjI1NTQzODI0MzUzM0AxMC43NC4yLjIxOA';

let partyId = 95;

class SessionDescriptionHandler {
  _events: Record<string, SessionEventListener> = {};

  on(event: string, cb: SessionEventListener) {
    this._events[event] = cb;
  }

  trigger(event: string, ...args: unknown[]) {
    this._events[event](...args);
  }
}

export const forwardFn = runnerMock.fn();
export const replyFn = runnerMock.fn();
export const toVoicemailFn = runnerMock.fn();
export const holdFn = runnerMock.fn();
export const unholdFn = runnerMock.fn();
export const muteFn = runnerMock.fn();
export const unmuteFn = runnerMock.fn();
export const acceptFn = runnerMock.fn();
export const terminateFn = runnerMock.fn();
export const rejectFn = runnerMock.fn();
export const dropFn = runnerMock.fn();
export const transferFn = runnerMock.fn();
export const flipFn = runnerMock.fn();
export const startRecordFn = runnerMock.fn();
export const stopRecordFn = runnerMock.fn();

interface PartyData {
  partyId: string;
  sessionId: string;
}

export interface WebphoneHeaders {
  'P-Rc-Api-Ids'?: Array<{ raw: string }>;
  'Call-ID'?: Array<{ raw: string }>;
  'P-Rc-Api-Call-Info'?: Array<{ raw: string }>;
  'P-Asserted-Identity'?: Array<{ raw: string }>;
}

export class FakeSession {
  static _partyData?: PartyData;

  static setCurrentPartyData(partyData?: PartyData) {
    this._partyData = partyData;
  }

  static clearCurrentPartyData() {
    this.setCurrentPartyData(undefined);
  }

  id: string;
  _ua: SessionUserAgent;
  __rc_callStatus: string;
  __rc_isOnMute?: boolean;
  startTime: Date;
  telephonyStatus: TelephonyStatus;
  sessionDescriptionHandler: SessionDescriptionHandler;
  request: {
    from: { uri: { user?: string } };
    to: { uri: { user: string }; displayName: string };
    headers?: WebphoneHeaders;
  };
  __rc_isOnFlip?: boolean;
  __rc_callId: string;
  __rc_direction: string;
  __rc_creationTime: number;
  __rc_isToVoicemail: boolean;
  __rc_fromNumber?: string;
  __rc_isOnTransfer?: boolean;
  __rc_isForwarded?: boolean;
  __rc_isReplied?: boolean;
  __rc_recordStatus: string;
  __rc_minimized?: boolean;
  __rc_lastActiveTime?: number;
  __rc_partyData: PartyData;
  _events: Record<string, SessionEventListener[]>;

  constructor(
    {
      id,
      direction,
      to,
      from,
      fromNumber,
      callId,
      telephonyStatus,
    }: {
      id: string;
      direction: 'Outbound' | 'Inbound';
      to: string;
      from: string;
      fromNumber?: string;
      callId: string;
      telephonyStatus?: TelephonyStatus;
    },
    userAgent: SessionUserAgent,
  ) {
    partyId += 1;
    this._ua = userAgent;
    // native sip fields
    this.id = id;
    this.startTime = new Date();
    this.telephonyStatus = telephonyStatus || telephonyStatuses.onHold;
    this.sessionDescriptionHandler = new SessionDescriptionHandler();
    this.request = {
      to: {
        uri: {
          user: to,
        },
        displayName: to && includes('conf_', to) ? 'Conference' : '',
      },
      from: {
        uri: {
          user: from,
        },
      },
    };

    // customized fields
    this.__rc_callId = callId;
    this.__rc_direction = direction;
    this.__rc_callStatus = sessionStatus.connecting;
    this.__rc_creationTime = 1532076632960;
    this.__rc_isToVoicemail = true;
    this.__rc_fromNumber = fromNumber;
    this.__rc_isOnMute = undefined;
    this.__rc_isOnFlip = undefined;
    this.__rc_isOnTransfer = undefined;
    this.__rc_isForwarded = undefined;
    this.__rc_isReplied = undefined;
    this.__rc_recordStatus = recordStatus.idle;
    this.__rc_minimized = undefined;
    this.__rc_lastActiveTime = undefined;
    this.__rc_partyData = FakeSession._partyData ?? {
      partyId: `cs17262255528361442${partyId}-1`,
      sessionId: CONFERENCE_SESSION_ID,
    };

    // mock events
    this._events = {};
  }

  on(event: string, cb: SessionEventListener) {
    if (!this._events[event]) {
      this._events[event] = [];
    }
    this._events[event].push(cb);
  }

  get localHold() {
    // Legacy and normalized adapters share this SIP mock.
    return (
      this.__rc_callStatus === sessionStatus.onHold ||
      this.__rc_callStatus === 'onHold'
    );
  }

  trigger(event: string, ...args: unknown[]) {
    if (this._events[event]) {
      this._events[event].forEach((cb) => {
        cb(...args);
      });
    }
  }

  // Change Session Id
  accept(acceptOptions?: unknown) {
    this.__rc_callStatus = sessionStatus.connected;
    this.trigger('accepted', acceptOptions);
    return acceptFn(this.id);
  }

  reject() {
    delete this._ua.sessions[this.id];
    this.trigger('rejected');
    this.__rc_callStatus = sessionStatus.finished;
    return rejectFn(this.id);
  }

  drop() {
    delete this._ua.sessions[this.id];
    this.trigger('rejected');
    this.__rc_callStatus = sessionStatus.finished;
    return dropFn(this.id);
  }

  toVoicemail() {
    this.reject();
    this.__rc_callStatus = sessionStatus.finished;
    return toVoicemailFn(this.id);
  }

  terminate() {
    delete this._ua.sessions[this.id];
    this.trigger('terminated');
    this.__rc_callStatus = sessionStatus.finished;
    return terminateFn(this.id);
  }

  mute() {
    this.trigger('muted');
    this.__rc_callStatus = sessionStatus.onMute;
    this.__rc_isOnMute = true;
    return muteFn(this.id);
  }

  unmute() {
    this.trigger('unmuted');
    this.__rc_callStatus = sessionStatus.connected;
    this.__rc_isOnMute = false;
    return unmuteFn(this.id);
  }

  hold() {
    this.trigger('hold');
    this.__rc_callStatus = sessionStatus.onHold;
    return holdFn(this.id);
  }

  unhold() {
    this.trigger('unhold');
    this.__rc_callStatus = sessionStatus.connected;
    return unholdFn(this.id);
  }

  replyWithMessage(replyOptions: SessionReplyOptions) {
    this.reject();
    replyFn(replyOptions);
  }

  async forward(validPhoneNumber: string, acceptOptions?: unknown) {
    this.reject();
    forwardFn(validPhoneNumber, acceptOptions);
    return Promise.resolve(validPhoneNumber);
  }

  dtmf(value: string) {
    return value;
  }

  async blindTransfer(validPhoneNumber: string) {
    this.trigger('refer');
    transferFn(validPhoneNumber);
    return Promise.resolve(validPhoneNumber);
  }

  async transfer(validPhoneNumber: string) {
    delete this._ua.sessions[this.id];
    this.trigger('refer');
    transferFn(validPhoneNumber);
    return Promise.resolve(validPhoneNumber);
  }

  async flip(flipValue: string, sessionId?: string) {
    flipFn(flipValue, sessionId);
    this.__rc_isOnFlip = true;
    return Promise.resolve({ flipValue, sessionId });
  }

  async startRecord() {
    startRecordFn(this.id);
    return Promise.resolve(this.id);
  }

  async stopRecord() {
    stopRecordFn(this.id);
    return Promise.resolve(this.id);
  }

  isConferenceSession() {
    return isConferenceSession(normalizeSession(this as any)!);
  }

  addTrack() {
    return;
  }

  removeListener() {
    return;
  }
}
