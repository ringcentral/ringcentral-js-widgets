import { vi } from 'vitest';

import type { AudioSettings } from '../AudioSettings';

import { BrowserWebRtcSession } from './WebphoneMedia';

const context = {
  callId: 'call-1',
  direction: 'outbound' as const,
  stunServers: [],
};

const makeTrack = () => ({
  kind: 'audio' as const,
  enabled: true,
  stop: vi.fn(),
});

const makeStream = (track: ReturnType<typeof makeTrack>) =>
  ({
    getAudioTracks: () => [track],
    getTracks: () => [track],
  }) as unknown as MediaStream;

class FakePeerConnection {
  static latest: FakePeerConnection;

  iceGatheringState: RTCIceGatheringState = 'complete';
  localDescription: RTCSessionDescription | null = {
    sdp: 'local-sdp',
  } as RTCSessionDescription;
  ontrack?: RTCPeerConnection['ontrack'];
  addTrack = vi.fn();
  getSenders = vi.fn(() => [] as RTCRtpSender[]);
  createOffer = vi.fn(async () => ({ type: 'offer' as const, sdp: 'offer' }));
  setLocalDescription = vi.fn(async () => undefined);
  close = vi.fn();

  constructor() {
    FakePeerConnection.latest = this;
  }
}

describe('BrowserWebRtcSession media failures', () => {
  let originalMediaDevices: PropertyDescriptor | undefined;
  let session: BrowserWebRtcSession | undefined;

  beforeEach(() => {
    originalMediaDevices = Object.getOwnPropertyDescriptor(
      navigator,
      'mediaDevices',
    );
    vi.stubGlobal('RTCPeerConnection', FakePeerConnection);
  });

  afterEach(() => {
    try {
      session?.dispose();
    } finally {
      session = undefined;
      if (originalMediaDevices) {
        Object.defineProperty(navigator, 'mediaDevices', originalMediaDevices);
      } else {
        Reflect.deleteProperty(navigator, 'mediaDevices');
      }
      vi.unstubAllGlobals();
    }
  });

  const setCapture = (getUserMedia: ReturnType<typeof vi.fn>) => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia },
    });
  };

  it('propagates a default microphone permission failure without retrying', async () => {
    const error = new DOMException('Permission denied', 'NotAllowedError');
    const getUserMedia = vi.fn().mockRejectedValue(error);
    setCapture(getUserMedia);
    session = new BrowserWebRtcSession(context);

    await expect(session.createOffer()).rejects.toBe(error);
    expect(getUserMedia).toHaveBeenCalledExactlyOnceWith({
      audio: true,
      video: false,
    });
    session.dispose();
    expect(FakePeerConnection.latest.close).toHaveBeenCalledOnce();
  });

  it('falls back to the default microphone if configured constraints fail', async () => {
    const track = makeTrack();
    const stream = makeStream(track);
    const getUserMedia = vi
      .fn()
      .mockRejectedValueOnce(new Error('Device unavailable'))
      .mockResolvedValueOnce(stream);
    setCapture(getUserMedia);
    session = new BrowserWebRtcSession(context, {
      getInputDeviceOptions: vi
        .fn()
        .mockResolvedValue({ deviceId: { exact: 'unplugged' } }),
    } as unknown as AudioSettings);

    await expect(session.createOffer()).resolves.toBe('local-sdp');
    expect(getUserMedia.mock.calls).toEqual([
      [{ audio: { deviceId: { exact: 'unplugged' } }, video: false }],
      [{ audio: true, video: false }],
    ]);
    expect(FakePeerConnection.latest.addTrack).toHaveBeenCalledWith(
      track,
      stream,
    );
    session.dispose();
    expect(track.stop).toHaveBeenCalledOnce();
  });

  it('rejects capture without an audio track and closes the peer on disposal', async () => {
    setCapture(
      vi.fn().mockResolvedValue({
        getAudioTracks: () => [],
        getTracks: () => [],
      }),
    );
    session = new BrowserWebRtcSession(context);

    await expect(session.createOffer()).rejects.toThrow(
      'Microphone stream has no audio track',
    );
    expect(FakePeerConnection.latest.addTrack).not.toHaveBeenCalled();
    session.dispose();
    expect(FakePeerConnection.latest.close).toHaveBeenCalledOnce();
  });

  it('reports microphone capture as unavailable when the browser has no media API', async () => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: undefined,
    });
    session = new BrowserWebRtcSession(context);

    await expect(session.createOffer()).rejects.toThrow(
      'Microphone capture is unavailable in this runtime',
    );
    expect(FakePeerConnection.latest.addTrack).not.toHaveBeenCalled();
    session.dispose();
    expect(FakePeerConnection.latest.close).toHaveBeenCalledOnce();
  });

  it('rejects an offer without a local SDP and releases its microphone', async () => {
    class NoSdpPeerConnection extends FakePeerConnection {
      override localDescription = null;
    }
    vi.stubGlobal('RTCPeerConnection', NoSdpPeerConnection);
    const track = makeTrack();
    setCapture(vi.fn().mockResolvedValue(makeStream(track)));
    session = new BrowserWebRtcSession(context);

    await expect(session.createOffer()).rejects.toThrow(
      'WebRTC did not produce a local SDP',
    );
    session.dispose();
    expect(track.stop).toHaveBeenCalledOnce();
    expect(FakePeerConnection.latest.close).toHaveBeenCalledOnce();
  });

  it('keeps the raw microphone usable when noise reduction fails', async () => {
    const track = makeTrack();
    const stream = makeStream(track);
    setCapture(vi.fn().mockResolvedValue(stream));
    const denoiser = vi.fn().mockRejectedValue(new Error('Processor failed'));
    const reset = vi.fn();
    session = new BrowserWebRtcSession(context, undefined, {
      enabled: true,
      denoiser,
      reset,
      setEnabled: vi.fn(),
    });

    await expect(session.createOffer()).resolves.toBe('local-sdp');
    expect(denoiser).toHaveBeenCalledWith('call-1', stream);
    expect(FakePeerConnection.latest.addTrack).toHaveBeenCalledWith(
      track,
      stream,
    );
    session.setMuted(true);
    expect(track.enabled).toBe(false);
    session.dispose();
    expect(track.stop).toHaveBeenCalledOnce();
    expect(reset).toHaveBeenCalledWith('call-1');
  });

  it('rejects DTMF without an available audio sender before and after disposal', async () => {
    setCapture(vi.fn().mockResolvedValue(makeStream(makeTrack())));
    session = new BrowserWebRtcSession(context);

    expect(() => session!.sendDtmf('1')).not.toThrow();
    await expect(session.playDtmf('1')).rejects.toThrow(
      'DTMF sender unavailable',
    );
    await session.createOffer();
    expect(() => session!.sendDtmf('1')).not.toThrow();
    await expect(session.playDtmf('1')).rejects.toThrow(
      'DTMF sender unavailable',
    );
    session.dispose();
    await expect(session.playDtmf('1')).rejects.toThrow(
      'DTMF sender unavailable',
    );
    await expect(session.createOffer()).rejects.toThrow(
      'WebRTC session is disposed',
    );
  });

  it('ignores a streamless remote track and accepts a later audio stream', async () => {
    const audio = { pause: vi.fn(), load: vi.fn(), srcObject: null, volume: 0 };
    const Audio = vi.fn(function () {
      return audio;
    });
    vi.stubGlobal('Audio', Audio);
    setCapture(vi.fn().mockResolvedValue(makeStream(makeTrack())));
    session = new BrowserWebRtcSession(context);
    await session.createOffer();
    const remoteTrack = makeTrack();
    const remoteStream = makeStream(remoteTrack);

    FakePeerConnection.latest.ontrack?.({
      streams: [],
      track: remoteTrack,
    } as unknown as RTCTrackEvent);
    expect(Audio).not.toHaveBeenCalled();
    FakePeerConnection.latest.ontrack?.({
      streams: [remoteStream],
      track: remoteTrack,
    } as unknown as RTCTrackEvent);
    expect(Audio).toHaveBeenCalledOnce();
    expect(audio.srcObject).toBe(remoteStream);
    const replacementStream = makeStream(makeTrack());
    FakePeerConnection.latest.ontrack?.({
      streams: [replacementStream],
      track: remoteTrack,
    } as unknown as RTCTrackEvent);
    expect(Audio).toHaveBeenCalledOnce();
    expect(audio.srcObject).toBe(replacementStream);
    session.dispose();
    expect(audio.srcObject).toBeNull();
    expect(audio.pause).toHaveBeenCalledOnce();
    expect(audio.load).toHaveBeenCalledOnce();
  });
});
