import {
  type Client,
  type DataFetcher,
  DataFetcherConsumer,
} from '@ringcentral-integration/micro-auth/src/app/services';
import { NEVER, Subject } from 'rxjs';
import { vi } from 'vitest';

import * as CustomPreferencesModule from '.';
import {
  CUSTOM_PREFERENCES_EVENT_REGEX,
  CUSTOM_PREFERENCES_PATH,
  CustomPreferences,
} from './CustomPreferences';
import type {
  CustomPreferencesData,
  CustomPreferencesOptions,
} from './CustomPreferences.interface';

function createCustomPreferences({
  mockData = {
    records: [],
    eTag: 'test-etag-1',
  },
  authReady = true,
  options,
  patchFn,
}: {
  mockData?: CustomPreferencesData;
  authReady?: boolean;
  options?: CustomPreferencesOptions;
  patchFn?: import('vitest').Mock;
} = {}) {
  const message$ = new Subject<any>();
  let registeredSource: any;

  const dataStore: Record<string, any> = {
    customPreferences: mockData,
  };

  const dataFetcher = {
    ready$: NEVER,
    register: vi.fn((source) => {
      registeredSource = source;
    }),
    fetchData: vi.fn().mockImplementation(async (source: any) => {
      const result = await source.fetchFunction();
      dataStore[source.key] = result;
      return result;
    }),
    getData: vi.fn().mockImplementation((source: any) => dataStore[source.key]),
    updateData: vi.fn().mockImplementation((source: any, val: any) => {
      dataStore[source.key] = val;
    }),
    getTimestamp: vi.fn().mockReturnValue(Date.now()),
  } as unknown as DataFetcher;

  const subscription = {
    register: vi.fn(),
    fromMessage$: vi.fn(() => message$.asObservable()),
  };

  const get = vi.fn().mockResolvedValue({
    headers: new Headers({ ETag: mockData.eTag }),
    json: async () => ({ records: mockData.records }),
  });
  const patch =
    patchFn ??
    vi.fn().mockResolvedValue({
      headers: new Headers({ ETag: 'updated-etag-2' }),
      json: async () => ({}),
    });

  const client = {
    service: {
      platform: () => ({ get, patch }),
    },
  } as unknown as Client;

  const auth = {
    ready: authReady,
  } as any;

  const skipAutoInitOnce = vi
    .spyOn(CustomPreferences.prototype as any, 'onInitOnce')
    .mockImplementation(() => undefined);

  const customPreferences = new CustomPreferences(
    client,
    dataFetcher,
    auth,
    subscription as any,
    options,
  );

  skipAutoInitOnce.mockRestore();
  vi.spyOn(DataFetcherConsumer.prototype, 'onInitOnce').mockImplementation(
    () => undefined,
  );
  (customPreferences as any).onInitOnce();

  return {
    customPreferences,
    client,
    dataFetcher,
    subscription,
    message$,
    get,
    patch,
    getRegisteredSource: () => registeredSource,
    dataStore,
  };
}

describe('CustomPreferences', () => {
  it('registers source with DataFetcher and registers subscription filter', () => {
    const {
      customPreferences,
      dataFetcher,
      subscription,
      getRegisteredSource,
    } = createCustomPreferences();

    expect(dataFetcher.register).toHaveBeenCalled();
    expect(subscription.register).toHaveBeenCalledWith(customPreferences, {
      filters: [CUSTOM_PREFERENCES_PATH],
    });
    expect(subscription.fromMessage$).toHaveBeenCalledWith(
      CUSTOM_PREFERENCES_EVENT_REGEX,
    );

    const source = getRegisteredSource();
    expect(source.key).toBe('customPreferences');
    expect(source.cleanOnReset).toBe(true);
    expect(source.readyCheckFunction()).toBe(true);
  });

  it('readyCheckFunction falls back to true if auth is not provided', () => {
    let registeredSource: any;
    const dataFetcher = {
      ready$: NEVER,
      register: vi.fn((source) => {
        registeredSource = source;
      }),
      getData: vi.fn().mockReturnValue(null),
    } as any;

    const instance = new CustomPreferences({} as any, dataFetcher);
    expect(registeredSource.readyCheckFunction()).toBe(true);
    expect(instance.records).toEqual([]);
    expect(instance.eTag).toBe('');
  });

  it('fetchFunction calls get with query when preferenceIds are specified', async () => {
    const { get, getRegisteredSource } = createCustomPreferences({
      options: { preferenceIds: ['pref1', 'pref2'] },
    });
    const source = getRegisteredSource();

    get.mockResolvedValueOnce({
      headers: new Headers({ etag: 'etag-abc' }),
      json: async () => ({
        records: [{ id: 'pref1', value: 'val1' }],
      }),
    });

    const result = await source.fetchFunction();
    expect(get).toHaveBeenCalledWith(
      `${CUSTOM_PREFERENCES_PATH}?ids=pref1,pref2`,
      undefined,
      { headers: { 'Cache-Control': 'no-store' } },
    );
    expect(result).toEqual({
      records: [{ id: 'pref1', value: 'val1' }],
      eTag: 'etag-abc',
    });
  });

  it('returns records, eTag, getPreference, and getPreferenceValue', () => {
    const initialData: CustomPreferencesData = {
      records: [
        { id: 'language', value: ['en-US'] },
        { id: 'mode', value: 'auto' },
      ],
      eTag: 'initial-etag',
    };
    const { customPreferences } = createCustomPreferences({
      mockData: initialData,
    });

    expect(customPreferences.records).toEqual(initialData.records);
    expect(customPreferences.eTag).toBe('initial-etag');
    expect(customPreferences.getPreference('language')).toEqual({
      id: 'language',
      value: ['en-US'],
    });
    expect(customPreferences.getPreferenceValue('language')).toEqual(['en-US']);
    expect(customPreferences.getPreference('missing')).toBeUndefined();
    expect(customPreferences.getPreferenceValue('missing')).toBeUndefined();
  });

  it('patches preferences with If-Match header and updates local cache + eTag', async () => {
    const initialData: CustomPreferencesData = {
      records: [{ id: 'language', value: ['en-US'] }],
      eTag: 'first-etag',
    };
    const { customPreferences, patch, dataFetcher } = createCustomPreferences({
      mockData: initialData,
    });

    await customPreferences.patchPreference('language', ['fr-FR']);

    expect(patch).toHaveBeenCalledWith(
      CUSTOM_PREFERENCES_PATH,
      { records: [{ id: 'language', value: ['fr-FR'] }] },
      undefined,
      {
        headers: {
          'If-Match': 'first-etag',
        },
      },
    );

    expect(dataFetcher.updateData).toHaveBeenCalledWith(
      expect.anything(),
      {
        records: [{ id: 'language', value: ['fr-FR'] }],
        eTag: 'updated-etag-2',
      },
      expect.any(Number),
    );
  });

  it('patches new preference that does not exist in local cache', async () => {
    const initialData: CustomPreferencesData = {
      records: [{ id: 'existing', value: '1' }],
      eTag: 'etag-1',
    };
    const { customPreferences, dataFetcher } = createCustomPreferences({
      mockData: initialData,
    });

    await customPreferences.patch([{ id: 'newPref', value: '2' }]);

    expect(dataFetcher.updateData).toHaveBeenCalledWith(
      expect.anything(),
      {
        records: [
          { id: 'existing', value: '1' },
          { id: 'newPref', value: '2' },
        ],
        eTag: 'updated-etag-2',
      },
      expect.any(Number),
    );
  });

  it('handles WebSocket message updates and merges records', () => {
    const initialData: CustomPreferencesData = {
      records: [
        { id: 'prefA', value: 'oldA' },
        { id: 'prefB', value: 'oldB' },
      ],
      eTag: 'current-etag',
    };
    const { message$, dataFetcher } = createCustomPreferences({
      mockData: initialData,
    });

    message$.next({ preferences: [{ id: 'prefA', value: 'newA' }] });
    expect(dataFetcher.updateData).toHaveBeenCalledWith(
      expect.anything(),
      {
        records: [
          { id: 'prefA', value: 'newA' },
          { id: 'prefB', value: 'oldB' },
        ],
        eTag: 'current-etag',
      },
      expect.any(Number),
    );
  });

  it('appends a new preference from a notification and advances its ETag', () => {
    const existing = { id: 'prefA', value: 'previous' };
    const incoming = { id: 'prefB', value: 'new' };
    const { customPreferences, message$ } = createCustomPreferences({
      mockData: { records: [existing], eTag: 'cached-etag' },
    });

    message$.next({ preferences: [incoming], eTag: 'notification-etag' });

    expect(customPreferences.records).toEqual([existing, incoming]);
    expect(customPreferences.eTag).toBe('notification-etag');
    message$.complete();
  });

  it('triggers passive fetchData on unrecognized WebSocket notification', () => {
    const { message$, dataFetcher } = createCustomPreferences();

    message$.next('unrecognized');
    expect(dataFetcher.fetchData).toHaveBeenCalledWith(expect.anything());
  });

  it('fetches fresh ETag bypassing cache via getFreshETag', async () => {
    const { customPreferences, client } = createCustomPreferences();
    const eTag = await customPreferences.getFreshETag(['pref1', 'pref2']);

    expect(client.service.platform().get).toHaveBeenCalledWith(
      `${CUSTOM_PREFERENCES_PATH}?ids=pref1,pref2`,
      undefined,
      {
        headers: {
          'Cache-Control': 'no-store',
        },
      },
    );
    expect(eTag).toBe('test-etag-1');
  });

  it('retries with fresh ETag when PATCH encounters a UPS-603 concurrent modification conflict', async () => {
    const patchMock = vi
      .fn()
      .mockRejectedValueOnce({
        response: {
          status: 412,
          data: {
            errors: [
              {
                errorCode: 'UPS-603',
                message: 'Preferences were concurrently modified.',
              },
            ],
          },
        },
      })
      .mockResolvedValueOnce({
        headers: new Headers({ ETag: 'retried-etag' }),
        json: async () => ({ records: [] }),
      });

    const { customPreferences, get } = createCustomPreferences({
      mockData: { records: [], eTag: 'stale-etag' },
      patchFn: patchMock,
    });
    get.mockResolvedValueOnce({ headers: new Headers({ ETag: 'fresh-etag' }) });

    await customPreferences.patch([{ id: 'prefA', value: 'valA' }]);

    expect(patchMock).toHaveBeenCalledTimes(2);
    expect(patchMock).toHaveBeenLastCalledWith(
      CUSTOM_PREFERENCES_PATH,
      { records: [{ id: 'prefA', value: 'valA' }] },
      undefined,
      {
        headers: {
          'If-Match': 'fresh-etag',
        },
      },
    );
  });

  it('preserves stored preferences when the fresh ETag also conflicts', async () => {
    const conflict = { response: { status: 412 } };
    const records = [{ id: 'prefA', value: 'previous' }];
    const patch = vi.fn().mockRejectedValue(conflict);
    const { customPreferences, dataFetcher, get } = createCustomPreferences({
      mockData: { records, eTag: 'cached-etag' },
      patchFn: patch,
    });
    get.mockResolvedValueOnce({ headers: new Headers({ ETag: 'fresh-etag' }) });

    await expect(
      customPreferences.patch([{ id: 'prefA', value: 'pending' }]),
    ).rejects.toBe(conflict);
    expect(patch.mock.calls.map(([, , , options]) => options)).toEqual([
      { headers: { 'If-Match': 'cached-etag' } },
      { headers: { 'If-Match': 'fresh-etag' } },
    ]);
    expect(get).toHaveBeenCalledOnce();
    expect(dataFetcher.updateData).not.toHaveBeenCalled();
    expect(customPreferences.records).toEqual(records);
    expect(customPreferences.eTag).toBe('cached-etag');
  });

  it.each([
    ['HTTP 409', { response: { status: 409 } }],
    ['error message', { message: 'UPS-603: concurrent update' }],
    ['response error code', { response: { data: { errorCode: 'UPS-603' } } }],
  ])(
    'refreshes the ETag and retries a conflict reported by %s',
    async (_, conflict) => {
      const patch = vi
        .fn()
        .mockRejectedValueOnce(conflict)
        .mockResolvedValueOnce({ headers: new Headers({ ETag: 'next-etag' }) });
      const { customPreferences, dataFetcher, get } = createCustomPreferences({
        mockData: { records: [{ id: 'prefA', value: 'old' }], eTag: 'stale' },
        patchFn: patch,
      });
      get.mockResolvedValueOnce({ headers: new Headers({ ETag: 'fresh' }) });

      await customPreferences.patch([{ id: 'prefA', value: 'new' }]);

      expect(patch.mock.calls.map(([, , , options]) => options)).toEqual([
        { headers: { 'If-Match': 'stale' } },
        { headers: { 'If-Match': 'fresh' } },
      ]);
      expect(get).toHaveBeenCalledOnce();
      expect(dataFetcher.updateData).toHaveBeenCalledOnce();
      expect(customPreferences.records).toEqual([
        { id: 'prefA', value: 'new' },
      ]);
      expect(customPreferences.eTag).toBe('next-etag');
    },
  );

  it('propagates a non-conflict patch error without retrying or changing the cache', async () => {
    const error = { response: { status: 403, data: { reason: 'forbidden' } } };
    const patch = vi.fn().mockRejectedValue(error);
    const { customPreferences, dataFetcher, get } = createCustomPreferences({
      mockData: { records: [{ id: 'prefA', value: 'old' }], eTag: 'cached' },
      patchFn: patch,
    });

    await expect(
      customPreferences.patch([{ id: 'prefA', value: 'new' }]),
    ).rejects.toBe(error);
    expect(patch).toHaveBeenCalledOnce();
    expect(get).not.toHaveBeenCalled();
    expect(dataFetcher.updateData).not.toHaveBeenCalled();
    expect(customPreferences.records).toEqual([{ id: 'prefA', value: 'old' }]);
    expect(customPreferences.eTag).toBe('cached');
  });

  it('updates the cache without an If-Match header when the server supplies no ETag', async () => {
    const patch = vi.fn().mockResolvedValue(undefined);
    const { customPreferences, get } = createCustomPreferences({
      mockData: { records: [{ id: 'prefA', value: 'old' }], eTag: '' },
      patchFn: patch,
    });
    get.mockResolvedValueOnce({});

    await customPreferences.patch([{ id: 'prefA', value: 'new' }]);

    expect(get).toHaveBeenCalledWith(
      `${CUSTOM_PREFERENCES_PATH}?ids=prefA`,
      undefined,
      { headers: { 'Cache-Control': 'no-store' } },
    );
    expect(patch).toHaveBeenCalledWith(
      CUSTOM_PREFERENCES_PATH,
      { records: [{ id: 'prefA', value: 'new' }] },
      undefined,
      undefined,
    );
    expect(customPreferences.records).toEqual([{ id: 'prefA', value: 'new' }]);
    expect(customPreferences.eTag).toBe('');
  });

  it('accepts a preference notification before the initial data fetch', () => {
    const { customPreferences, dataStore, message$ } =
      createCustomPreferences();
    dataStore.customPreferences = undefined;

    message$.next({ preferences: [{ id: 'prefA', value: 'new' }] });

    expect(customPreferences.records).toEqual([{ id: 'prefA', value: 'new' }]);
    expect(customPreferences.eTag).toBe('');
    message$.complete();
  });

  it('fetches an ETag for all preferences when the requested ID list is empty', async () => {
    const { customPreferences, get } = createCustomPreferences({
      options: { preferenceIds: ['default-id'] },
    });

    await expect(customPreferences.getFreshETag([])).resolves.toBe(
      'test-etag-1',
    );
    expect(get).toHaveBeenCalledWith(CUSTOM_PREFERENCES_PATH, undefined, {
      headers: { 'Cache-Control': 'no-store' },
    });
  });

  it('re-exports CustomPreferences and types from index', () => {
    expect(CustomPreferencesModule.CustomPreferences).toBeDefined();
    expect(CustomPreferencesModule.CUSTOM_PREFERENCES_PATH).toBeDefined();
    expect(
      CustomPreferencesModule.CUSTOM_PREFERENCES_EVENT_REGEX,
    ).toBeDefined();
  });
});
