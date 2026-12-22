import { Toast } from '@ringcentral-integration/micro-core/src/app/services';
import {
  autorun,
  Given,
  it,
  Scenario,
  Step,
  Then,
  title,
} from '@ringcentral-integration/test-utils';
import { vi } from 'vitest';

import { ActiveCallControl } from '../../../src/app/services';
import { sessionStatus } from '../../../src/app/services/Webphone/sessionStatus';
import type { WebphoneNormalizedSession } from '../../../src/app/services/Webphone/WebphoneApi.interface';
import { LoginWithMock } from '../../steps/Entry';
import {
  getWebphoneFacade,
  getWebphoneRuntime,
} from '../../utils/getWebphoneRuntime';

// Longer than any command timeout, so a transfer that is still pending is slow.
const SLOW_TRANSFER_MS = 15_001;

@autorun(test)
@it
@title(
  'Active calls route to Webphone and release busy state after command failures',
)
class WebphoneControlFallbacks extends Step {
  run() {
    return (
      <Scenario desc="Select the call-control path from the current device state">
        <Given
          desc="App started with user logged in"
          action={<LoginWithMock />}
        />
        <Then
          desc="Hold and resume the Webphone session, and try call control when the local call is no longer held"
          action={async (_: unknown, { app }) => {
            const control = app.container.got(ActiveCallControl)!;
            const webphone = app.container.got('Webphone')!;
            const remote = { hold: vi.fn(), unhold: vi.fn() };
            const lookup = vi
              .spyOn(control, '_getSessionById' as never)
              .mockReturnValue(remote as never);
            const mapping = vi
              .spyOn(control, 'currentDeviceCallsMap', 'get')
              .mockReturnValue({ 'telephony-1': 'webphone-1' });
            const localHold = vi
              .spyOn(webphone, 'hold')
              .mockResolvedValue(undefined);
            const localUnhold = vi
              .spyOn(webphone, 'unhold')
              .mockResolvedValue(undefined);
            const sessions = vi.spyOn(webphone, 'sessions', 'get');
            const held = {
              id: 'webphone-1',
              isOnHold: true,
            } as WebphoneNormalizedSession;
            try {
              sessions.mockReturnValue([held]);

              await control.hold('telephony-1');
              expect(localHold).toHaveBeenCalledExactlyOnceWith(
                'webphone-1',
                expect.any(Function),
              );
              expect(remote.hold).not.toHaveBeenCalled();

              await control.unhold('telephony-1');
              expect(localUnhold).toHaveBeenCalledExactlyOnceWith(
                'webphone-1',
                expect.any(Function),
              );
              expect(remote.unhold).not.toHaveBeenCalled();

              sessions.mockReturnValue([{ ...held, isOnHold: false }]);
              await control.unhold('telephony-1');
              expect(remote.unhold).toHaveBeenCalledOnce();
              expect(localUnhold).toHaveBeenCalledOnce();
              expect(control.data.busyTimestamp).toBe(0);
            } finally {
              sessions.mockRestore();
              localUnhold.mockRestore();
              localHold.mockRestore();
              mapping.mockRestore();
              lookup.mockRestore();
            }
          }}
        />
        <Then
          desc="Keep a slow REST transfer pending and suppress a second submission for that call"
          action={async (_: unknown, { app }) => {
            const control = app.container.got(ActiveCallControl)!;
            const sent = Promise.withResolvers<void>();
            const response = Promise.withResolvers<void>();
            const transfer = vi.fn().mockImplementationOnce(() => {
              sent.resolve();
              return response.promise;
            });
            const lookup = vi
              .spyOn(control, '_getSessionById' as never)
              .mockReturnValue({ transfer } as never);
            const validate = vi
              .spyOn(control, 'getValidPhoneNumber')
              .mockResolvedValue('+16505550100');
            const toast = vi
              .spyOn(app.container.got(Toast)!, 'success')
              .mockImplementation(() => undefined);
            vi.useFakeTimers();
            try {
              const first = control.transfer('+16505550100', 'telephony-1');
              await sent.promise;
              await vi.advanceTimersByTimeAsync(SLOW_TRANSFER_MS);
              expect(control.isTransferPending('telephony-1')).toBe(true);
              expect(control.busy).toBe(false);
              await expect(
                control.toVoicemail('voicemail-1', 'telephony-1'),
              ).resolves.toBe(false);
              expect(transfer).toHaveBeenCalledOnce();
              expect(control.isTransferPending('telephony-2')).toBe(false);

              response.resolve();
              await expect(first).resolves.toBe(true);
              expect(control.isTransferPending('telephony-1')).toBe(false);
              await expect(
                control.toVoicemail('voicemail-1', 'telephony-1'),
              ).resolves.toBe(true);
              expect(transfer).toHaveBeenLastCalledWith({
                voicemail: 'voicemail-1',
              });
            } finally {
              response.resolve();
              vi.useRealTimers();
              toast.mockRestore();
              validate.mockRestore();
              lookup.mockRestore();
            }
          }}
        />
        <Then
          desc="Allow transfers after a direct V1 forward fails while the call stays connected"
          action={async (_: unknown, { app }) => {
            const control = app.container.got(ActiveCallControl)!;
            const webphone = getWebphoneFacade(app);
            const runtime = getWebphoneRuntime(app, 'v1');
            const sent = Promise.withResolvers<void>();
            const response = Promise.withResolvers<void>();
            const call = {
              id: 'webphone-1',
              __rc_callStatus: sessionStatus.connected,
              __rc_partyData: { sessionId: 'telephony-1', partyId: 'party-1' },
              forward: vi.fn(() => {
                sent.resolve();
                return response.promise;
              }),
            };
            const originalSessions = vi
              .spyOn(runtime, 'originalSessions', 'get')
              .mockReturnValue({ [call.id]: call as never });
            const acceptOptions = vi
              .spyOn(runtime, 'getAcceptOptions')
              .mockResolvedValue({} as never);
            const transfer = vi.fn().mockResolvedValue(undefined);
            const lookup = vi
              .spyOn(control, '_getSessionById' as never)
              .mockReturnValue({ transfer } as never);
            const validation = vi
              .spyOn(runtime['_numberValidate'], 'validateNumbers')
              .mockResolvedValue({
                result: true,
                numbers: [{ e164: '+16505550100' }],
              } as never);
            const validateTransfer = vi
              .spyOn(control, 'getValidPhoneNumber')
              .mockResolvedValue('+16505550101');
            try {
              const forwarding = webphone.forward(call.id, '+16505550100');
              await Promise.race([sent.promise, forwarding]);
              expect(call.forward).toHaveBeenCalledOnce();
              expect(control.isTransferPending('telephony-1')).toBe(true);
              await expect(
                control.toVoicemail('voicemail-1', 'telephony-1'),
              ).resolves.toBe(false);
              expect(transfer).not.toHaveBeenCalled();

              response.reject(new Error('Forward failed'));
              await expect(forwarding).resolves.toBe(false);
              expect(
                webphone.sessions.find(({ id }) => id === call.id),
              ).toMatchObject({
                callStatus: sessionStatus.connected,
                isForwarded: false,
              });
              expect(control.isTransferPending('telephony-1')).toBe(false);
              validation.mockResolvedValueOnce({
                result: true,
                numbers: [],
              } as never);
              await expect(
                webphone.forward(call.id, '+16505550100'),
              ).resolves.toBe(false);
              expect(call.forward).toHaveBeenCalledOnce();
              await expect(
                control.transfer('+16505550101', 'telephony-1'),
              ).resolves.toBe(true);
              await expect(
                control.toVoicemail('voicemail-1', 'telephony-1'),
              ).resolves.toBe(true);
              expect(transfer.mock.calls).toEqual([
                [{ phoneNumber: '+16505550101' }],
                [{ voicemail: 'voicemail-1' }],
              ]);
            } finally {
              response.resolve();
              validateTransfer.mockRestore();
              validation.mockRestore();
              lookup.mockRestore();
              acceptOptions.mockRestore();
              originalSessions.mockRestore();
              await runtime._updateSessions();
            }
          }}
        />
        <Then
          desc="Route local and REST forwards and report the command outcome"
          action={async (_: unknown, { app }) => {
            const control = app.container.got(ActiveCallControl)!;
            const toast = app.container.got(Toast)!;
            const number = '+16505550100';
            const id = 'telephony-forward';
            const remote = vi.fn().mockResolvedValue(true);
            const lookup = vi
              .spyOn(control, '_getSessionById' as never)
              .mockReturnValue({ forward: remote } as never);
            const mapping = vi
              .spyOn(control, 'currentDeviceCallsMap', 'get')
              .mockReturnValue({ [id]: 'webphone-forward' });
            const forward = vi
              .spyOn(getWebphoneFacade(app), 'forward')
              .mockResolvedValueOnce(false)
              .mockResolvedValueOnce(true)
              .mockRejectedValueOnce(
                Object.assign(new Error('Forward outcome unknown'), {
                  code: 'outcomeUnknown',
                }),
              );
            const validation = vi
              .spyOn(control['_numberValidate'], 'validateNumbers')
              .mockResolvedValue({
                result: true,
                numbers: [{ e164: number }],
              } as never);
            const success = vi
              .spyOn(toast, 'success')
              .mockImplementation(() => undefined);
            const warning = vi
              .spyOn(toast, 'warning')
              .mockImplementation(() => undefined);
            try {
              await expect(control.forward(number, id)).resolves.toBe(false);
              expect(success).not.toHaveBeenCalled();

              await expect(control.forward(number, id)).resolves.toBe(true);
              expect(success).toHaveBeenCalledOnce();
              await expect(
                control.forward(number, id),
              ).resolves.toBeUndefined();
              expect(warning).toHaveBeenCalledOnce();
              expect(forward).toHaveBeenCalledTimes(3);
              expect(control.isTransferPending(id)).toBe(false);

              mapping.mockReturnValue({});
              await expect(control.forward('101', id)).resolves.toBe(true);
              await expect(control.forward(number, id)).resolves.toBe(true);
              expect(remote.mock.calls).toEqual([
                [{ extensionNumber: '101' }],
                [{ phoneNumber: number }],
              ]);
            } finally {
              warning.mockRestore();
              success.mockRestore();
              validation.mockRestore();
              forward.mockRestore();
              mapping.mockRestore();
              lookup.mockRestore();
            }
          }}
        />
        <Then
          desc="Log or report command failures and release the call-control lock"
          action={async (_: unknown, { app }) => {
            const control = app.container.got(ActiveCallControl)!;
            const toast = app.container.got(Toast)!;
            const failure = new Error('Call control unavailable');
            const session = {
              party: { muted: true },
              recordings: [{ id: 'recording-1' }],
              unmute: vi.fn().mockRejectedValue(failure),
              pauseRecord: vi.fn().mockRejectedValue(failure),
              flip: vi.fn().mockRejectedValue(failure),
              removeParty: vi.fn().mockRejectedValue(failure),
            };
            const lookup = vi
              .spyOn(control, '_getSessionById' as never)
              .mockReturnValue(session as never);
            const checkNumber = vi
              .spyOn(control, 'getValidPhoneNumber')
              .mockResolvedValue(undefined);
            const danger = vi
              .spyOn(toast, 'danger')
              .mockImplementation(() => undefined);
            const log = vi
              .spyOn(control['logger'], 'error')
              .mockImplementation(() => undefined);
            try {
              await expect(
                control.transferUnmuteHandler('telephony-1'),
              ).resolves.toBeUndefined();
              expect(session.unmute).toHaveBeenCalledOnce();
              expect(log).toHaveBeenCalledWith(
                'transfer unmute error',
                failure,
              );

              await control.stopRecord('telephony-1');
              expect(session.pauseRecord).toHaveBeenCalledExactlyOnceWith(
                'recording-1',
              );
              expect(danger).toHaveBeenCalledOnce();
              expect(control.data.busyTimestamp).toBe(0);

              await expect(control.flip('flip-1', 'telephony-1')).rejects.toBe(
                failure,
              );
              expect(session.flip).toHaveBeenCalledExactlyOnceWith({
                callFlipId: 'flip-1',
              });
              expect(control.data.busyTimestamp).toBe(0);

              await control.removeConferenceParticipant(
                'telephony-1',
                'party-1',
              );
              expect(session.removeParty).toHaveBeenCalledExactlyOnceWith(
                'party-1',
              );
              await expect(
                control.startWarmTransfer('invalid', 'telephony-1'),
              ).resolves.toBeUndefined();
              expect(danger).toHaveBeenCalledTimes(3);
              expect(control.data.busyTimestamp).toBe(0);
            } finally {
              log.mockRestore();
              danger.mockRestore();
              checkNumber.mockRestore();
              lookup.mockRestore();
            }
          }}
        />
      </Scenario>
    );
  }
}
