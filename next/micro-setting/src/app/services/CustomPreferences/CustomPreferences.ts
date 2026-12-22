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
  CustomPreferenceRecord,
  CustomPreferencesData,
  CustomPreferencesOptions,
  CustomPreferencesSubscribeData,
} from './CustomPreferences.interface';

export const CUSTOM_PREFERENCES_PATH =
  '/restapi/v1.0/account/~/extension/~/custom-preferences';

export const CUSTOM_PREFERENCES_EVENT_REGEX = /\/custom-preferences(\?.*)?$/;

export const AI_TRANSLATION_PREFERENCE_ID =
  'message_ai_translation_preferred_languages';

export const SPOKEN_LANGUAGE_PREFERENCE_ID = 'phone_cc_lt_note_spoken_language';

export const LIVE_TRANSCRIPT_TRANSLATE_LANGUAGE_PREFERENCE_ID =
  'phone_lt_note_translation_language';

const DEFAULT_PREFERENCE_IDS = [
  AI_TRANSLATION_PREFERENCE_ID,
  SPOKEN_LANGUAGE_PREFERENCE_ID,
  LIVE_TRANSCRIPT_TRANSLATE_LANGUAGE_PREFERENCE_ID,
];

@injectable({
  name: 'CustomPreferences',
})
export class CustomPreferences extends DataFetcherConsumer<CustomPreferencesData> {
  preferenceIds =
    this._customPreferencesOptions?.preferenceIds ?? DEFAULT_PREFERENCE_IDS;

  constructor(
    protected _client: Client,
    protected override _dataFetcher: DataFetcher,
    @optional('Auth') protected _auth?: Auth,
    @optional('Subscription') protected _subscription?: Subscription,
    @optional('CustomPreferencesOptions')
    protected _customPreferencesOptions?: CustomPreferencesOptions,
  ) {
    super(_dataFetcher);

    this._source = new DataSource<CustomPreferencesData>({
      key: 'customPreferences',
      cleanOnReset: true,
      ...this._customPreferencesOptions,
      fetchFunction: async (): Promise<CustomPreferencesData> => {
        const ids = this.preferenceIds;
        const query = ids?.length ? `?ids=${ids.join(',')}` : '';
        const response = await this._client.service
          .platform()
          .get(`${CUSTOM_PREFERENCES_PATH}${query}`, undefined, {
            headers: {
              'Cache-Control': 'no-store',
            },
          });
        const data = (await response.json()) as {
          records?: CustomPreferenceRecord[];
        };
        const eTag =
          response.headers?.get?.('ETag') ??
          response.headers?.get?.('etag') ??
          '';

        return {
          records: data.records ?? [],
          eTag,
        };
      },
      readyCheckFunction: () => !this._auth || !!this._auth.ready,
    });
    this._dataFetcher.register(this._source);

    this._subscription?.register(this, {
      filters: [CUSTOM_PREFERENCES_PATH as any],
    });
  }

  override onInitOnce() {
    super.onInitOnce();

    const subscription = this._subscription;
    if (!subscription) return;

    subscription
      .fromMessage$<CustomPreferencesSubscribeData>(
        CUSTOM_PREFERENCES_EVENT_REGEX,
      )
      .pipe(
        tap((body) => {
          this.logger.log('Received custom preferences notification:', body);
          this._handleNotification(body);
        }),
        takeUntilAppDestroy,
      )
      .subscribe();
  }

  private _handleNotification(body: CustomPreferencesSubscribeData) {
    const records = body.preferences;

    if (records) {
      const currentData = this.data;
      const currentRecords = currentData?.records ?? [];
      const merged = [...currentRecords];
      for (const record of records) {
        const idx = merged.findIndex(({ id }) => id === record.id);
        if (idx >= 0) {
          merged[idx] = { ...merged[idx], ...record };
        } else {
          merged.push(record);
        }
      }
      this.updateData({
        records: merged,
        eTag: body?.eTag || currentData?.eTag || '',
      });
    } else {
      void this.fetchData({ passive: true });
    }
  }

  @computed
  get records(): CustomPreferenceRecord[] {
    return this.data?.records ?? [];
  }

  get eTag(): string {
    return this.data?.eTag ?? '';
  }

  getPreference<T = unknown>(
    id: string,
  ): CustomPreferenceRecord<T> | undefined {
    return this.records.find((r) => r.id === id) as
      | CustomPreferenceRecord<T>
      | undefined;
  }

  getPreferenceValue<T = unknown>(id: string): T | undefined {
    return this.getPreference<T>(id)?.value;
  }

  /**
   * Fetch the latest ETag from the server with 'Cache-Control': 'no-store'
   * to guarantee a fresh ETag for optimistic concurrency control (If-Match).
   */
  async getFreshETag(ids?: string[]): Promise<string> {
    const preferenceIds = ids ?? this._customPreferencesOptions?.preferenceIds;
    const query = preferenceIds?.length
      ? `?ids=${preferenceIds.join(',')}`
      : '';
    const response = await this._client.service
      .platform()
      .get(`${CUSTOM_PREFERENCES_PATH}${query}`, undefined, {
        headers: {
          'Cache-Control': 'no-store',
        },
      });
    return (
      response.headers?.get?.('ETag') ?? response.headers?.get?.('etag') ?? ''
    );
  }

  @delegate('server')
  async patch(
    records: CustomPreferenceRecord[],
    retryOnConflict = true,
  ): Promise<void> {
    let currentETag = this.data?.eTag;
    if (
      !currentETag ||
      // when not retry, must refresh the etag first before patching, otherwise
      // we might use a stale ETag and encounter a conflict
      !retryOnConflict
    ) {
      currentETag = await this.getFreshETag(records.map((r) => r.id));
    }

    try {
      const response = await this._client.service.platform().patch(
        CUSTOM_PREFERENCES_PATH,
        { records },
        undefined,
        currentETag
          ? {
              headers: {
                'If-Match': currentETag,
              },
            }
          : undefined,
      );

      const newETag =
        response?.headers?.get?.('ETag') ??
        response?.headers?.get?.('etag') ??
        currentETag;

      const currentRecords = this.data?.records ?? [];
      const merged = [...currentRecords];
      for (const record of records) {
        const idx = merged.findIndex(({ id }) => id === record.id);
        if (idx >= 0) {
          merged[idx] = { ...merged[idx], ...record };
        } else {
          merged.push(record);
        }
      }

      this.updateData({
        records: merged,
        eTag: newETag,
      });
    } catch (error: any) {
      const isConflict =
        error?.response?.status === 412 ||
        error?.response?.status === 409 ||
        error?.message?.includes('UPS-603') ||
        JSON.stringify(error?.response?.data ?? '').includes('UPS-603');

      if (isConflict && retryOnConflict) {
        this.logger.warn(
          'CustomPreferences patch received UPS-603 conflict. Retrying with fresh ETag...',
        );
        return this.patch(records, false);
      }
      throw error;
    }
  }

  @delegate('server')
  async patchPreference<T = unknown>(id: string, value: T) {
    return this.patch([{ id, value }]);
  }
}
