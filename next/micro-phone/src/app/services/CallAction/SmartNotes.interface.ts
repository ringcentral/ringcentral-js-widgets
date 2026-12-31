import type { Call } from '@ringcentral-integration/commons/interfaces/Call.interface';
import type { FunctionComponent } from 'react';

import type { HistoryCall } from '../CallHistory/CallHistory.interface';

/**
 * Contracts for optional AI notes services. A host app can register
 * implementations under these names; micro-phone only relies on the members
 * declared here (all injections are `@dynamic`, so they are absent by default).
 */
export type SmartNotesSdkNoteStatus =
  | 'idle'
  | 'starting'
  | 'resuming'
  | 'inProgress'
  | 'pausing'
  | 'paused';

/** Registered as `SmartNotesSdkService`. */
export interface SmartNotesSdkService {
  readonly hasPermission: boolean;
  readonly hasLoadError: boolean;
  getNoteStatus(callId: string): SmartNotesSdkNoteStatus;
  startNotes(callId: string): Promise<boolean>;
  pauseNotes(callId: string): Promise<boolean>;
}

/** Registered as `SmartNotesSdkState`. */
export interface SmartNotesSdkState {
  /** Whether a call (by telephony session id) has AI notes. */
  readonly aiNotedCallMapping: Record<string, boolean | undefined>;
  fetchAiNotesForTelephonySessionIds(
    telephonySessionIds: string[],
    force?: boolean,
  ): Promise<void>;
}

export interface SmartNotesSdkViewProps {
  info?: Call | HistoryCall;
  variant?: 'expanded' | 'history' | 'postCall';
  view?: unknown;
}

/** Registered as `SmartNotesSdkView`. */
export interface SmartNotesSdkView {
  readonly show: boolean;
  component: FunctionComponent<SmartNotesSdkViewProps>;
}

/** Registered as `DialerSmartNotesView`. */
export interface DialerSmartNotesView {
  component: FunctionComponent;
}

/** Registered as `SmartNotesLogView`. */
export interface SmartNotesLogView {
  readonly display: boolean;
  component: FunctionComponent<any>;
}
