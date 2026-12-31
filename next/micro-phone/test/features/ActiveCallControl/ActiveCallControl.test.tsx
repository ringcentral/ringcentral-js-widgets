import { SleepDetector } from '@ringcentral-integration/micro-core/src/app/services';
import {
  autorun,
  Given,
  it,
  Scenario,
  Step,
  StepFunction,
  Then,
  title,
} from '@ringcentral-integration/test-utils';
import { vi } from 'vitest';

import { ActiveCallControl } from '../../../src/app/services';
import { LoginWithMock } from '../../steps/Entry';

@autorun(test)
@it
@title('UT for ActiveCallControl')
class ActiveCallControlUT extends Step {
  run() {
    return (
      <Scenario desc="UT for ActiveCallControl">
        <Given
          desc="App started with user logged in"
          action={[
            <LoginWithMock />,
            (async (_, { app }) => {
              const activeCallControl = app.container.got(ActiveCallControl)!;

              vi.spyOn(activeCallControl['_toast'], 'warning');
              vi.spyOn(activeCallControl['_toast'], 'danger');
            }) as StepFunction,
          ]}
        />
        <Then
          desc="RingMessage utils work as expected"
          action={[
            (async (_, { app }) => {
              const activeCallControl = app.container.got(ActiveCallControl)!;

              vi.spyOn(
                activeCallControl,
                'checkIfConferenceCall',
              ).mockImplementation(async () => {
                return true;
              });

              activeCallControl.addRingMessage('example', {
                serverId: 'example',
              });

              expect(activeCallControl['ringMessages']).toEqual({
                example: {
                  serverId: 'example',
                },
              });

              activeCallControl.removeRingMessage('example');

              expect(activeCallControl['ringMessages']).toEqual({});
              activeCallControl.removeActiveSession();
              expect(activeCallControl.data.activeSessionId).toBeNull();
            }) as StepFunction,
          ]}
        />
        <Then
          desc="mute utils work as expected"
          action={[
            // general error
            (async (_, { app }) => {
              const activeCallControl = app.container.got(ActiveCallControl)!;

              vi.spyOn(
                activeCallControl,
                '_getCurrentDeviceCallsBySessionId' as never,
              ).mockImplementation(() => {
                throw new Error('general error');
              });

              await activeCallControl.mute('example');
            }) as StepFunction,
            <CheckToastWarningMessage message="Unexpected server error. Please try again later." />,
            // normal process
            (async (_, { app }) => {
              const activeCallControl = app.container.got(ActiveCallControl)!;

              vi.spyOn(
                activeCallControl,
                '_getCurrentDeviceCallsBySessionId' as any,
              ).mockImplementation(() => 'example');

              const muteSpy = vi.fn();

              vi.spyOn(
                activeCallControl,
                '_getSessionById' as any,
              ).mockImplementation(() => {
                return {
                  mute: muteSpy,
                };
              });

              await activeCallControl.mute('example');
              expect(muteSpy).toHaveBeenCalled();
              await Promise.resolve();
              expect(activeCallControl.data.busyTimestamp).toBe(0);
            }) as StepFunction,
            // 409 api error
            (async (_, { app }) => {
              const activeCallControl = app.container.got(ActiveCallControl)!;

              vi.spyOn(
                activeCallControl,
                '_getCurrentDeviceCallsBySessionId' as never,
              ).mockImplementation(() => {
                const customError = new Error('409 error');

                Object.defineProperty(customError, 'response', {
                  value: {
                    clone: () => {
                      return {
                        text: () => 'Incorrect State example',
                      };
                    },
                  },
                  configurable: true,
                  writable: true,
                });
                throw customError;
              });

              await activeCallControl.mute('example');
            }) as StepFunction,
            <CheckToastWarningMessage message="This call had been muted on other device. Please unmute the call before you control in this App." />,
          ]}
        />
        <Then
          desc="unmute utils work as expected"
          action={[
            // general error
            (async (_, { app }) => {
              const activeCallControl = app.container.got(ActiveCallControl)!;

              vi.spyOn(
                activeCallControl,
                '_getCurrentDeviceCallsBySessionId' as never,
              ).mockImplementation(() => {
                throw new Error('general error');
              });

              await activeCallControl.unmute('example');
            }) as StepFunction,
            <CheckToastWarningMessage message="Unexpected server error. Please try again later." />,
            // normal process
            (async (_, { app }) => {
              const activeCallControl = app.container.got(ActiveCallControl)!;

              vi.spyOn(
                activeCallControl,
                '_getCurrentDeviceCallsBySessionId' as any,
              ).mockImplementation(() => 'example');

              const unmuteSpy = vi.fn();

              vi.spyOn(
                activeCallControl,
                '_getSessionById' as any,
              ).mockImplementation(() => {
                return {
                  unmute: unmuteSpy,
                };
              });

              await activeCallControl.unmute('example');
              expect(unmuteSpy).toHaveBeenCalled();
              await Promise.resolve();
              expect(activeCallControl.data.busyTimestamp).toBe(0);
            }) as StepFunction,
            // 409 api error
            (async (_, { app }) => {
              const activeCallControl = app.container.got(ActiveCallControl)!;

              vi.spyOn(
                activeCallControl,
                '_getCurrentDeviceCallsBySessionId' as never,
              ).mockImplementation(() => {
                const customError = new Error('409 error');

                Object.defineProperty(customError, 'response', {
                  value: {
                    clone: () => {
                      return {
                        text: () => 'Incorrect State example',
                      };
                    },
                  },
                  configurable: true,
                  writable: true,
                });
                throw customError;
              });

              await activeCallControl.unmute('example');
            }) as StepFunction,
            <CheckToastWarningMessage message="This call had been unmuted on other device. Please mute the call before you control in this App." />,
          ]}
        />
        <Then
          desc="startRecord utils work as expected"
          action={[
            // general error
            (async (_, { app }) => {
              const activeCallControl = app.container.got(ActiveCallControl)!;

              vi.spyOn(
                activeCallControl,
                '_getCurrentDeviceCallsBySessionId' as never,
              ).mockImplementation(() => {
                const customError = new Error('409 error');

                Object.defineProperty(customError, 'response', {
                  value: {
                    clone: () => {
                      return {
                        json: () => {
                          return {
                            errors: [
                              {
                                errorCode: 500,
                              },
                            ],
                          };
                        },
                      };
                    },
                  },
                  configurable: true,
                  writable: true,
                });
                throw customError;
              });

              await activeCallControl.startRecord('example');
            }) as StepFunction,
            <CheckToastWarningMessage message="You cannot record the call at the moment. Error code: 500" />,
            // normal process
            (async (_, { app }) => {
              const activeCallControl = app.container.got(ActiveCallControl)!;
              const webphone = app.container.got('Webphone')!;

              vi.spyOn(webphone, 'startRecord');

              vi.spyOn(
                activeCallControl,
                '_getCurrentDeviceCallsBySessionId' as any,
              ).mockImplementation(() => 'example');

              vi.spyOn(
                activeCallControl,
                '_getSessionById' as any,
              ).mockImplementation(() => {
                return {
                  origin: { type: 'Conference' },
                };
              });

              const result = await activeCallControl.startRecord('example');
              expect(webphone.startRecord).toHaveBeenCalled();
              await Promise.resolve();
              expect(activeCallControl.data.busyTimestamp).toBe(0);
              expect(result).toBeTruthy();

              const createRecordSpy = vi.fn();
              const resumeRecordSpy = vi.fn();
              vi.spyOn(
                activeCallControl,
                '_getSessionById' as any,
              ).mockImplementation(() => {
                return {
                  origin: { type: 'Conference2' },
                  createRecord: createRecordSpy,
                  resumeRecord: resumeRecordSpy,
                };
              });

              vi.spyOn(activeCallControl, 'getRecordingId').mockImplementation(
                () => {
                  return 'example2';
                },
              );

              const result2 = await activeCallControl.startRecord('example');
              expect(result2).toBeTruthy();
              expect(resumeRecordSpy).toHaveBeenCalled();

              vi.spyOn(activeCallControl, 'getRecordingId').mockImplementation(
                () => {
                  return null;
                },
              );

              const result3 = await activeCallControl.startRecord('example');
              expect(result3).toBeTruthy();
              expect(createRecordSpy).toHaveBeenCalled();
            }) as StepFunction,
          ]}
        />
        <Then
          desc="stopRecord utils work as expected"
          action={[
            (async (_, { app }) => {
              const activeCallControl = app.container.got(ActiveCallControl)!;
              const webphone = app.container.got('Webphone')!;
              vi.spyOn(webphone, 'stopRecord');

              const pauseRecordSpy = vi.fn();
              vi.spyOn(
                activeCallControl,
                '_getSessionById' as any,
              ).mockImplementation(() => {
                return {
                  origin: { type: 'Conference' },
                  pauseRecord: pauseRecordSpy,
                };
              });

              await activeCallControl.stopRecord('example');

              expect(webphone.stopRecord).toHaveBeenCalledWith(
                'example',
                expect.any(Function),
              );

              vi.spyOn(
                activeCallControl,
                '_getCurrentDeviceCallsBySessionId' as any,
              ).mockImplementation(() => null);

              vi.spyOn(activeCallControl, 'getRecordingId').mockImplementation(
                () => {
                  return 'recordingId';
                },
              );
              await activeCallControl.stopRecord('example');

              expect(pauseRecordSpy).toHaveBeenCalledWith('recordingId');
            }) as StepFunction,
          ]}
        />
        <Then
          desc="hangUp utils work as expected"
          action={[
            (async (_, { app }) => {
              const activeCallControl = app.container.got(ActiveCallControl)!;

              vi.spyOn(
                activeCallControl,
                '_getCurrentDeviceCallsBySessionId' as any,
              ).mockImplementation(() => null);

              const dropSpy = vi.fn();
              vi.spyOn(
                activeCallControl,
                '_getSessionById' as any,
              ).mockImplementation(() => {
                return {
                  origin: { type: 'Conference' },
                  drop: dropSpy,
                };
              });

              const hangup = activeCallControl.hangUp('example');
              await Promise.resolve(hangup);
              expect(dropSpy).toHaveBeenCalled();

              vi.spyOn(
                activeCallControl,
                '_getCurrentDeviceCallsBySessionId' as any,
              ).mockImplementation(() => 'example');

              const webphone = app.container.got('Webphone')!;
              vi.spyOn(webphone, 'hangup');

              const webphoneHangup = activeCallControl.hangUp('example');
              await Promise.resolve(webphoneHangup);

              expect(webphone.hangup).toHaveBeenCalledWith(
                'example',
                expect.any(Function),
              );

              vi.spyOn(
                activeCallControl,
                '_getCurrentDeviceCallsBySessionId' as never,
              ).mockImplementation(() => {
                const customError = new Error();

                throw customError;
              });
              await activeCallControl.hangUp('example');
            }) as StepFunction,
            <CheckToastWarningMessage message="Unexpected server error. Please try again later." />,
          ]}
        />
        <Then
          desc="Hold utils work as expected"
          action={[
            // general error
            (async (_, { app }) => {
              const activeCallControl = app.container.got(ActiveCallControl)!;

              vi.spyOn(
                activeCallControl,
                '_getCurrentDeviceCallsBySessionId' as never,
              ).mockImplementation(() => {
                throw new Error('general error');
              });

              await activeCallControl.hold('example');
            }) as StepFunction,
            <CheckToastWarningMessage message="Unexpected server error. Please try again later." />,
            // normal process
            (async (_, { app }) => {
              const activeCallControl = app.container.got(ActiveCallControl)!;

              vi.spyOn(
                activeCallControl,
                '_getCurrentDeviceCallsBySessionId' as any,
              ).mockImplementation(() => 'example');

              const holdSpy = vi.fn();

              vi.spyOn(
                activeCallControl,
                '_getSessionById' as any,
              ).mockImplementation(() => {
                return {
                  hold: holdSpy,
                };
              });
              vi.spyOn(
                activeCallControl,
                '_getCurrentDeviceCallsBySessionId' as any,
              ).mockImplementation(() => undefined);

              await activeCallControl.hold('example');
              expect(holdSpy).toHaveBeenCalled();
              await Promise.resolve();
              expect(activeCallControl.data.busyTimestamp).toBe(0);
            }) as StepFunction,
            // 409 api error
            (async (_, { app }) => {
              const activeCallControl = app.container.got(ActiveCallControl)!;

              vi.spyOn(
                activeCallControl,
                '_getCurrentDeviceCallsBySessionId' as never,
              ).mockImplementation(() => {
                const customError = new Error('409 error');

                Object.defineProperty(customError, 'response', {
                  value: {
                    clone: () => {
                      return {
                        text: () => 'Incorrect State example',
                      };
                    },
                  },
                  configurable: true,
                  writable: true,
                });
                throw customError;
              });

              await activeCallControl.hold('example');
            }) as StepFunction,
            <CheckToastWarningMessage message="This call had been unheld on other device. Please hold the call before you control in this App." />,
          ]}
        />
        <Then
          desc="Switch utils work as expected"
          action={[
            // general error
            (async (_, { app }) => {
              const activeCallControl = app.container.got(ActiveCallControl)!;

              vi.spyOn(
                activeCallControl,
                'getSession' as never,
              ).mockImplementation(() => {
                throw new Error('general error');
              });

              await activeCallControl.switch('example');
            }) as StepFunction,
            <CheckToastWarningMessage message="Unexpected server error. Please try again later." />,
            // normal process
            (async (_, { app }) => {
              const activeCallControl = app.container.got(ActiveCallControl)!;

              vi.spyOn(
                activeCallControl,
                'getSession' as any,
              ).mockImplementation(() => ({ sessionId: 'example' }));

              const switchedSpy = vi.fn();

              activeCallControl._onCallSwitchedFunc = switchedSpy;
              activeCallControl['_webphone']!.switchCall = vi
                .fn()
                .mockReturnValue(true);
              await activeCallControl.switch('example');
              expect(switchedSpy).toHaveBeenCalled();
              await Promise.resolve();
              expect(activeCallControl.data.busyTimestamp).toBe(0);
            }) as StepFunction,
          ]}
        />
        <Then
          desc="fetchData is not called after sleep is detected"
          action={[
            (async (_, { app }) => {
              const activeCallControl = app.container.got(ActiveCallControl)!;
              const sleepDetector = app.container.got(SleepDetector)!;

              const fetchDataSpy = vi
                .spyOn(activeCallControl, 'fetchData')
                .mockImplementation(async () => {});

              sleepDetector['_detector']['_emitter'].emit(
                sleepDetector.events.detected,
                Date.now(),
                Date.now(),
                80 * 1000,
              );
              await Promise.resolve();
              expect(fetchDataSpy).not.toHaveBeenCalled();

              fetchDataSpy.mockRestore();
            }) as StepFunction,
          ]}
        />
        <Then
          desc="fetchData is called again after WebSocket recovery"
          action={[
            (async (_, { app }) => {
              const activeCallControl = app.container.got(ActiveCallControl)!;
              const subscription = app.container.got(
                'Subscription' as never,
              ) as any;

              const fetchDataSpy = vi
                .spyOn(activeCallControl, 'fetchData')
                .mockImplementation(async () => {});

              subscription._recovered$.next();
              await Promise.resolve();
              expect(fetchDataSpy).toHaveBeenCalledTimes(1);

              fetchDataSpy.mockRestore();
            }) as StepFunction,
          ]}
        />
        <Then
          desc="logs sync, voicemail, ignore, and merge failures"
          action={[
            (async (_, { app }) => {
              const activeCallControl = app.container.got(ActiveCallControl)!;
              const logSpy = vi
                .spyOn(activeCallControl['logger'], 'log')
                .mockImplementation(() => undefined);
              const syncError = new Error('sync failed');

              activeCallControl['_rcCallControl'] = {
                loadSessions: vi.fn().mockRejectedValue(syncError),
                sessions: [],
              } as any;
              await expect(activeCallControl['_syncData']()).rejects.toBe(
                syncError,
              );
              expect(logSpy).toHaveBeenCalledWith(
                'sync data error:',
                syncError,
              );

              const toVoicemail = vi.fn().mockResolvedValue(undefined);
              vi.spyOn(
                activeCallControl,
                '_getSessionById' as any,
              ).mockReturnValue({
                party: { queueCall: false, id: 'party-1' },
                toVoicemail,
              });
              await activeCallControl.reject('session-1');
              expect(toVoicemail).toHaveBeenCalled();
              expect(logSpy).toHaveBeenCalledWith('to voicemail with session');

              vi.spyOn(
                activeCallControl,
                '_getCurrentDeviceCallsBySessionId' as any,
              ).mockReturnValueOnce(undefined);
              await activeCallControl.ignore('session-1');
              expect(logSpy).toHaveBeenCalledWith(
                'not in current device, not able to ignore.',
              );

              const ignoreError = new Error('ignore failed');
              vi.spyOn(
                activeCallControl,
                '_getCurrentDeviceCallsBySessionId' as any,
              ).mockReturnValue('webphone-session');
              activeCallControl['_webphone'].reject = vi
                .fn()
                .mockRejectedValue(ignoreError);
              vi.spyOn(
                activeCallControl,
                'updateActiveSessions',
              ).mockResolvedValue(undefined);
              await activeCallControl.ignore('session-1');
              expect(logSpy).toHaveBeenCalledWith(
                'ignore failed.',
                ignoreError,
              );

              vi.spyOn(
                activeCallControl,
                '_getSessionById' as any,
              ).mockReturnValue(undefined);
              await expect(
                activeCallControl.mergeCalls('missing-a', 'missing-b'),
              ).resolves.toBeUndefined();
              expect(logSpy).toHaveBeenCalledWith(
                'mergeCalls: session not found',
                true,
                true,
              );

              const webphone = activeCallControl['_webphone'];
              const conferenceSession = {
                id: 'conference-sip',
                callStatus: 'connecting',
              } as (typeof webphone.sessions)[number];
              vi.spyOn(webphone, 'sessions', 'get').mockReturnValue([
                conferenceSession,
              ]);
              vi.spyOn(webphone, 'onCallStart').mockReturnValue(vi.fn());
              const onCallEndSpy = vi
                .spyOn(webphone, 'onCallEnd')
                .mockReturnValue(vi.fn());
              const accepted =
                activeCallControl['_waitForWebphoneSessionAccepted'](
                  'conference-sip',
                );
              const [onCallEnd] = onCallEndSpy.mock.lastCall!;
              onCallEnd(conferenceSession, null, null);
              await expect(accepted).rejects.toThrow('conferencing failed');
              expect(logSpy).toHaveBeenCalledWith(
                '[waitForWebphoneSessionAccepted] call ended',
                conferenceSession,
              );
            }) as StepFunction,
          ]}
        />
      </Scenario>
    );
  }
}

const CheckToastWarningMessage: StepFunction<{ message: string }> = async (
  { message },
  { app },
) => {
  const activeCallControl = app.container.got(ActiveCallControl)!;
  const warning = vi.mocked(activeCallControl['_toast'].warning);
  const danger = vi.mocked(activeCallControl['_toast'].danger);
  const calls = [...warning.mock.calls, ...danger.mock.calls];

  expect(calls).toContainEqual([expect.objectContaining({ message })]);
  warning.mockClear();
  danger.mockClear();
};
