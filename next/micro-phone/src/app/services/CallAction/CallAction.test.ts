import { vi } from 'vitest';

import { ActiveCallControl } from '../ActiveCallControl';
import { sessionStatus } from '../Webphone/sessionStatus';

import { CallAction } from './CallAction';

const makeCallAction = (control: Partial<ActiveCallControl> = {}) => {
  const prefillTransferNumber = vi.fn();
  const args = [
    {},
    { prefillTransferNumber },
    {},
    {},
    {},
    {},
    {},
    Object.assign(Object.create(ActiveCallControl.prototype), {
      _activeCallControlOptions: { skipConferenceCall: true },
      getActiveSession: vi.fn(),
      ...control,
    }),
    {},
    {},
    {},
  ] as unknown as ConstructorParameters<typeof CallAction>;
  vi.stubEnv('THEME_SYSTEM', 'spring-ui');
  try {
    return { callAction: new CallAction(...args), prefillTransferNumber };
  } finally {
    vi.unstubAllEnvs();
  }
};

test.each([
  ['voicemail', 'reject'],
  ['hangUp', 'hangUp'],
  ['hangUpWarmTransfer', 'hangUp'],
  ['unHold', 'unhold'],
  ['startSwap', 'swap'],
  ['activeCall', 'navigateToActive'],
] as const)(
  'routes %s to the selected call or defaults to the current call',
  async (action, method) => {
    const { callAction } = makeCallAction();
    const perform = vi
      .spyOn(callAction.actions, method)
      .mockResolvedValue(undefined);
    const invoke = callAction.createActionsHandler('current');

    await invoke(action, 'selected');
    await invoke(action);

    expect(perform.mock.calls).toEqual([['selected'], ['current']]);
  },
);

test('allows navigation with no active call and skips session commands', async () => {
  const { callAction } = makeCallAction();
  const showList = vi
    .spyOn(callAction.actions, 'navigateToCallList')
    .mockResolvedValue(undefined);
  const showCall = vi
    .spyOn(callAction.actions, 'navigateToActive')
    .mockResolvedValue(undefined);
  const mute = vi
    .spyOn(callAction.actions, 'mute')
    .mockResolvedValue(undefined);
  const invoke = callAction.createActionsHandler();

  await invoke('callList');
  await invoke('activeCall', 'selected');
  await invoke('mute');

  expect(showList).toHaveBeenCalledOnce();
  expect(showCall).toHaveBeenCalledExactlyOnceWith('selected');
  expect(mute).not.toHaveBeenCalled();
});

test('requires an input before sending DTMF or starting a warm transfer', async () => {
  const { callAction } = makeCallAction();
  const sendDTMF = vi
    .spyOn(callAction.actions, 'sendDTMF')
    .mockResolvedValue(undefined);
  const warmTransfer = vi
    .spyOn(callAction.actions, 'startWarmTransfer')
    .mockResolvedValue(undefined);
  const update = vi
    .spyOn(callAction, 'updateCallMetaInfo')
    .mockResolvedValue(undefined);
  const invoke = callAction.createActionsHandler('current');

  await invoke('sendDTMF');
  await invoke('startWarmTransfer');
  expect(sendDTMF).not.toHaveBeenCalled();
  expect(warmTransfer).not.toHaveBeenCalled();
  expect(update).not.toHaveBeenCalled();

  await invoke('sendDTMF', '#');
  await invoke('startWarmTransfer', '101');
  expect(sendDTMF).toHaveBeenCalledExactlyOnceWith('#', 'current');
  expect(warmTransfer).toHaveBeenCalledExactlyOnceWith('current', '101');
  expect(update).toHaveBeenCalledExactlyOnceWith('current', {
    currentPath: 'controls',
  });
});

test('merges directly with one target and opens the selector with multiple targets', async () => {
  const { callAction } = makeCallAction();
  const target = { telephonySessionId: 'target' };
  const mergeCalls = vi
    .spyOn(callAction, 'mergeCalls', 'get')
    .mockReturnValueOnce([])
    .mockReturnValueOnce([target] as CallAction['mergeCalls'])
    .mockReturnValueOnce([
      target,
      { telephonySessionId: 'other' },
    ] as CallAction['mergeCalls']);
  const merge = vi
    .spyOn(callAction.actions, 'mergeCalls')
    .mockResolvedValue(undefined);
  const invoke = callAction.createActionsHandler('current');

  await invoke('merge');
  expect(merge).not.toHaveBeenCalled();
  await invoke('merge');
  expect(merge).toHaveBeenCalledExactlyOnceWith('current', 'target');
  await invoke('merge');
  expect(callAction.mergeMenuOpened$.value).toBe(true);
  expect(merge).toHaveBeenCalledOnce();
  expect(mergeCalls).toHaveBeenCalledTimes(3);
});

test.each([
  [false, true, true],
  [false, false, false],
  [true, true, false],
  [undefined, true, false],
])(
  'prefills transfer after forward result %s with mute %s',
  async (result, isOnMute, shouldPrefill) => {
    const { callAction, prefillTransferNumber } = makeCallAction({
      _findWebphoneSession: vi.fn().mockReturnValue({
        callStatus: sessionStatus.connected,
        isOnMute,
      }),
    });
    const forward = vi
      .spyOn(callAction.actions, 'forward')
      .mockResolvedValue(result);

    await callAction.createActionsHandler('call')('startForward', '101');

    expect(forward).toHaveBeenCalledExactlyOnceWith('call', '101');
    expect(prefillTransferNumber.mock.calls).toEqual(
      shouldPrefill ? [['call', '101']] : [],
    );
  },
);

test('returns to call controls only after a successful blind transfer', async () => {
  const { callAction } = makeCallAction();
  const transfer = vi
    .spyOn(callAction.actions, 'transfer')
    .mockResolvedValueOnce(false)
    .mockResolvedValueOnce(true);
  vi.spyOn(callAction, 'getCallMetaInfo').mockReturnValue({
    currentPath: 'transfer',
  } as ReturnType<CallAction['getCallMetaInfo']>);
  const updateCallMetaInfo = vi
    .spyOn(callAction, 'updateCallMetaInfo')
    .mockResolvedValue(undefined);
  const invoke = callAction.createActionsHandler('call');

  await invoke('startTransfer');
  expect(transfer).not.toHaveBeenCalled();

  await invoke('startTransfer', '101');
  expect(updateCallMetaInfo).not.toHaveBeenCalled();

  await invoke('startTransfer', '101');
  expect(updateCallMetaInfo).toHaveBeenCalledExactlyOnceWith('call', {
    currentPath: 'controls',
  });
});
