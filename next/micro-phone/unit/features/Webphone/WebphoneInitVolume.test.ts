import {
  AppFeatures,
  Auth,
  Client,
  ExtensionDevice,
  ExtensionFeatures,
  RegionSettings,
  RingCentralExtensions,
} from '@ringcentral-integration/micro-auth/src/app/services';
import { NumberValidate } from '@ringcentral-integration/micro-contacts/src/app/services';
import {
  Brand,
  SleepDetector,
  Toast,
  ToastManager,
} from '@ringcentral-integration/micro-core/src/app/services';
import {
  action,
  injectable,
  PortManager,
  RcModule,
  RouterPlugin,
  SharedAppOptions,
  state,
  StoragePlugin,
  testBed,
} from '@ringcentral-integration/next-core';
import type { App } from 'reactant';
import { firstValueFrom } from 'rxjs';
import { vi } from 'vitest';

import { AudioSettings, Webphone } from '../../../src/app/services';

const INITIAL_CALL_VOLUME = 0.25;
const INITIAL_RINGTONE_VOLUME = 0.4;

@injectable({
  name: 'FakeAudioSettings',
})
class FakeAudioSettings extends RcModule {
  supportDevices = true;

  @state
  callVolume = INITIAL_CALL_VOLUME;

  @state
  ringtoneVolume = INITIAL_RINGTONE_VOLUME;

  @state
  outputDeviceId = 'default';

  @state
  ringtoneDeviceId = 'default';

  @action
  setCallVolume(callVolume: number) {
    this.callVolume = callVolume;
  }

  @action
  setRingtoneVolume(ringtoneVolume: number) {
    this.ringtoneVolume = ringtoneVolume;
  }

  @action
  setOutputDeviceId(outputDeviceId: string) {
    this.outputDeviceId = outputDeviceId;
  }

  @action
  setRingtoneDeviceId(ringtoneDeviceId: string) {
    this.ringtoneDeviceId = ringtoneDeviceId;
  }
}

@injectable({
  name: 'FakeAuth',
})
class FakeAuth extends RcModule {
  @state
  loggedIn = true;

  addBeforeLogoutHandler = vi.fn();

  @action
  setLoggedIn(loggedIn: boolean) {
    this.loggedIn = loggedIn;
  }
}

function createApp({
  supportDevices = true,
}: {
  supportDevices?: boolean;
} = {}) {
  const app = testBed({
    modules: [
      {
        provide: SharedAppOptions,
        useValue: {
          name: 'internal-test',
          type: 'SharedWorker',
          coworker: {
            isCoworker: true,
          },
        },
      },
      {
        provide: Auth,
        useClass: FakeAuth,
      },
      {
        provide: Toast,
        useValue: {},
      },
      {
        provide: ToastManager,
        useValue: {},
      },
      {
        provide: Client,
        useValue: {},
      },
      {
        provide: NumberValidate,
        useValue: {
          ready: true,
        },
      },
      {
        provide: AppFeatures,
        useValue: {
          ready: true,
        },
      },
      {
        provide: ExtensionFeatures,
        useValue: {
          ready: true,
        },
      },
      {
        provide: ExtensionDevice,
        useValue: {},
      },
      {
        provide: Brand,
        useValue: {},
      },
      {
        provide: SleepDetector,
        useValue: {},
      },
      {
        provide: RegionSettings,
        useValue: {},
      },
      {
        provide: RouterPlugin,
        useValue: {},
      },
      {
        provide: AudioSettings,
        useClass: FakeAudioSettings,
      },
      {
        provide: StoragePlugin,
        useValue: {
          enable: () => undefined,
        },
      },
      {
        provide: PortManager,
        useValue: {
          shared: false,
          isServer: true,
          isWorkerMode: false,
          isMainTab: true,
          checkMainTabMapping: new Map(),
          customClientDelegateNameMapping: new Map(),
        },
      },
      {
        provide: RingCentralExtensions,
        useValue: {},
      },
    ],
    main: Webphone,
  });

  const audioSettings = app.container.got(AudioSettings) as FakeAudioSettings;
  audioSettings.supportDevices = supportDevices;

  return app;
}

function getRemoteVideo() {
  const remoteVideo = document.getElementById('remoteVideo');
  if (!(remoteVideo instanceof HTMLVideoElement)) {
    throw new Error('Remote video element was not prepared');
  }
  return remoteVideo;
}

function removeVideoElements() {
  document
    .querySelectorAll('#remoteVideo, #localVideo')
    .forEach((element) => element.remove());
}

describe('Webphone init volume', () => {
  let app: App<Webphone, never, never> | undefined;
  let setSinkId: import('vitest').Mock;

  beforeEach(() => {
    setSinkId = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(HTMLMediaElement.prototype, 'setSinkId', {
      configurable: true,
      writable: true,
      value: setSinkId,
    });
    Object.defineProperty(HTMLMediaElement.prototype, 'sinkId', {
      configurable: true,
      writable: true,
      value: '',
    });
  });

  afterEach(() => {
    app?.destroy();
    app = undefined;
    removeVideoElements();
    delete (HTMLMediaElement.prototype as { setSinkId?: unknown }).setSinkId;
  });

  test('ignores later device and volume changes after pagehide removes the video elements', async () => {
    app = createApp();
    const webphone = app.instance;
    const audioSettings = app.container.got(AudioSettings) as FakeAudioSettings;
    await firstValueFrom(webphone.ready$);
    const warn = vi
      .spyOn((webphone as any).logger, 'warn')
      .mockImplementation(() => undefined);
    const disconnect = vi.spyOn(webphone, '_disconnect').mockResolvedValue();
    try {
      window.dispatchEvent(new Event('pagehide'));
      expect(document.getElementById('remoteVideo')).toBeNull();
      const sinkCalls = setSinkId.mock.calls.length;

      audioSettings.setOutputDeviceId('speaker-after-pagehide');
      audioSettings.setCallVolume(0.8);

      expect(setSinkId).toHaveBeenCalledTimes(sinkCalls);
      expect(warn).toHaveBeenCalledWith(
        'Remote video element not found while updating sink ID',
      );
      expect(warn).toHaveBeenCalledWith(
        'Remote video element not found while updating volume',
      );
      expect(disconnect).toHaveBeenCalledOnce();
    } finally {
      disconnect.mockRestore();
      warn.mockRestore();
    }
  });

  test('applies stored call volume before ready and reapplies the latest volume once ready', async () => {
    app = createApp({ supportDevices: false });
    const webphone = app.instance;
    const audioSettings = app.container.got(AudioSettings) as FakeAudioSettings;
    const setVolume = vi.fn();
    webphone.rcWebphoneInstance$.next({
      userAgent: {
        audioHelper: {
          setVolume,
        },
      },
    } as never);

    expect(webphone.ready).toBe(false);
    expect(getRemoteVideo().volume).toBe(INITIAL_CALL_VOLUME);

    audioSettings.setCallVolume(0.7);
    audioSettings.setRingtoneVolume(0.15);
    expect(getRemoteVideo().volume).toBe(INITIAL_CALL_VOLUME);
    expect(setVolume).not.toHaveBeenCalled();

    await firstValueFrom(webphone.ready$);

    expect(getRemoteVideo().volume).toBe(0.7);
    expect(setVolume).toHaveBeenCalledWith(0.15);

    audioSettings.setCallVolume(0.85);
    audioSettings.setRingtoneVolume(0.05);

    expect(getRemoteVideo().volume).toBe(0.85);
    expect(setVolume).toHaveBeenCalledWith(0.05);
  });

  test('updates output and ringtone devices only after audio listeners start', async () => {
    app = createApp();
    const webphone = app.instance;
    const audioSettings = app.container.got(AudioSettings) as FakeAudioSettings;
    const setDeviceId = vi.fn();
    webphone.rcWebphoneInstance$.next({
      userAgent: {
        audioHelper: {
          setVolume: vi.fn(),
          setDeviceId,
        },
      },
    } as never);

    audioSettings.setOutputDeviceId('speaker-2');
    audioSettings.setRingtoneDeviceId('ringer-2');
    expect(setSinkId).not.toHaveBeenCalled();
    expect(setDeviceId).not.toHaveBeenCalled();

    await firstValueFrom(webphone.ready$);

    expect(setSinkId).toHaveBeenCalledWith('speaker-2');
    expect(setDeviceId).toHaveBeenCalledWith('ringer-2');

    audioSettings.setOutputDeviceId('speaker-3');
    audioSettings.setRingtoneDeviceId('ringer-3');

    expect(setSinkId).toHaveBeenCalledWith('speaker-3');
    expect(setDeviceId).toHaveBeenCalledWith('ringer-3');
  });

  test('stops applying audio setting changes while reset and resumes after the next ready', async () => {
    app = createApp({ supportDevices: false });
    const webphone = app.instance;
    const audioSettings = app.container.got(AudioSettings) as FakeAudioSettings;
    const auth = app.container.got(Auth) as FakeAuth;

    await firstValueFrom(webphone.ready$);
    expect(getRemoteVideo().volume).toBe(INITIAL_CALL_VOLUME);

    auth.setLoggedIn(false);
    await firstValueFrom(webphone.resetting$);

    audioSettings.setCallVolume(0.1);
    expect(getRemoteVideo().volume).toBe(INITIAL_CALL_VOLUME);

    auth.setLoggedIn(true);
    await firstValueFrom(webphone.ready$);

    expect(getRemoteVideo().volume).toBe(0.1);
  });
});
