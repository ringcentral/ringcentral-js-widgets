import {
  action,
  ClientInteraction,
  getRef,
  injectable,
  Initiator,
  lastInteractedClientRole,
  PortDetector,
  PortManager,
  RcModule,
  state,
  systemRoles,
  testBed,
} from '@ringcentral-integration/next-core';
import { executeRoleMethod } from '@ringcentral-integration/next-core/src/lib/decorators/delegateRole';
import { BehaviorSubject } from 'rxjs';
import { vi } from 'vitest';

import { AudioSettings } from '../AudioSettings';
import type {
  WebphoneLike,
  WebphoneNormalizedSession,
} from '../Webphone/WebphoneApi.interface';

import { WebphoneAlerting } from './WebphoneAlerting';

type RingingState = Pick<WebphoneNormalizedSession, 'direction' | 'callStatus'>;
const incoming: RingingState = {
  direction: 'Inbound',
  callStatus: 'connecting',
};

@injectable({ name: 'AlertingLegacyWebphone' })
class AlertingLegacyWebphone extends RcModule {
  readonly incomingAudio = 'ringtone.mp3';
  @state sessions: RingingState[] = [];

  @action
  setSessions(sessions: RingingState[]) {
    this.sessions = sessions;
  }
}

describe('WebphoneAlerting', () => {
  it('leaves ringing subscriptions to the authoritative shared app', () => {
    const sessions$ = new BehaviorSubject<any[]>([]);
    const alerting = new WebphoneAlerting(
      { sessions$ } as unknown as WebphoneLike,
      { ringtoneDeviceId: 'default', ringtoneVolume: 0.5 } as AudioSettings,
      { shared: true, isServer: false } as PortManager,
    );

    alerting.onInit();
    try {
      expect(sessions$.observed).toBe(false);
    } finally {
      alerting.onReset();
    }
  });

  it.each(['device-off', 'ring-ended'] as const)(
    'skips starting a ringtone for a queued alert when %s',
    async (status) => {
      const sessions$ = new BehaviorSubject<any[]>([]);
      const alerting = new WebphoneAlerting(
        { sessions$, incomingAudio: 'ringtone.mp3' } as unknown as WebphoneLike,
        {
          ringtoneDeviceId: status === 'device-off' ? 'off' : 'default',
          ringtoneVolume: 0.5,
        } as AudioSettings,
        { shared: false, isServer: false } as PortManager,
      );
      const play = vi
        .spyOn(alerting, 'playRingtone')
        .mockResolvedValue(undefined);
      const fallback = vi
        .spyOn(alerting, 'showNotification')
        .mockResolvedValue(true);
      alerting.onInit();
      try {
        sessions$.next([{ direction: 'Inbound', callStatus: 'connecting' }]);
        if (status === 'ring-ended') sessions$.next([]);
        await Promise.resolve();
        expect(play).not.toHaveBeenCalled();
        expect(fallback).not.toHaveBeenCalled();
      } finally {
        alerting.onReset();
      }
    },
  );

  it('uses the configured local sink for fallback playback and respects disabled output', async () => {
    const alerting = new WebphoneAlerting(
      { sessions$: new BehaviorSubject<any[]>([]) } as unknown as WebphoneLike,
      { ringtoneDeviceId: 'default', ringtoneVolume: 0.5 } as AudioSettings,
      { shared: false, isServer: false } as PortManager,
    );
    const audio = {
      src: '',
      loop: false,
      volume: 0,
      setSinkId: vi.fn().mockResolvedValue(undefined),
      play: vi.fn().mockResolvedValue(undefined),
      pause: vi.fn(),
      removeAttribute: vi.fn(),
      load: vi.fn(),
    };
    const createAudio = vi.fn(() => audio);
    vi.stubGlobal('Audio', createAudio);
    try {
      await alerting.playRingtoneOnElectedClient(
        'ring-epoch',
        'ringtone.mp3',
        0.5,
        'off',
      );
      expect(createAudio).not.toHaveBeenCalled();
      await alerting.playRingtoneOnElectedClient(
        'ring-epoch',
        'ringtone.mp3',
        0.5,
        'headset',
      );
      expect(audio.setSinkId).toHaveBeenCalledExactlyOnceWith('headset');
      expect(audio.play).toHaveBeenCalledOnce();
      expect(audio.volume).toBe(0.5);
    } finally {
      await alerting.stopRingtone('ring-epoch');
      vi.unstubAllGlobals();
    }
    expect(audio.pause).toHaveBeenCalledOnce();
  });

  it('requests permission, deduplicates notifications, and closes the alert epoch', async () => {
    const NotificationConstructor = vi.fn(() => ({
      close: vi.fn(),
    }));
    const requestPermission = vi.fn().mockResolvedValue('granted');
    Object.assign(NotificationConstructor, {
      permission: 'granted',
      requestPermission,
    });
    const previousNotification = globalThis.Notification;
    globalThis.Notification =
      NotificationConstructor as unknown as typeof Notification;

    const alerting = new WebphoneAlerting(
      { sessions$: new BehaviorSubject<any[]>([]) } as unknown as WebphoneLike,
      { ringtoneDeviceId: 'default', ringtoneVolume: 0.5 } as AudioSettings,
      { shared: false, isServer: false } as any,
      {} as any,
    );

    try {
      await expect(alerting.requestNotificationPermission()).resolves.toBe(
        'granted',
      );
      expect(requestPermission).toHaveBeenCalledTimes(1);

      await expect(alerting.showNotification('epoch-1')).resolves.toBe(true);
      await expect(alerting.showNotification('epoch-1')).resolves.toBe(true);
      expect(NotificationConstructor).toHaveBeenCalledTimes(1);
      expect(NotificationConstructor).toHaveBeenCalledWith('Incoming call');

      await alerting.closeNotification('other-epoch');
      expect(
        NotificationConstructor.mock.results[0].value.close,
      ).not.toHaveBeenCalled();
      await alerting.closeNotification('epoch-1');
      expect(
        NotificationConstructor.mock.results[0].value.close,
      ).toHaveBeenCalledTimes(1);
    } finally {
      globalThis.Notification = previousNotification;
    }
  });

  it('does not create notifications without browser support or permission', async () => {
    const previousNotification = globalThis.Notification;
    const NotificationConstructor = vi.fn();
    Object.assign(NotificationConstructor, { permission: 'denied' });
    globalThis.Notification =
      NotificationConstructor as unknown as typeof Notification;

    const alerting = new WebphoneAlerting(
      { sessions$: new BehaviorSubject<any[]>([]) } as unknown as WebphoneLike,
      { ringtoneDeviceId: 'default', ringtoneVolume: 0.5 } as AudioSettings,
      { shared: false, isServer: false } as any,
      {} as any,
    );

    try {
      await expect(alerting.showNotification('epoch-1')).resolves.toBe(false);
      expect(NotificationConstructor).not.toHaveBeenCalled();

      globalThis.Notification = undefined as unknown as typeof Notification;
      await expect(alerting.requestNotificationPermission()).resolves.toBe(
        'unsupported',
      );
    } finally {
      globalThis.Notification = previousNotification;
    }
  });

  it('shows and closes a native notification through the ringing fallback', async () => {
    const sessions$ = new BehaviorSubject<any[]>([]);
    const notification = { close: vi.fn() };
    const NotificationConstructor = vi.fn(() => notification);
    Object.assign(NotificationConstructor, { permission: 'granted' });
    const previousNotification = globalThis.Notification;
    globalThis.Notification =
      NotificationConstructor as unknown as typeof Notification;

    const alerting = new WebphoneAlerting(
      { sessions$, incomingAudio: 'ringtone.mp3' } as unknown as WebphoneLike,
      { ringtoneDeviceId: 'default', ringtoneVolume: 0.5 } as AudioSettings,
      {
        shared: true,
        isServer: true,
        getRoleStateStreams: () => ({
          roleState$: new BehaviorSubject({ phase: 'unavailable', owners: [] }),
        }),
      } as any,
      {} as any,
    );
    vi.spyOn(alerting, 'playRingtone').mockRejectedValue(
      new Error('autoplay blocked'),
    );
    vi.spyOn(alerting, 'playRingtoneOnElectedClient').mockRejectedValue(
      new Error('no elected client playback'),
    );

    try {
      alerting.onInit();
      sessions$.next([{ direction: 'Inbound', callStatus: 'connecting' }]);
      await new Promise((resolve) => setTimeout(resolve, 0));
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(NotificationConstructor).toHaveBeenCalledWith('Incoming call');

      sessions$.next([]);
      await new Promise((resolve) => setTimeout(resolve, 0));
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(notification.close).toHaveBeenCalledTimes(1);
    } finally {
      alerting.onReset();
      globalThis.Notification = previousNotification;
    }
  });

  it('plays on inbound ringing and stops after the last ringing call ends', async () => {
    const sessions$ = new BehaviorSubject<any[]>([]);
    const audio = {
      src: '',
      loop: false,
      volume: 0,
      play: vi.fn().mockResolvedValue(undefined),
      pause: vi.fn(),
      removeAttribute: vi.fn(),
      load: vi.fn(),
    };
    const AudioConstructor = vi.fn(() => audio);
    const previousAudio = globalThis.Audio;
    globalThis.Audio = AudioConstructor as unknown as typeof Audio;

    const alerting = new WebphoneAlerting(
      {
        sessions$,
        incomingAudio: 'ringtone.mp3',
      } as unknown as WebphoneLike,
      {
        ringtoneDeviceId: 'default',
        ringtoneVolume: 0.5,
      } as AudioSettings,
      { shared: false, isServer: false } as any,
      {} as any,
    );

    try {
      alerting.onInit();
      sessions$.next([
        {
          direction: 'Inbound',
          callStatus: 'connecting',
        },
      ]);
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(AudioConstructor).toHaveBeenCalledTimes(1);
      expect(audio.play).toHaveBeenCalledTimes(1);

      sessions$.next([]);
      await new Promise((resolve) => setTimeout(resolve, 0));
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(audio.pause).toHaveBeenCalledTimes(1);
    } finally {
      alerting.onReset();
      globalThis.Audio = previousAudio;
    }
  });

  it('tries elected-client ringtone and notification after local playback fails', async () => {
    const sessions$ = new BehaviorSubject<any[]>([]);
    const alerting = new WebphoneAlerting(
      { sessions$, incomingAudio: 'ringtone.mp3' } as unknown as WebphoneLike,
      { ringtoneDeviceId: 'default', ringtoneVolume: 0.5 } as AudioSettings,
      {
        shared: true,
        isServer: true,
        getRoleStateStreams: () => ({
          roleState$: new BehaviorSubject({ phase: 'unavailable', owners: [] }),
        }),
      } as any,
      {} as any,
    );
    const playRingtone = vi
      .spyOn(alerting, 'playRingtone')
      .mockRejectedValue(new Error('autoplay blocked'));
    const playRingtoneOnElectedClient = vi
      .spyOn(alerting, 'playRingtoneOnElectedClient')
      .mockResolvedValue(undefined);
    const showNotification = vi
      .spyOn(alerting, 'showNotification')
      .mockResolvedValue(true);

    alerting.onInit();
    sessions$.next([{ direction: 'Inbound', callStatus: 'connecting' }]);
    await new Promise((resolve) => setTimeout(resolve, 0));
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(playRingtone).toHaveBeenCalledTimes(1);
    expect(playRingtoneOnElectedClient).toHaveBeenCalledTimes(1);
    expect(showNotification).toHaveBeenCalledTimes(1);
    alerting.onReset();
  });

  it('retries on a promoted interacted client after the selected client disconnects', async () => {
    const sessions$ = new BehaviorSubject<any[]>([]);
    const interactionRole$ = new BehaviorSubject<any>({
      phase: 'owned',
      owners: [{ clientId: 'client-1' }],
    });
    const connectedClients$ = new BehaviorSubject<any>({
      phase: 'owned',
      owners: [{ clientId: 'client-1' }, { clientId: 'client-2' }],
    });
    const alerting = new WebphoneAlerting(
      { sessions$, incomingAudio: 'ringtone.mp3' } as unknown as WebphoneLike,
      { ringtoneDeviceId: 'default', ringtoneVolume: 0.5 } as AudioSettings,
      {
        shared: true,
        isServer: true,
        getRoleStateStreams: (role: string) => ({
          roleState$:
            role === 'lastInteractedClient'
              ? interactionRole$
              : connectedClients$,
        }),
      } as any,
      {} as any,
    );
    const playRingtone = vi
      .spyOn(alerting, 'playRingtone')
      .mockResolvedValue(undefined);
    const showNotification = vi
      .spyOn(alerting, 'showNotification')
      .mockResolvedValue(true);

    alerting.onInit();
    sessions$.next([{ direction: 'Inbound', callStatus: 'connecting' }]);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(playRingtone).toHaveBeenCalledTimes(1);

    connectedClients$.next({
      phase: 'owned',
      owners: [{ clientId: 'client-2' }],
    });
    interactionRole$.next({
      phase: 'owned',
      owners: [{ clientId: 'client-2' }],
    });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(playRingtone).toHaveBeenCalledTimes(2);
    expect(playRingtone.mock.calls[1][0]).toBe(playRingtone.mock.calls[0][0]);
    expect(showNotification).not.toHaveBeenCalled();

    connectedClients$.next({ phase: 'owned', owners: [] });
    interactionRole$.next({ phase: 'unavailable', owners: [] });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(showNotification).toHaveBeenCalledTimes(1);

    alerting.onReset();
  });

  it('recovers when the selected client disconnects during playback startup', async () => {
    const sessions$ = new BehaviorSubject<any[]>([]);
    const interactionRole$ = new BehaviorSubject<any>({
      phase: 'owned',
      owners: [{ clientId: 'client-1' }],
    });
    const connectedClients$ = new BehaviorSubject<any>({
      phase: 'owned',
      owners: [{ clientId: 'client-1' }, { clientId: 'client-2' }],
    });
    const alerting = new WebphoneAlerting(
      { sessions$, incomingAudio: 'ringtone.mp3' } as unknown as WebphoneLike,
      { ringtoneDeviceId: 'default', ringtoneVolume: 0.5 } as AudioSettings,
      {
        shared: true,
        isServer: true,
        getRoleStateStreams: (role: string) => ({
          roleState$:
            role === 'lastInteractedClient'
              ? interactionRole$
              : connectedClients$,
        }),
      } as any,
      {} as any,
    );
    let rejectInitialPlayback!: () => void;
    const playRingtone = vi
      .spyOn(alerting, 'playRingtone')
      .mockImplementationOnce(
        () =>
          new Promise<void>((_, reject) => (rejectInitialPlayback = reject)),
      )
      .mockResolvedValue(undefined);
    const showNotification = vi
      .spyOn(alerting, 'showNotification')
      .mockResolvedValue(true);

    alerting.onInit();
    sessions$.next([{ direction: 'Inbound', callStatus: 'connecting' }]);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(playRingtone).toHaveBeenCalledTimes(1);

    connectedClients$.next({
      phase: 'owned',
      owners: [{ clientId: 'client-2' }],
    });
    interactionRole$.next({
      phase: 'owned',
      owners: [{ clientId: 'client-2' }],
    });
    rejectInitialPlayback();
    await new Promise((resolve) => setTimeout(resolve, 0));
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(playRingtone).toHaveBeenCalledTimes(2);
    expect(showNotification).not.toHaveBeenCalled();
    alerting.onReset();
  });

  it('keeps established playback when another connected client claims interaction', async () => {
    const sessions$ = new BehaviorSubject<any[]>([]);
    const interactionRole$ = new BehaviorSubject<any>({
      phase: 'owned',
      owners: [{ clientId: 'client-1' }],
    });
    const connectedClients$ = new BehaviorSubject<any>({
      phase: 'owned',
      owners: [{ clientId: 'client-1' }, { clientId: 'client-2' }],
    });
    const alerting = new WebphoneAlerting(
      { sessions$, incomingAudio: 'ringtone.mp3' } as unknown as WebphoneLike,
      { ringtoneDeviceId: 'default', ringtoneVolume: 0.5 } as AudioSettings,
      {
        shared: true,
        isServer: true,
        getRoleStateStreams: (role: string) => ({
          roleState$:
            role === 'lastInteractedClient'
              ? interactionRole$
              : connectedClients$,
        }),
      } as any,
      {} as any,
    );
    const playRingtone = vi
      .spyOn(alerting, 'playRingtone')
      .mockResolvedValue(undefined);

    alerting.onInit();
    sessions$.next([{ direction: 'Inbound', callStatus: 'connecting' }]);
    await new Promise((resolve) => setTimeout(resolve, 0));
    interactionRole$.next({
      phase: 'owned',
      owners: [{ clientId: 'client-2' }],
    });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(playRingtone).toHaveBeenCalledTimes(1);
    alerting.onReset();
  });

  it('resolves through the module container and subscribes to Webphone ringing', async () => {
    const sessions$ = new BehaviorSubject<any[]>([]);
    const alerting = testBed({
      main: WebphoneAlerting,
      modules: [
        { provide: 'Webphone', useValue: { sessions$ } },
        {
          provide: AudioSettings,
          useValue: { ringtoneDeviceId: 'default', ringtoneVolume: 0.5 },
        },
        {
          provide: PortManager,
          useValue: { shared: false, isServer: false },
        },
        { provide: ClientInteraction, useValue: {} },
      ],
    }).instance;
    const playRingtone = vi
      .spyOn(alerting, 'playRingtone')
      .mockResolvedValue(undefined);

    alerting.onInit();
    sessions$.next([{ direction: 'Inbound', callStatus: 'connecting' }]);
    await new Promise((resolve) => setTimeout(resolve, 0));
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(playRingtone).toHaveBeenCalledTimes(1);
    alerting.onReset();
  });

  it('rings and stops for a legacy runtime that exposes sessions as module state', async () => {
    const played = Promise.withResolvers<void>();
    const paused = Promise.withResolvers<void>();
    const audio = {
      play: vi.fn(async () => played.resolve()),
      pause: vi.fn(() => paused.resolve()),
      removeAttribute: vi.fn(),
      load: vi.fn(),
    };
    vi.stubGlobal(
      'Audio',
      vi.fn(() => audio),
    );
    const app = testBed({
      main: WebphoneAlerting,
      modules: [
        { provide: 'Webphone', useClass: AlertingLegacyWebphone },
        {
          provide: Initiator,
          useValue: { beforeInitialize: vi.fn(), shouldActivate: false },
        },
        {
          provide: AudioSettings,
          useValue: { ringtoneDeviceId: 'default', ringtoneVolume: 0.5 },
        },
        { provide: PortManager, useValue: { shared: false, isServer: false } },
      ],
    });
    const legacy = app.container.got<AlertingLegacyWebphone>('Webphone')!;
    const alerting = app.instance;

    try {
      alerting.onInit();
      legacy.setSessions([incoming]);
      await played.promise;
      legacy.setSessions([]);
      await paused.promise;

      expect(audio.play).toHaveBeenCalledOnce();
      expect(audio.pause).toHaveBeenCalledOnce();
      expect(audio.removeAttribute).toHaveBeenCalledExactlyOnceWith('src');
    } finally {
      alerting.onReset();
      vi.unstubAllGlobals();
    }
  });

  it.each([
    {
      method: 'playRingtone',
      role: lastInteractedClientRole.role,
      receiver: '_playRingtoneOnLastInteractedClient',
    },
    {
      method: 'playRingtoneOnElectedClient',
      role: systemRoles.electedClient.role,
      receiver: '_playRingtoneOnElectedClient',
    },
  ] as const)(
    'plays on the $role browser for $method',
    async ({ method, role, receiver }) => {
      const audio = {
        src: '',
        volume: 0,
        setSinkId: vi.fn().mockResolvedValue(undefined),
        play: vi.fn().mockResolvedValue(undefined),
        pause: vi.fn(),
        removeAttribute: vi.fn(),
        load: vi.fn(),
      };
      vi.stubGlobal(
        'Audio',
        vi.fn(() => audio),
      );
      const invokeRole = vi.fn(
        async (
          _role: string,
          _module: string,
          key: string,
          args: unknown[],
        ): Promise<unknown> => executeRoleMethod(app.instance, key, args),
      );
      const portManager = { shared: true, invokeRole };
      const app = testBed({
        main: WebphoneAlerting,
        modules: [
          { provide: 'Webphone', useValue: {} },
          { provide: AudioSettings, useValue: {} },
          { provide: PortManager, useValue: portManager },
          { provide: PortDetector, useValue: { shared: false } },
        ],
      });
      const alerting = app.instance;
      Object.assign(getRef(alerting).modules!, { PortManager: portManager });

      try {
        await alerting[method]('ring-epoch', 'ringtone.mp3', 0.6, 'headset');
        expect(invokeRole).toHaveBeenCalledExactlyOnceWith(
          role,
          'WebphoneAlerting',
          receiver,
          ['ring-epoch', 'ringtone.mp3', 0.6, 'headset'],
        );
        expect(audio.src).toBe('ringtone.mp3');
        expect(audio.volume).toBe(0.6);
        expect(audio.setSinkId).toHaveBeenCalledExactlyOnceWith('headset');
        expect(audio.play).toHaveBeenCalledOnce();
      } finally {
        await alerting.stopRingtone('ring-epoch');
        vi.unstubAllGlobals();
      }
      expect(audio.pause).toHaveBeenCalledOnce();
    },
  );

  it('starts the next ringtone after stopping the previous ringtone fails', async () => {
    const sessions$ = new BehaviorSubject<RingingState[]>([]);
    const started = [
      Promise.withResolvers<void>(),
      Promise.withResolvers<void>(),
    ];
    const finished = Promise.withResolvers<void>();
    const alerting = new WebphoneAlerting(
      { sessions$, incomingAudio: 'ringtone.mp3' } as unknown as WebphoneLike,
      { ringtoneDeviceId: 'default', ringtoneVolume: 0.5 } as AudioSettings,
      { shared: false } as PortManager,
    );
    const play = vi
      .spyOn(alerting, 'playRingtone')
      .mockImplementationOnce(async () => started[0].resolve())
      .mockImplementationOnce(async () => started[1].resolve());
    const stop = vi
      .spyOn(alerting, 'stopRingtone')
      .mockRejectedValueOnce(new Error('Playback cleanup unavailable'))
      .mockResolvedValue(undefined);
    vi.spyOn(alerting, 'closeNotification').mockImplementation(async () =>
      finished.resolve(),
    );

    try {
      alerting.onInit();
      sessions$.next([incoming]);
      await started[0].promise;
      sessions$.next([]);
      sessions$.next([incoming]);
      await started[1].promise;
      const firstEpoch = play.mock.calls[0][0];
      const secondEpoch = play.mock.calls[1][0];
      expect(stop).toHaveBeenCalledExactlyOnceWith(firstEpoch);
      expect(secondEpoch).not.toBe(firstEpoch);

      sessions$.next([]);
      await finished.promise;
      expect(stop).toHaveBeenNthCalledWith(2, secondEpoch);
    } finally {
      alerting.onReset();
      sessions$.complete();
    }
  });
});
