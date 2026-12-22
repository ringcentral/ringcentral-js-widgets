import {
  delegate,
  delegateRole,
  fromWatchValue,
  inject,
  injectable,
  PortManager,
  RcModule,
  type RoleState,
  systemRoles,
  lastInteractedClientRole,
} from '@ringcentral-integration/next-core';
import { Subscription } from 'rxjs';

import { AudioSettings } from '../AudioSettings';
import defaultIncomingAudio from '../Webphone/audio/incoming.mp3';
import { sessionStatus } from '../Webphone/sessionStatus';
import type {
  WebphoneLike,
  WebphoneNormalizedSession,
} from '../Webphone/WebphoneApi.interface';

const isRinging = (session: WebphoneNormalizedSession) =>
  session.direction === 'Inbound' &&
  session.callStatus === sessionStatus.connecting;

const createEpoch = () =>
  globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;

const getErrorLogContext = (error: unknown) => ({
  errorName: error instanceof Error ? error.name : typeof error,
});

type RingtoneAudio = HTMLAudioElement & {
  setSinkId?: (sinkId: string) => Promise<void>;
};

@injectable({
  name: 'WebphoneAlerting',
})
export class WebphoneAlerting extends RcModule {
  private _sessionsSubscription?: Subscription;

  private _interactionRoleSubscription?: Subscription;

  private _connectedClientsSubscription?: Subscription;

  private _operation = Promise.resolve();

  private _alertEpoch?: string;

  private _ringtoneTargetClientId?: string;

  private _interactionClientId?: string;

  private _connectedClientIds = new Set<string>();

  private _recoveryEpoch?: string;

  private _fallbackEpoch?: string;

  private _audio?: RingtoneAudio;

  private _audioEpoch?: string;

  private _notification?: Notification;

  private _notificationEpoch?: string;

  constructor(
    @inject('Webphone') private _webphone: WebphoneLike,
    private _audioSettings: AudioSettings,
    private _portManager: PortManager,
  ) {
    super();
  }

  override onInit() {
    if (this._portManager.shared && !this._portManager.isServer) {
      this.logger.debug('Webphone alerting inactive on shared client');
      return;
    }

    this.logger.info('Webphone alerting initialized', {
      shared: this._portManager.shared,
    });

    if (this._portManager.shared) {
      this._interactionRoleSubscription = this._portManager
        .getRoleStateStreams(lastInteractedClientRole.role)
        .roleState$.subscribe((state) => {
          this._interactionClientId = this._getOwnerId(state);
          this._recoverAfterClientLoss();
        });
      this._connectedClientsSubscription = this._portManager
        .getRoleStateStreams(systemRoles.connectedClients.role)
        .roleState$.subscribe((state) => {
          this._connectedClientIds = new Set(
            state.phase === 'owned'
              ? state.owners.map(({ clientId }) => clientId)
              : [],
          );
          this._recoverAfterClientLoss();
        });
    }

    const sessions$ =
      this._webphone.sessions$ ??
      fromWatchValue(this._webphone, () => this._webphone.sessions);
    this._sessionsSubscription = sessions$.subscribe((sessions) => {
      this._handleRinging(sessions);
    });
  }

  override onReset() {
    this.logger.info('Webphone alerting reset');
    this._sessionsSubscription?.unsubscribe();
    this._sessionsSubscription = undefined;
    this._interactionRoleSubscription?.unsubscribe();
    this._interactionRoleSubscription = undefined;
    this._connectedClientsSubscription?.unsubscribe();
    this._connectedClientsSubscription = undefined;
    const epoch = this._alertEpoch;
    this._alertEpoch = undefined;
    this._ringtoneTargetClientId = undefined;
    this._recoveryEpoch = undefined;
    this._fallbackEpoch = undefined;
    if (epoch) this._enqueue(() => this._stopAlert(epoch));
  }

  async requestNotificationPermission() {
    if (typeof Notification === 'undefined') return 'unsupported' as const;
    return Notification.requestPermission();
  }

  async playRingtone(
    epoch: string,
    source: string,
    volume: number,
    deviceId: string,
  ) {
    if (!this._portManager.shared) {
      return this._playRingtoneLocally(epoch, source, volume, deviceId);
    }
    return this._playRingtoneOnLastInteractedClient(
      epoch,
      source,
      volume,
      deviceId,
    );
  }

  @delegateRole(systemRoles.electedClient)
  private async _playRingtoneOnElectedClient(
    epoch: string,
    source: string,
    volume: number,
    deviceId: string,
  ) {
    await this._playRingtoneLocally(epoch, source, volume, deviceId);
  }

  async playRingtoneOnElectedClient(
    epoch: string,
    source: string,
    volume: number,
    deviceId: string,
  ) {
    if (!this._portManager.shared) {
      return this._playRingtoneLocally(epoch, source, volume, deviceId);
    }
    return this._playRingtoneOnElectedClient(epoch, source, volume, deviceId);
  }

  @delegateRole(lastInteractedClientRole)
  private async _playRingtoneOnLastInteractedClient(
    epoch: string,
    source: string,
    volume: number,
    deviceId: string,
  ) {
    await this._playRingtoneLocally(epoch, source, volume, deviceId);
  }

  private async _playRingtoneLocally(
    epoch: string,
    source: string,
    volume: number,
    deviceId: string,
  ) {
    if (deviceId === 'off' || !source) {
      this.logger.debug('Webphone ringtone playback skipped', {
        disabled: deviceId === 'off',
        hasSource: !!source,
      });
      return;
    }

    const audio = this._audio ?? (new Audio() as RingtoneAudio);
    this._audio = audio;
    if (audio.src !== source) audio.src = source;
    audio.loop = true;
    audio.volume = volume;
    if (deviceId !== 'default') await audio.setSinkId?.(deviceId);
    await audio.play();
    this._audioEpoch = epoch;
    this.logger.debug('Webphone ringtone playback started', {
      customDevice: deviceId !== 'default',
    });
  }

  async stopRingtone(epoch: string) {
    if (this._portManager.shared) {
      await this._stopRingtoneOnAll(epoch);
      return;
    }
    this._stopLocalRingtone(epoch);
  }

  @delegate('all')
  private async _stopRingtoneOnAll(epoch: string) {
    this._stopLocalRingtone(epoch);
  }

  private _stopLocalRingtone(epoch: string) {
    if (this._audioEpoch !== epoch) return;
    this._audio?.pause();
    this._audio?.removeAttribute('src');
    this._audio?.load();
    this._audioEpoch = undefined;
    this.logger.debug('Webphone ringtone playback stopped');
  }

  async showNotification(epoch: string) {
    if (this._portManager.shared) {
      return this._showNotificationOnElectedClient(epoch);
    }
    return this._showNotificationLocally(epoch);
  }

  @delegateRole(systemRoles.electedClient)
  private async _showNotificationOnElectedClient(epoch: string) {
    return this._showNotificationLocally(epoch);
  }

  private _showNotificationLocally(epoch: string) {
    if (
      typeof Notification === 'undefined' ||
      Notification.permission !== 'granted'
    ) {
      this.logger.debug('Webphone incoming notification unavailable', {
        supported: typeof Notification !== 'undefined',
      });
      return false;
    }
    if (this._notificationEpoch === epoch) return true;
    this._notification = new Notification('Incoming call');
    this._notificationEpoch = epoch;
    this.logger.debug('Webphone incoming notification shown');
    return true;
  }

  private _handleRinging(sessions: readonly WebphoneNormalizedSession[]) {
    const hasRinging = sessions.some(isRinging);
    if (hasRinging && !this._alertEpoch) {
      const epoch = createEpoch();
      this._alertEpoch = epoch;
      this._ringtoneTargetClientId = undefined;
      this._recoveryEpoch = undefined;
      this._fallbackEpoch = undefined;
      this.logger.info('Webphone incoming alert started');
      this._enqueue(() => this._startAlert(epoch));
      return;
    }
    if (!hasRinging && this._alertEpoch) {
      const epoch = this._alertEpoch;
      this._alertEpoch = undefined;
      this._ringtoneTargetClientId = undefined;
      this._recoveryEpoch = undefined;
      this._fallbackEpoch = undefined;
      this.logger.info('Webphone incoming alert stopped');
      this._enqueue(() => this._stopAlert(epoch));
    }
  }

  private _enqueue(task: () => Promise<unknown> | unknown) {
    this._operation = this._operation.then(task, task).then(
      () => undefined,
      () => undefined,
    );
  }

  private async _startAlert(
    epoch: string,
    clientId = this._interactionClientId,
  ) {
    if (this._alertEpoch !== epoch) return;

    const deviceId = this._audioSettings.ringtoneDeviceId;
    if (deviceId === 'off') return;
    const configuredSource = this._webphone.incomingAudio;
    if (configuredSource === '') return;
    const source = configuredSource ?? defaultIncomingAudio;
    if (!source) return;

    const isRecovery = this._recoveryEpoch === epoch;
    if (isRecovery) this._recoveryEpoch = undefined;
    this._ringtoneTargetClientId = clientId;
    this.logger.debug('Webphone incoming ringtone routing', {
      recovery: isRecovery,
      hasTargetClient: !!clientId,
    });
    try {
      await this.playRingtone(
        epoch,
        source,
        this._audioSettings.ringtoneVolume,
        deviceId,
      );
      this._recoveryEpoch = undefined;
    } catch (error) {
      if (this._recoveryEpoch === epoch || this._fallbackEpoch === epoch) {
        return;
      }
      this._fallbackEpoch = epoch;
      this.logger.warn('Webphone ringtone routing failed; using fallback', {
        ...getErrorLogContext(error),
      });
      await Promise.allSettled([
        this.playRingtoneOnElectedClient(
          epoch,
          source,
          this._audioSettings.ringtoneVolume,
          deviceId,
        ),
        this.showNotification(epoch),
      ]);
    }
  }

  private _recoverAfterClientLoss() {
    const epoch = this._alertEpoch;
    const selectedClientId = this._ringtoneTargetClientId;
    if (
      !epoch ||
      !selectedClientId ||
      selectedClientId === this._interactionClientId ||
      this._connectedClientIds.has(selectedClientId) ||
      this._recoveryEpoch === epoch ||
      this._fallbackEpoch === epoch
    ) {
      return;
    }

    if (!this._interactionClientId) {
      this._fallbackEpoch = epoch;
      this.logger.warn(
        'Webphone ringtone target lost; showing incoming notification fallback',
      );
      this._enqueue(() => this.showNotification(epoch));
      return;
    }

    this._recoveryEpoch = epoch;
    this.logger.info('Webphone ringtone target lost; recovering alert');
    this._enqueue(() => this._startAlert(epoch, this._interactionClientId));
  }

  private _getOwnerId(state: RoleState) {
    return state.phase === 'owned' ? state.owners[0]?.clientId : undefined;
  }

  private async _stopAlert(epoch: string) {
    this.logger.debug('Webphone stopping incoming alert');
    await this.stopRingtone(epoch);
    await this.closeNotification(epoch);
  }

  async closeNotification(epoch: string) {
    if (this._portManager.shared) {
      await this._closeNotificationOnAll(epoch);
      return;
    }
    this._closeLocalNotification(epoch);
  }

  @delegate('all')
  private async _closeNotificationOnAll(epoch: string) {
    this._closeLocalNotification(epoch);
  }

  private _closeLocalNotification(epoch: string) {
    if (this._notificationEpoch !== epoch) return;
    this._notification?.close();
    this._notification = undefined;
    this._notificationEpoch = undefined;
    this.logger.debug('Webphone incoming notification closed');
  }
}
