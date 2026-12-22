import {
  AppFeatures,
  AvailabilityMonitor,
  ExtensionFeatures,
  RegionSettings,
} from '@ringcentral-integration/micro-auth/src/app/services';
import { NumberValidate } from '@ringcentral-integration/micro-contacts/src/app/services';
import {
  Brand,
  Toast,
} from '@ringcentral-integration/micro-core/src/app/services';
import {
  ClientInteraction,
  PortDetector,
  PortManager,
  StoragePlugin,
  testBed,
} from '@ringcentral-integration/next-core';
import { vi } from 'vitest';

import { ActiveCallControl } from '../ActiveCallControl';
import { callingModes, CallingSettings } from '../CallingSettings';
import { ringoutErrors, Ringout } from '../Ringout';
import { Softphone } from '../Softphone';

import { Call } from './Call';

vi.mock('./i18n', () => ({
  t: (key: string) => `translated:${key}`,
}));

function createClientTabPortMocks() {
  const emit = vi.fn().mockResolvedValue([0, undefined]);
  const portDetector = {
    isClient: true,
    lastAction: { sequence: 0 },
    syncFullState: vi.fn().mockResolvedValue(undefined),
    transports: {
      client: {
        emit,
      },
    },
  };
  const portManager = {
    shared: true,
    isClient: true,
    isMainTab: false,
    checkMainTabMapping: new Map(),
    customClientDelegateNameMapping: new Map(),
    onServer: vi.fn(),
    transport: {
      emit: vi.fn(),
    },
  };

  return {
    emit,
    portDetector,
    portManager,
  };
}

describe('make call execution port', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  function createCallInTab(callingMode: string) {
    const { emit, portDetector, portManager } = createClientTabPortMocks();
    const softphone = {
      makeCall: vi.fn().mockResolvedValue({ id: 'local-session' }),
    };
    const activeCallControl = {
      makeCall: vi.fn().mockResolvedValue({ id: 'webphone-session' }),
    };
    const clientInteraction = {
      ensureCurrentClient: vi.fn().mockResolvedValue(undefined),
    };
    const availabilityMonitor = {
      checkIfHAError: vi.fn().mockReturnValue(false),
    };
    const toast = { warning: vi.fn(), danger: vi.fn() };

    const app = testBed({
      main: Call,
      modules: [
        { provide: Toast, useValue: toast },
        { provide: StoragePlugin, useValue: { enable: vi.fn() } },
        {
          provide: Brand,
          useValue: {
            name: 'RingCentral',
            brandConfig: { allowRegionSettings: true },
          },
        },
        { provide: Softphone, useValue: softphone },
        { provide: Ringout, useValue: { makeCall: vi.fn() } },
        {
          provide: RegionSettings,
          useValue: {
            areaCode: '650',
            countryCode: 'US',
            homeCountryId: '1',
          },
        },
        {
          provide: CallingSettings,
          useValue: {
            callingMode,
            isWebphoneMode: callingMode === callingModes.webphone,
            fromNumber: '+16505550100',
            myLocation: '+16505550100',
            ringoutPrompt: false,
          },
        },
        { provide: ExtensionFeatures, useValue: {} },
        { provide: NumberValidate, useValue: {} },
        { provide: AppFeatures, useValue: { isEDPEnabled: false } },
        { provide: PortManager, useValue: portManager },
        { provide: PortDetector, useValue: portDetector },
        { provide: ActiveCallControl, useValue: activeCallControl },
        { provide: ClientInteraction, useValue: clientInteraction },
        { provide: AvailabilityMonitor, useValue: availabilityMonitor },
      ],
    });
    const call = app.instance;

    vi.spyOn(call, 'connectOnServer').mockResolvedValue(true);
    vi.spyOn(call, 'connectSuccessOnServer').mockResolvedValue(undefined);
    vi.spyOn(call, 'setLastValidatedToNumberOnServer').mockResolvedValue(
      undefined,
    );
    const connectError = vi
      .spyOn(call, 'connectErrorOnServer')
      .mockResolvedValue(undefined);
    return {
      call,
      emit,
      softphone,
      activeCallControl,
      clientInteraction,
      availabilityMonitor,
      toast,
      connectError,
    };
  }

  test('runs Call.call and Call._makeCall in the current client tab', async () => {
    const { call, emit, softphone } = createCallInTab(callingModes.softphone);

    const session = await call.call({
      phoneNumber: '+16505550101',
      recipient: { phoneNumber: '+16505550101' },
      fromNumber: '+16505550100',
    });

    expect(session).toEqual({ id: 'local-session' });
    expect(softphone.makeCall).toHaveBeenCalledWith(
      '+16505550101',
      callingModes.softphone,
    );
    expect(emit).not.toHaveBeenCalled();
  });

  test('places a webphone call when claiming the current client fails', async () => {
    const { call, emit, activeCallControl, clientInteraction } =
      createCallInTab(callingModes.webphone);
    clientInteraction.ensureCurrentClient.mockRejectedValueOnce(
      new Error('Client claim unavailable'),
    );

    await expect(
      call.call({ phoneNumber: '+16505550101', fromNumber: '+16505550100' }),
    ).resolves.toEqual({ id: 'webphone-session' });
    expect(clientInteraction.ensureCurrentClient).toHaveBeenCalledOnce();
    expect(activeCallControl.makeCall).toHaveBeenCalledExactlyOnceWith({
      toNumber: '+16505550101',
      fromNumber: '+16505550100',
      homeCountryId: '1',
      extendedControls: [],
    });
    expect(emit).not.toHaveBeenCalled();
  });

  test('does not claim a client or place a call when the destination is empty', async () => {
    const { call, activeCallControl, clientInteraction, toast } =
      createCallInTab(callingModes.webphone);

    await expect(call.call({ phoneNumber: '' })).resolves.toBeNull();
    expect(toast.warning).toHaveBeenCalledExactlyOnceWith({
      message: 'translated:noToNumber',
    });
    expect(clientInteraction.ensureCurrentClient).not.toHaveBeenCalled();
    expect(activeCallControl.makeCall).not.toHaveBeenCalled();
  });

  test.each([false, true])(
    'consults the availability monitor for a failed call when HA is %s',
    async (haError) => {
      const {
        call,
        activeCallControl,
        availabilityMonitor,
        toast,
        connectError,
      } = createCallInTab(callingModes.webphone);
      const error = new Error('Call transport rejected');
      activeCallControl.makeCall.mockRejectedValueOnce(error);
      availabilityMonitor.checkIfHAError.mockReturnValue(haError);

      await expect(
        call.call({ phoneNumber: '+16505550101', fromNumber: '+16505550100' }),
      ).rejects.toBe(error);
      expect(
        availabilityMonitor.checkIfHAError,
      ).toHaveBeenCalledExactlyOnceWith(error);
      expect(connectError).toHaveBeenCalledOnce();
      expect(toast.danger.mock.calls).toEqual(
        haError ? [] : [[{ message: 'translated:internalError' }]],
      );
    },
  );

  test('runs Softphone.makeCall in the current client tab instead of main client', async () => {
    const { emit, portDetector, portManager } = createClientTabPortMocks();
    const callHandler = vi.fn();

    const app = testBed({
      main: Softphone,
      modules: [
        {
          provide: Brand,
          useValue: {
            brandConfig: {
              allowJupiterUniversalLink: false,
              callWithJupiter: {
                link: 'https://app.example.test/',
                name: 'RingCentral App',
                protocol: 'rcapp://',
              },
              callWithSoftphone: {
                protocol: 'rcmobile://',
              },
            },
          },
        },
        {
          provide: 'SoftphoneOptions',
          useValue: {
            callHandler,
          },
        },
        { provide: PortManager, useValue: portManager },
        { provide: PortDetector, useValue: portDetector },
      ],
    });
    const softphone = app.instance;

    vi.spyOn(softphone, 'startToConnect').mockResolvedValue(undefined);
    vi.spyOn(softphone, 'connectComplete').mockResolvedValue(undefined);

    await softphone.makeCall('+16505550101', callingModes.softphone);

    expect(callHandler).toHaveBeenCalledWith({
      callingMode: callingModes.softphone,
      command: 'call?number=%2B16505550101',
      isJupiterUniversalLink: false,
      phoneNumber: '+16505550101',
      protocol: 'rcmobile://',
      uri: 'rcmobile://call?number=%2B16505550101',
    });
    expect(emit).not.toHaveBeenCalled();
  });
});

describe('Call error handling', () => {
  it('maps call failures to the matching user feedback', async () => {
    const warning = vi.fn();
    const danger = vi.fn();
    const openNoAreaCodeToast = vi.fn();
    const call = Object.assign(Object.create(Call.prototype), {
      _toast: { warning, danger },
      _numberValidate: { openNoAreaCodeToast },
      _brand: { name: 'RingCentral' },
    }) as Call;

    await (call as any)._handleCallError({ type: 'noAreaCode' });
    await (call as any)._handleCallError({ type: 'noToNumber' });
    await (call as any)._handleCallError({
      message: ringoutErrors.firstLegConnectFailed,
    });
    await (call as any)._handleCallError({ message: 'Failed to fetch' });
    await (call as any)._handleCallError({
      message: 'permission denied',
      response: {
        status: 403,
        clone: () => ({
          json: async () => ({ feature: 'InternationalCalls' }),
        }),
      },
    });

    expect(openNoAreaCodeToast).toHaveBeenCalledTimes(1);
    expect(warning).toHaveBeenCalledTimes(2);
    expect(danger).toHaveBeenCalledTimes(2);
  });
});
