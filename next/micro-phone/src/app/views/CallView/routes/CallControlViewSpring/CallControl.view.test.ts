import { useConnector } from '@ringcentral-integration/next-core';
import { vi } from 'vitest';

import { CallAction } from '../../../../services/CallAction';
import { recordStatus } from '../../../../services/Webphone/recordStatus';

import { CallControlView } from './CallControl.view';

vi.mock('@ringcentral-integration/next-core', async () => ({
  ...(await vi.importActual<
    typeof import('@ringcentral-integration/next-core')
  >('@ringcentral-integration/next-core')),
  useConnector: vi.fn(),
}));

vi.mock('@ringcentral-integration/micro-core/src/app/hooks', () => ({
  useLocale: () => ({ t: (key: string) => key }),
}));

describe('CallControlView', () => {
  let callAction: {
    isCurrentAiNotesLoading: boolean;
    isCurrentAiNoteTranslating: boolean;
    hasAiNotesLoadError: boolean;
  };
  let appFeatures: {
    hasSmartNotePermission: boolean;
    hasCallRecordingPermission: import('vitest').Mock;
    isAutoCallRecording: import('vitest').Mock;
    hasAutoCallRecordingMute: boolean;
  };
  let activeCallControl: {
    getActiveSession: import('vitest').Mock;
    skipConferenceCall: boolean;
  };
  let callingSettings: {
    isWebphoneMode: boolean;
  };
  let forwardingNumber: {
    flipNumbers: string[];
  };
  let audioCardView: {
    enabled: boolean;
  };
  let view: CallControlView;

  beforeEach(() => {
    callAction = {
      isCurrentAiNotesLoading: false,
      isCurrentAiNoteTranslating: false,
      hasAiNotesLoadError: false,
    };
    appFeatures = {
      hasSmartNotePermission: true,
      hasCallRecordingPermission: vi.fn(() => false),
      isAutoCallRecording: vi.fn(() => false),
      hasAutoCallRecordingMute: false,
    };
    activeCallControl = {
      getActiveSession: vi.fn(() => ({
        isOnMute: false,
        isOnHold: false,
        recordStatus: 'idle',
      })),
      skipConferenceCall: true,
    };
    callingSettings = {
      isWebphoneMode: true,
    };
    forwardingNumber = {
      flipNumbers: [],
    };
    audioCardView = {
      enabled: false,
    };

    view = Object.assign(Object.create(CallControlView.prototype), {
      _callAction: callAction,
      _callingSettings: callingSettings,
      _activeCallControl: activeCallControl,
      _forwardingNumber: forwardingNumber,
      _appFeatures: appFeatures,
      _audioCardView: audioCardView,
      _root: { expanded: false },
      aiNoteTipsDisplayStatusMap: {},
    });

    (useConnector as import('vitest').Mock).mockImplementation(
      (
        selector: (
          getModules: (moduleName: string) => { currentLocale: string },
        ) => unknown,
      ) => selector(() => ({ currentLocale: 'en-US' })),
    );
  });

  describe('useCallActions', () => {
    const mockCall = {
      telephonySessionId: 'telephony-1',
      isConferenceCall: false,
    } as any;

    it('includes aiNotes button when smart notes is permitted and SDK has no load error', () => {
      const actions = view.useCallActions({
        call: mockCall,
        actionsDisabled: false,
      });

      expect(actions).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            type: 'aiNotes',
          }),
        ]),
      );
    });

    it.each([false, true])(
      'disables the notes button while held (running: %s)',
      (running) => {
        callAction.isCurrentAiNoteTranslating = running;
        activeCallControl.getActiveSession.mockReturnValue({ isOnHold: true });
        const getNotesAction = () =>
          view
            .useCallActions({
              call: mockCall,
              actionsDisabled: false,
            })
            .find(
              (action) => action.type === (running ? 'stopNotes' : 'aiNotes'),
            );
        expect(getNotesAction()?.disabled).toBe(true);
        activeCallControl.getActiveSession.mockReturnValue({ isOnHold: false });
        expect(getNotesAction()?.disabled).toBe(false);
      },
    );

    it('does not include aiNotes button when SDK load failed (hasAiNotesLoadError is true)', () => {
      callAction.hasAiNotesLoadError = true;

      const actions = view.useCallActions({
        call: mockCall,
        actionsDisabled: false,
      });

      const hasAiNotes = actions.some(
        (action) => action.type === 'aiNotes' || action.type === 'stopNotes',
      );
      expect(hasAiNotes).toBe(false);
    });

    it('does not include aiNotes button when user has no smart note permission', () => {
      appFeatures.hasSmartNotePermission = false;

      const actions = view.useCallActions({
        call: mockCall,
        actionsDisabled: false,
      });

      const hasAiNotes = actions.some(
        (action) => action.type === 'aiNotes' || action.type === 'stopNotes',
      );
      expect(hasAiNotes).toBe(false);
    });

    it.each(['Inbound', 'Outbound'] as const)(
      'disables recording button for auto-recorded %s calls', (direction) => {
        appFeatures.hasCallRecordingPermission.mockReturnValue(true);
        appFeatures.isAutoCallRecording.mockReturnValue(true);
        activeCallControl.getActiveSession.mockReturnValue({
          isOnMute: false,
          isOnHold: false,
          recordStatus: recordStatus.recording,
        });

        const actions = view.useCallActions({
          call: { ...mockCall, direction },
          actionsDisabled: false,
        });

        const recordAction = actions.find(
          (action) => action.type === 'stopRecord',
        );
        expect(recordAction).toBeDefined();
        expect(recordAction?.disabled).toBe(true);
        expect(recordAction?.tooltip).toBe('callRecordingManagedByAdmin');
        expect(appFeatures.isAutoCallRecording).toHaveBeenCalledWith(direction);
        expect(appFeatures.hasCallRecordingPermission).toHaveBeenCalledWith(
          direction,
        );
      },
    );

    it('allows recording button to be enabled when ACR is off and user has permission', () => {
      appFeatures.hasCallRecordingPermission.mockReturnValue(true);
      appFeatures.isAutoCallRecording.mockReturnValue(false);
      activeCallControl.getActiveSession.mockReturnValue({
        isOnMute: false,
        isOnHold: false,
        recordStatus: recordStatus.recording,
      });

      const actions = view.useCallActions({
        call: { ...mockCall, direction: 'Inbound' },
        actionsDisabled: false,
      });

      const recordAction = actions.find(
        (action) => action.type === 'stopRecord',
      );
      expect(recordAction).toBeDefined();
      expect(recordAction?.disabled).toBe(false);
      expect(recordAction?.tooltip).toBeUndefined();
    });
  });

  describe('getUIProps', () => {
    const mockCall = {
      telephonySessionId: 'telephony-1',
    } as any;

    it('does not return aiNoteTipType when SDK load failed', () => {
      view.aiNoteTipsDisplayStatusMap['telephony-1'] = true;
      callAction.hasAiNotesLoadError = true;

      const props = view.getUIProps({
        call: mockCall,
      });

      expect(props.aiNoteTipType).toBeUndefined();
    });
  });

  describe('CallAction.hasAiNotesLoadError', () => {
    it('mirrors SmartNotesSdkService.hasLoadError', () => {
      const action = Object.create(CallAction.prototype);
      Object.defineProperty(action, '_smartNotesSdkService', {
        value: undefined,
        writable: true,
      });
      expect(action.hasAiNotesLoadError).toBe(false);

      action._smartNotesSdkService = { hasLoadError: true };
      expect(action.hasAiNotesLoadError).toBe(true);

      action._smartNotesSdkService = { hasLoadError: false };
      expect(action.hasAiNotesLoadError).toBe(false);
    });
  });
});
