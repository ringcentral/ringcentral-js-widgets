import {
  Auth,
  Client,
  DataFetcher,
  DataFetcherConsumer,
  DataSource,
} from '@ringcentral-integration/micro-auth/src/app/services';
import type { WebSocketSubscription as Subscription } from '@ringcentral-integration/micro-auth/src/app/services';
import {
  computed,
  delegate,
  injectable,
  optional,
  takeUntilAppDestroy,
} from '@ringcentral-integration/next-core';
import { tap } from 'rxjs';

import type {
  ClientSettingsItem,
  ClientSettingsNotificationBody,
  ClientSettingsOptions,
} from './ClientSettings.interface';

export const CLIENT_SETTINGS_PATH =
  '/restapi/v1.0/account/~/extension/~/client-settings';

export const CLIENT_SETTINGS_EVENT_REGEX = /\/client-settings(\?.*)?$/;

export const AUTO_NOTES_SETTING_NAME = 'AutoStartTranscriptsAndNotes';

@injectable({
  name: 'ClientSettings',
})
export class ClientSettings extends DataFetcherConsumer<ClientSettingsItem[]> {
  constructor(
    protected _client: Client,
    protected override _dataFetcher: DataFetcher,
    @optional('Auth') protected _auth?: Auth,
    @optional('Subscription') protected _subscription?: Subscription,
    @optional('ClientSettingsOptions')
    protected _clientSettingsOptions?: ClientSettingsOptions,
  ) {
    super(_dataFetcher);

    this._source = new DataSource<ClientSettingsItem[]>({
      key: 'clientSettings',
      cleanOnReset: true,
      ...this._clientSettingsOptions,
      fetchFunction: async (): Promise<ClientSettingsItem[]> => {
        const response = await this._client.service
          .platform()
          .get(CLIENT_SETTINGS_PATH, undefined, {
            headers: { 'Cache-Control': 'no-store' },
          });
        const data = (await response.json()) as
          | { settings: ClientSettingsItem[] }
          | ClientSettingsItem[];
        let items: ClientSettingsItem[] = [];
        if (Array.isArray(data)) {
          items = data;
        } else if (Array.isArray(data?.settings)) {
          items = data.settings;
        }
        return items;
      },
      readyCheckFunction: () => !this._auth || !!this._auth.ready,
    });
    this._dataFetcher.register(this._source);

    this._subscription?.register(this, {
      filters: [CLIENT_SETTINGS_PATH as any],
    });
  }

  override onInitOnce() {
    super.onInitOnce();

    const subscription = this._subscription;
    if (!subscription) return;

    subscription
      .fromMessage$<ClientSettingsNotificationBody>(CLIENT_SETTINGS_EVENT_REGEX)
      .pipe(
        tap((body) => {
          this.logger.log('Received client settings notification:', body);

          this._handleNotification(body);
        }),
        takeUntilAppDestroy,
      )
      .subscribe();
  }

  private _handleNotification(body: ClientSettingsNotificationBody) {
    const settings = body.settings;

    if (settings) {
      const currentItems = this.data ?? [];
      const merged = [...currentItems];
      for (const setting of settings) {
        const idx = merged.findIndex(({ name }) => name === setting.name);
        if (idx >= 0) {
          merged[idx] = { ...merged[idx], ...setting };
        } else {
          merged.push(setting);
        }
      }
      this.updateData(merged);
    } else {
      void this.fetchData({ passive: true });
    }
  }

  @computed
  get settings(): ClientSettingsItem[] {
    return this.data ?? [];
  }

  getSetting(name: string): ClientSettingsItem | undefined {
    return this.settings.find((item) => item.name === name);
  }

  getSettingValue(name: string): string | undefined {
    return this.getSetting(name)?.value;
  }

  @delegate('server')
  async patch(settings: ClientSettingsItem[]) {
    const response = await this._client.service
      .platform()
      .patch(CLIENT_SETTINGS_PATH, JSON.stringify(settings), undefined, {
        headers: {
          'Content-Type': 'application/json',
        },
      });

    const currentItems = this.data ?? [];
    const merged = [...currentItems];
    for (const setting of settings) {
      const idx = merged.findIndex(({ name }) => name === setting.name);
      if (idx >= 0) {
        merged[idx] = { ...merged[idx], ...setting };
      } else {
        merged.push(setting);
      }
    }
    this.updateData(merged);

    return response;
  }

  @delegate('server')
  async patchSetting(name: string, value: string) {
    return this.patch([{ name, value }]);
  }
}
