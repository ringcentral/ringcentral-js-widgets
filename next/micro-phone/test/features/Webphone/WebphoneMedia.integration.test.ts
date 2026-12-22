import {
  createSharedApp,
  injectable,
  PortManager,
  RcModule,
  mockPairTransports,
} from '@ringcentral-integration/next-core';
import { vi } from 'vitest';

import { AudioSettings } from '../../../src/app/services/AudioSettings';

import { WebphoneMedia, webphoneMediaOwnerRole } from '../../../src/app/services/WebphoneMedia/WebphoneMedia';

class FakePeerConnection {
  iceGatheringState: RTCIceGatheringState = 'complete';

  localDescription = { sdp: 'shared-offer' } as RTCSessionDescription;

  createOffer = vi.fn(async () => ({ type: 'offer' as const, sdp: 'offer' }));

  setLocalDescription = vi.fn(async () => undefined);

  addTrack = vi.fn();

  getSenders = vi.fn(() => [] as RTCRtpSender[]);

  close = vi.fn();
}

@injectable({ name: 'WebphoneMediaIntegrationApp' })
class WebphoneMediaIntegrationApp extends RcModule {
  constructor(
    readonly media: WebphoneMedia,
    readonly portManager: PortManager,
  ) {
    super();
  }
}

const createModules = () => [
  WebphoneMedia,
  {
    provide: AudioSettings,
    useValue: {
      callVolume: 0.5,
      outputDeviceId: 'default',
      getInputDeviceOptions: vi.fn().mockResolvedValue(undefined),
    },
  },
];

const waitFor = async (predicate: () => boolean) => {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  throw new Error('Timed out waiting for shared media state');
};

describe('WebphoneMedia SharedWorker integration', () => {
  it('delegates one provider to the media owner and releases it after disposal', async () => {
    const originalPeerConnection = Object.getOwnPropertyDescriptor(
      globalThis,
      'RTCPeerConnection',
    );
    const originalMediaDevices = Object.getOwnPropertyDescriptor(
      navigator,
      'mediaDevices',
    );
    const transports = mockPairTransports();
    const peerConnections: FakePeerConnection[] = [];

    Object.defineProperty(globalThis, 'RTCPeerConnection', {
      configurable: true,
      value: class extends FakePeerConnection {
        constructor() {
          super();
          peerConnections.push(this);
        }
      },
    });
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn().mockResolvedValue({
          getAudioTracks: () => [
            { enabled: true, kind: 'audio', stop: vi.fn() },
          ],
          getTracks: () => [],
        }),
      },
    });

    const serverApp = await createSharedApp({
      modules: createModules(),
      main: WebphoneMediaIntegrationApp,
      share: {
        name: 'webphone-media-provider',
        type: 'SharedWorker',
        port: 'server',
        transports: { server: transports[0] },
      },
    });
    const clientApp = await createSharedApp({
      modules: createModules(),
      main: WebphoneMediaIntegrationApp,
      share: {
        name: 'webphone-media-provider',
        type: 'SharedWorker',
        port: 'client',
        transports: { client: transports[1] },
      },
    });

    try {
      await clientApp.instance.media.ensureMediaOwner();
      await waitFor(
        () =>
          serverApp.instance.portManager.getRoleState(
            webphoneMediaOwnerRole.role,
          ).phase === 'owned',
      );

      const provider = serverApp.instance.media.factory({
        callId: 'call-1',
        direction: 'outbound',
        stunServers: [],
      });
      await provider.createOffer();

      await waitFor(
        () => (clientApp.instance.media as any)._sessions.size === 1,
      );
      expect(peerConnections).toHaveLength(1);
      expect((serverApp.instance.media as any)._providerContexts.size).toBe(1);

      const tones = new EventTarget();
      const insertDTMF = vi.fn();
      peerConnections[0].getSenders.mockReturnValue([
        {
          track: { kind: 'audio' },
          dtmf: Object.assign(tones, { insertDTMF }),
        } as unknown as RTCRtpSender,
      ]);
      let completed = false;
      const playing = serverApp.instance.media
        .playDtmf('call-1', '1234567890123456,,78#')
        .then(() => {
          completed = true;
        });
      await waitFor(() => insertDTMF.mock.calls.length === 1);
      expect(insertDTMF).toHaveBeenCalledWith('1234567890123456,,78#', 100, 70);
      expect(completed).toBe(false);
      tones.dispatchEvent(Object.assign(new Event('tonechange'), { tone: '' }));
      await playing;
      expect(completed).toBe(true);
      const cancelled = serverApp.instance.media
        .playDtmf('call-1', ',123')
        .catch((error) => error);
      await waitFor(() => insertDTMF.mock.calls.length === 2);

      provider.dispose();

      expect(await cancelled).toMatchObject({
        errors: [{ message: 'DTMF playback cancelled' }],
      });

      await waitFor(
        () => (clientApp.instance.media as any)._sessions.size === 0,
      );
      expect((serverApp.instance.media as any)._providerContexts.size).toBe(0);
      await waitFor(
        () =>
          serverApp.instance.portManager.getRoleState(
            webphoneMediaOwnerRole.role,
          ).phase === 'unavailable',
      );
    } finally {
      clientApp.destroy();
      serverApp.destroy();
      if (originalPeerConnection) {
        Object.defineProperty(
          globalThis,
          'RTCPeerConnection',
          originalPeerConnection,
        );
      } else {
        delete (globalThis as { RTCPeerConnection?: unknown })
          .RTCPeerConnection;
      }
      if (originalMediaDevices) {
        Object.defineProperty(navigator, 'mediaDevices', originalMediaDevices);
      }
    }
  });
});
