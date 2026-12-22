import { EventEmitter } from 'events';
import { vi } from 'vitest';

import { sessionStatus } from './sessionStatus';
import { Webphone } from './Webphone';
import { validateForwardTarget } from './webphoneHelper';

describe('validateForwardTarget', () => {
  it.each([
    ['123', '123'],
    [undefined, '+16505550100'],
  ])(
    'resolves an EDP transfer target with extension %s',
    async (extension, expected) => {
      const numberValidate = {
        validate: vi.fn().mockReturnValue({ result: true }),
        validateNumbers: vi.fn(),
        parseNumbers: vi
          .fn()
          .mockResolvedValue([
            { availableExtension: extension, parsedNumber: '+16505550100' },
          ]),
        handleValidateToasts: vi.fn(),
      };

      await expect(
        validateForwardTarget('6505550100', numberValidate, true),
      ).resolves.toBe(expected);
      expect(numberValidate.validate).toHaveBeenCalledWith(['6505550100']);
      expect(numberValidate.parseNumbers).toHaveBeenCalledWith(['6505550100']);
      expect(numberValidate.validateNumbers).not.toHaveBeenCalled();
    },
  );

  it('reports invalid numbers before parsing', async () => {
    const invalid = { result: false };
    const numberValidate = {
      validate: vi.fn().mockReturnValue(invalid),
      validateNumbers: vi.fn(),
      parseNumbers: vi.fn(),
      handleValidateToasts: vi.fn(),
    };

    await expect(
      validateForwardTarget('invalid', numberValidate, true),
    ).resolves.toBe(false);
    expect(numberValidate.handleValidateToasts).toHaveBeenCalledWith(invalid);
    expect(numberValidate.parseNumbers).not.toHaveBeenCalled();
  });

  it('surfaces an empty successful EDP response and preserves reported failures', async () => {
    const numberValidate = {
      validate: vi.fn().mockReturnValue({ result: true }),
      validateNumbers: vi.fn(),
      parseNumbers: vi
        .fn()
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce(undefined),
      handleValidateToasts: vi.fn(),
    };

    await expect(
      validateForwardTarget('6505550100', numberValidate, true),
    ).rejects.toThrow('Unable to resolve the forward number');
    await expect(
      validateForwardTarget('6505550100', numberValidate, true),
    ).resolves.toBeUndefined();
  });
});

describe('Webphone', () => {
  it.each([
    ['main tab', true, true],
    ['non-main tab', false, false],
  ] as const)(
    'handles active-session unload on the %s',
    (_description, isMainTab, blocks) => {
      const webphone = Object.assign(Object.create(Webphone.prototype), {
        _portManager: { shared: true, isMainTab },
        rcWebphoneInstance$: { value: {} },
      }) as Webphone;
      Object.defineProperty(webphone, 'originalSessions', {
        value: { 'session-1': {} },
      });
      const event = {
        preventDefault: vi.fn(),
        returnValue: false,
      } as unknown as BeforeUnloadEvent;

      (webphone as any)._handleBeforeUnload(event);

      expect(event.preventDefault).toHaveBeenCalledTimes(Number(blocks));
      expect(event.returnValue).toBe(blocks);
    },
  );

  it('keeps legacy end payload and refreshes call event payload', async () => {
    const legacySnapshot = {
      id: 'session-1',
      callStatus: sessionStatus.connected,
      partyData: { sessionId: 'telephony-1' },
    };
    const session = {
      id: 'session-1',
      __rc_callId: 'call-1',
      __rc_callStatus: sessionStatus.finished,
      __rc_creationTime: 1,
      __rc_direction: 'Outbound',
      __rc_fromNumber: '1001',
      __rc_lastActiveTime: 1,
      __rc_partyData: { partyId: 'party-1', sessionId: 'telephony-1' },
      fromTag: 'from-tag',
      request: {
        from: { uri: { user: '1001' } },
        to: { uri: { user: '1002' } },
      },
      toTag: 'to-tag',
    };
    const publishCallEvent = vi.fn();
    const emit = vi.fn();
    const webphone = Object.assign(Object.create(Webphone.prototype), {
      sessions: [legacySnapshot],
      _eventEmitter: { emit },
      _getNormalizedSession: () => legacySnapshot,
      _updateSessions: vi.fn(function (this: Webphone) {
        this.sessions = [];
        return Promise.resolve();
      }),
      _publishCallEvent: publishCallEvent,
      _releaseVideoElementsOnSessionsEmpty: vi.fn(),
      _reconnectWebphoneIfNecessaryOnSessionsEmpty: vi.fn(),
      setStateOnCallEnd: vi.fn(),
    }) as Webphone;

    await webphone._onCallEnd(session as any);

    expect(emit).toHaveBeenCalledWith('callEnd', legacySnapshot, null, null);
    expect(publishCallEvent).toHaveBeenCalledWith(
      'callEnd',
      expect.objectContaining({
        callStatus: sessionStatus.finished,
        partyData: { partyId: 'party-1', sessionId: 'telephony-1' },
      }),
    );
  });

  it('publishes automatic hold events after updating sessions', async () => {
    const order: string[] = [];
    const session = {
      id: 'session-1',
      localHold: false,
      __rc_callStatus: sessionStatus.connected,
      hold: vi.fn(async () => undefined),
    };
    const webphone = Object.assign(Object.create(Webphone.prototype), {
      _updateSessions: vi.fn(async () => order.push('update')),
      _onCallHold: vi.fn(() => order.push('callHold')),
    }) as Webphone;
    Object.defineProperty(webphone, 'originalSessions', {
      value: { [session.id]: session },
    });

    await webphone._holdOtherSession(null);

    expect(order).toEqual(['update', 'callHold']);
    expect(session.hold).toHaveBeenCalledTimes(1);
  });

  it('stops forwarding hold and resume events once their listeners unsubscribe', () => {
    const events = new EventEmitter();
    const webphone = Object.assign(Object.create(Webphone.prototype), {
      _eventEmitter: events,
    }) as Webphone;
    const onHold = vi.fn();
    const onResume = vi.fn();
    const stopHold = webphone.onCallHold(onHold);
    const stopResume = webphone.onCallResume(onResume);
    const session = { id: 'session-1' };

    events.emit('callHold', session);
    events.emit('callResume', session);
    stopHold();
    stopResume();
    events.emit('callHold', session);
    events.emit('callResume', session);

    expect(onHold).toHaveBeenCalledExactlyOnceWith(session);
    expect(onResume).toHaveBeenCalledExactlyOnceWith(session);
  });

  it('stops any tracks returned without audio and preserves the current microphone', async () => {
    const oldTrack = { kind: 'audio', enabled: true, stop: vi.fn() };
    const strayTrack = { stop: vi.fn() };
    const sender = { track: oldTrack, replaceTrack: vi.fn() };
    const stream = { getAudioTracks: () => [], getTracks: () => [strayTrack] };
    const getUserMedia = vi.fn().mockResolvedValue(stream);
    const mediaDevices = Object.getOwnPropertyDescriptor(
      navigator,
      'mediaDevices',
    );
    const webphone = Object.assign(Object.create(Webphone.prototype), {
      _audioSettings: {
        getInputDeviceOptions: vi.fn().mockResolvedValue(true),
      },
      sessions: [{ id: 'session-1' }],
    }) as Webphone;
    Object.defineProperty(webphone, 'originalSessions', {
      value: {
        'session-1': {
          sessionDescriptionHandler: {
            peerConnection: { getSenders: () => [sender] },
          },
        },
      },
    });
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia },
    });
    try {
      await webphone.changeInputDevice('microphone-2');

      expect(getUserMedia).toHaveBeenCalledExactlyOnceWith({
        audio: true,
        video: false,
      });
      expect(strayTrack.stop).toHaveBeenCalledOnce();
      expect(sender.replaceTrack).not.toHaveBeenCalled();
      expect(oldTrack.stop).not.toHaveBeenCalled();
    } finally {
      if (mediaDevices) {
        Object.defineProperty(navigator, 'mediaDevices', mediaDevices);
      } else {
        Reflect.deleteProperty(navigator, 'mediaDevices');
      }
    }
  });

  it('reconnects four seconds after unload is interrupted with no active call', async () => {
    vi.useFakeTimers();
    try {
      const disconnect = vi.fn();
      const connect = vi.fn().mockResolvedValue(undefined);
      const webphone = Object.assign(Object.create(Webphone.prototype), {
        _portManager: { shared: false },
        rcWebphoneInstance$: { value: {} },
        _disconnect: disconnect,
        connect,
      }) as Webphone;
      Object.defineProperty(webphone, 'originalSessions', { value: {} });
      const unload = { preventDefault: vi.fn() };
      (webphone as any)._handleBeforeUnload(unload);

      expect(unload.preventDefault).not.toHaveBeenCalled();
      expect(disconnect).toHaveBeenCalledOnce();
      await vi.advanceTimersByTimeAsync(3_999);
      expect(connect).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(connect).toHaveBeenCalledExactlyOnceWith({
        force: true,
        skipConnectDelay: true,
        skipDLCheck: true,
      });
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});
