import { vi } from 'vitest';

import { ActiveCallControl } from './ActiveCallControl';

describe('ActiveCallControl answer client', () => {
  const createSessionWaitControl = (callStatus = 'connecting') => {
    let onStart!: (session: { id: string }) => void;
    let onEnd!: (session: { id: string }) => void;
    const unsubscribeStart = vi.fn();
    const unsubscribeEnd = vi.fn();
    const control = Object.create(ActiveCallControl.prototype) as any;
    Object.defineProperty(control, 'logger', { value: { log: vi.fn() } });
    control._webphone = {
      sessions: [{ id: 'session-1', callStatus }],
      onCallStart: vi.fn((handler) => {
        onStart = handler;
        return unsubscribeStart;
      }),
      onCallEnd: vi.fn((handler) => {
        onEnd = handler;
        return unsubscribeEnd;
      }),
    };
    return {
      control,
      onStart: (session: { id: string }) => onStart(session),
      onEnd: (session: { id: string }) => onEnd(session),
      unsubscribeStart,
      unsubscribeEnd,
    };
  };

  it('waits for the matching conference session start event', async () => {
    const { control, onStart, onEnd, unsubscribeStart, unsubscribeEnd } =
      createSessionWaitControl();

    const waiting = control._waitForWebphoneSessionAccepted('session-1');
    onStart({ id: 'other-session' });
    onStart({ id: 'session-1' });
    onEnd({ id: 'session-1' });

    await expect(waiting).resolves.toBe('session-1');
    expect(unsubscribeStart).toHaveBeenCalledTimes(1);
    expect(unsubscribeEnd).toHaveBeenCalledTimes(1);
  });

  it('rejects when the conference session ends before acceptance', async () => {
    const { control, onEnd } = createSessionWaitControl();

    const waiting = control._waitForWebphoneSessionAccepted('session-1');
    onEnd({ id: 'session-1' });

    await expect(waiting).rejects.toThrow('conferencing failed');
  });

  it.each([
    ['connected', true],
    ['finished', false],
  ])(
    'settles immediately for a current %s session',
    async (callStatus, succeeds) => {
      const { control } = createSessionWaitControl(callStatus);

      const waiting = control._waitForWebphoneSessionAccepted('session-1');

      if (succeeds) {
        await expect(waiting).resolves.toBe('session-1');
      } else {
        await expect(waiting).rejects.toThrow('conferencing failed');
      }
    },
  );

  it('rejects when the conference session is missing', async () => {
    const { control } = createSessionWaitControl();

    await expect(
      control._waitForWebphoneSessionAccepted('missing-session'),
    ).rejects.toThrow('conferencing session not found');
  });

  it('rejects when the conference session acceptance times out', async () => {
    vi.useFakeTimers();
    try {
      const { control } = createSessionWaitControl();
      const waiting = control._waitForWebphoneSessionAccepted('session-1');

      vi.runOnlyPendingTimers();

      await expect(waiting).rejects.toThrow('conferencing timeout');
    } finally {
      vi.useRealTimers();
    }
  });

  it.each(['answer', 'answerAndHold', 'answerAndEnd'] as const)(
    'claims the initiating client before %s reaches the server',
    async (method) => {
      const order: string[] = [];
      let resolveClaim!: () => void;
      const claim = new Promise<void>((resolve) => {
        resolveClaim = resolve;
      });
      const control = Object.create(ActiveCallControl.prototype) as any;
      control._clientInteraction = {
        ensureCurrentClient: vi.fn(async () => {
          order.push('claim:start');
          await claim;
          order.push('claim:end');
        }),
      };
      control._getCurrentDeviceCallsBySessionId = vi
        .fn()
        .mockReturnValue('webphone-call');
      control._webphone = {
        switchWebphoneInstance: vi.fn(async () => {
          order.push('switch');
          return false;
        }),
      };
      control._answer = vi.fn(async () => {
        order.push('answer');
      });
      control._answerAndEndOnServer = vi.fn(async () => {
        order.push('answerAndEnd');
      });

      const pendingAnswer = control[method]('telephony-call');
      await Promise.resolve();

      expect(order).toEqual(['claim:start']);

      resolveClaim();
      await pendingAnswer;

      expect(order).toEqual([
        'claim:start',
        'claim:end',
        ...(method === 'answerAndEnd'
          ? ['answerAndEnd']
          : ['switch', 'answer']),
      ]);
    },
  );

  it('continues through server fallback when the interaction claim fails', async () => {
    const control = Object.create(ActiveCallControl.prototype) as any;
    const warn = vi.fn();
    Object.defineProperty(control, 'logger', { value: { warn } });
    control._clientInteraction = {
      ensureCurrentClient: vi.fn().mockRejectedValue(new Error('offline')),
    };
    control._getCurrentDeviceCallsBySessionId = vi
      .fn()
      .mockReturnValue('webphone-call');
    control._webphone = {
      switchWebphoneInstance: vi.fn().mockResolvedValue(false),
    };
    control._answer = vi.fn().mockResolvedValue(undefined);

    await control.answer('telephony-call');

    expect(warn).toHaveBeenCalledTimes(1);
    expect(control._answer).toHaveBeenCalledWith('telephony-call', false);
  });
});
