import { vi } from 'vitest';

import { playDtmf } from './playDtmf';

const createSender = () => {
  const events = new EventTarget();
  const insertDTMF = vi.fn();
  const sender = Object.assign(events, {
    insertDTMF,
  }) as unknown as RTCDTMFSender;
  const tone = (value: string) =>
    events.dispatchEvent(
      Object.assign(new Event('tonechange'), { tone: value }),
    );
  return { sender, insertDTMF, tone };
};

describe('native DTMF completion', () => {
  test('submits digits and pauses once and waits for the final empty tone', async () => {
    const { sender, insertDTMF, tone } = createSender();
    const controller = new AbortController();
    let finished = false;
    const playing = playDtmf(
      sender,
      '1234567890123456,,78#',
      controller.signal,
    ).then(() => {
      finished = true;
    });
    expect(insertDTMF).toHaveBeenCalledExactlyOnceWith(
      '1234567890123456,,78#',
      100,
      50,
    );
    tone('1');
    tone(',');
    await Promise.resolve();
    expect(finished).toBe(false);
    tone('');
    await playing;
    expect(finished).toBe(true);
    controller.abort();
    expect(insertDTMF).toHaveBeenCalledTimes(1);
  });

  test('queues later submissions without replacing the active tone buffer', async () => {
    const { sender, insertDTMF, tone } = createSender();
    const signal = new AbortController().signal;
    const first = playDtmf(sender, '1234', signal);
    const second = playDtmf(sender, '56', signal);
    expect(insertDTMF).toHaveBeenCalledTimes(1);
    tone('');
    await first;
    await vi.waitFor(() => expect(insertDTMF).toHaveBeenCalledTimes(2));
    expect(insertDTMF).toHaveBeenLastCalledWith('56', 100, 50);
    tone('');
    await second;
  });

  test('call closure cancels active and queued playback and clears pending tones', async () => {
    const { sender, insertDTMF } = createSender();
    const controller = new AbortController();
    const first = playDtmf(sender, ',1234', controller.signal).catch(
      (error) => error,
    );
    const second = playDtmf(sender, '56', controller.signal).catch(
      (error) => error,
    );
    controller.abort();
    expect(await first).toMatchObject({ message: 'DTMF playback cancelled' });
    expect(await second).toMatchObject({ message: 'DTMF playback cancelled' });
    expect(insertDTMF.mock.calls).toEqual([[',1234', 100, 50], ['']]);
  });

  test('checks for cancellation before playing a queued sequence even if the abort event was intercepted', async () => {
    const { sender, insertDTMF, tone } = createSender();
    const first = playDtmf(sender, '12', new AbortController().signal);
    const controller = new AbortController();
    controller.signal.addEventListener(
      'abort',
      (event) => event.stopImmediatePropagation(),
      { once: true },
    );
    const cancelled = playDtmf(sender, '34', controller.signal).catch(
      (error: unknown) => error,
    );

    controller.abort();
    tone('');
    await first;
    expect(await cancelled).toMatchObject({
      message: 'DTMF playback cancelled',
    });

    expect(insertDTMF).toHaveBeenCalledExactlyOnceWith('12', 100, 50);
  });

  test.each(['', '1Z'])(
    'rejects invalid tones %j before using the sender',
    async (tones) => {
      const { sender, insertDTMF } = createSender();

      await expect(
        playDtmf(sender, tones, new AbortController().signal),
      ).rejects.toThrow('Invalid DTMF sequence');

      expect(insertDTMF).not.toHaveBeenCalled();
    },
  );

  test('reports a native playback error and lets the next sequence run', async () => {
    const { sender, insertDTMF, tone } = createSender();
    const error = new Error('Sender unavailable');
    const signal = new AbortController().signal;
    insertDTMF.mockImplementationOnce(() => {
      throw error;
    });

    await expect(playDtmf(sender, '12', signal)).rejects.toBe(error);
    expect(insertDTMF.mock.calls).toEqual([['12', 100, 50], ['']]);

    const playing = playDtmf(sender, '34', signal, 150, 75);
    await vi.waitFor(() =>
      expect(insertDTMF).toHaveBeenLastCalledWith('34', 150, 75),
    );
    tone('');
    await expect(playing).resolves.toBeUndefined();
  });

  test('bounds a missing completion signal and clears its listener', async () => {
    vi.useFakeTimers();
    try {
      const { sender, tone } = createSender();
      const remove = vi.spyOn(sender, 'removeEventListener');
      const playing = playDtmf(
        sender,
        '1234',
        new AbortController().signal,
      ).catch((error) => error);
      await vi.advanceTimersByTimeAsync(30_000);
      expect(await playing).toMatchObject({ code: 'deadlineExceeded' });
      expect(remove).toHaveBeenCalledWith('tonechange', expect.any(Function));
      tone('');
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  test('a queued sequence expires without playing after its caller deadline', async () => {
    vi.useFakeTimers();
    try {
      const { sender, insertDTMF } = createSender();
      const signal = new AbortController().signal;
      const first = playDtmf(sender, '1234', signal).catch((error) => error);
      const second = playDtmf(sender, '56', signal).catch((error) => error);
      await vi.advanceTimersByTimeAsync(30_000);
      expect(await first).toMatchObject({ code: 'deadlineExceeded' });
      expect(await second).toMatchObject({ code: 'deadlineExceeded' });
      expect(insertDTMF.mock.calls).toEqual([['1234', 100, 50], ['']]);
    } finally {
      vi.useRealTimers();
    }
  });

  test('cancelling a queued request does not let a later request replace active tones', async () => {
    const { sender, insertDTMF, tone } = createSender();
    const first = playDtmf(sender, '1234', new AbortController().signal);
    const controller = new AbortController();
    const cancelled = playDtmf(sender, '56', controller.signal).catch(
      (error) => error,
    );
    controller.abort();
    await cancelled;
    const last = playDtmf(sender, '78', new AbortController().signal);
    expect(insertDTMF).toHaveBeenCalledTimes(1);
    tone('');
    await first;
    await vi.waitFor(() => expect(insertDTMF).toHaveBeenCalledTimes(2));
    expect(insertDTMF).toHaveBeenLastCalledWith('78', 100, 50);
    tone('');
    await last;
  });
});
