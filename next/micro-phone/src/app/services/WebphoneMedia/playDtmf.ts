const pendingSenders = new WeakMap<RTCDTMFSender, Promise<void>>();
// Leave time for completion/cancellation to reach the SDK's 30-second RPC deadline.
const DTMF_TIMEOUT = 25_000;

/** Serialize native tone buffers and resolve only after the final tonechange. */
export const playDtmf = (
  sender: RTCDTMFSender,
  tones: string,
  signal: AbortSignal,
  duration = 100,
  interToneGap = 50,
): Promise<void> => {
  const previous = pendingSenders.get(sender);
  const deadline = Date.now() + DTMF_TIMEOUT;
  const result = new Promise<void>((resolve, reject) => {
    let finished = false;
    let started = false;
    const finish = (error?: unknown) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      sender.removeEventListener('tonechange', onToneChange);
      signal.removeEventListener('abort', onAbort);
      if (error) {
        if (started) {
          try {
            sender.insertDTMF('');
          } catch {
            // Closing a peer connection can make its DTMF sender unavailable.
          }
        }
        reject(error);
      } else resolve();
    };
    const onToneChange = (event: RTCDTMFToneChangeEvent) => {
      if (event.tone === '') finish();
    };
    const onAbort = () => finish(new Error('DTMF playback cancelled'));
    const onTimeout = () =>
      finish(
        Object.assign(new Error('DTMF playback timed out'), {
          code: 'deadlineExceeded',
        }),
      );
    const timer = setTimeout(onTimeout, DTMF_TIMEOUT);
    const start = () => {
      if (finished) return;
      if (signal.aborted) {
        onAbort();
        return;
      }
      if (Date.now() >= deadline) {
        onTimeout();
        return;
      }
      if (!tones || !/^[0-9A-D#*,]+$/i.test(tones)) {
        finish(new Error('Invalid DTMF sequence'));
        return;
      }
      sender.addEventListener('tonechange', onToneChange);
      started = true;
      try {
        sender.insertDTMF(tones, duration, interToneGap);
      } catch (error) {
        finish(error);
      }
    };
    signal.addEventListener('abort', onAbort, { once: true });
    if (signal.aborted) onAbort();
    else if (previous) void previous.then(start);
    else start();
  });
  // A cancelled queued request must not let later sends overtake an active buffer.
  const settled = result.catch(() => undefined);
  const tail = previous ? previous.then(() => settled) : settled;
  pendingSenders.set(sender, tail);
  void tail.then(() => {
    if (pendingSenders.get(sender) === tail) pendingSenders.delete(sender);
  });
  return result;
};
