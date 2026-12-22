import {
  type Client,
  type DataFetcher,
  DataFetcherConsumer,
} from '@ringcentral-integration/micro-auth/src/app/services';
import { NEVER, Subject } from 'rxjs';
import { vi } from 'vitest';

import {
  CLIENT_SETTINGS_EVENT_REGEX,
  CLIENT_SETTINGS_PATH,
  ClientSettings,
} from './ClientSettings';
import * as ClientSettingsModule from '.';

function createClientSettings({
  mockData = [],
  authReady = true,
}: {
  mockData?: any;
  authReady?: boolean;
} = {}) {
  const message$ = new Subject<any>();
  let registeredSource: any;

  const dataStore: Record<string, any> = {
    clientSettings: mockData,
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
    json: async () => mockData,
  });
  const patch = vi.fn().mockResolvedValue({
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
    .spyOn(ClientSettings.prototype as any, 'onInitOnce')
    .mockImplementation(() => undefined);

  const clientSettings = new ClientSettings(
    client,
    dataFetcher,
    auth,
    subscription as any,
  );

  skipAutoInitOnce.mockRestore();
  vi.spyOn(DataFetcherConsumer.prototype, 'onInitOnce').mockImplementation(
    () => undefined,
  );
  (clientSettings as any).onInitOnce();

  return {
    clientSettings,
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

describe('ClientSettings', () => {
  it('registers source with DataFetcher and registers subscription filter', () => {
    const { clientSettings, dataFetcher, subscription, getRegisteredSource } =
      createClientSettings();

    expect(dataFetcher.register).toHaveBeenCalled();
    expect(subscription.register).toHaveBeenCalledWith(clientSettings, {
      filters: [CLIENT_SETTINGS_PATH],
    });
    expect(subscription.fromMessage$).toHaveBeenCalledWith(
      CLIENT_SETTINGS_EVENT_REGEX,
    );

    const source = getRegisteredSource();
    expect(source.key).toBe('clientSettings');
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
      getData: vi.fn().mockReturnValue([]),
    } as any;

    const instance = new ClientSettings({} as any, dataFetcher);
    expect(registeredSource.readyCheckFunction()).toBe(true);
    expect(instance.settings).toEqual([]);
  });

  it('fetchFunction handles array response and object settings response', async () => {
    const { get, getRegisteredSource } = createClientSettings();
    const source = getRegisteredSource();

    // 1. Array response
    get.mockResolvedValueOnce({
      json: async () => [
        { name: 'SettingA', value: '1' },
        { name: 'SettingB', value: '0' },
      ],
    });
    const result1 = await source.fetchFunction();
    expect(result1).toEqual([
      { name: 'SettingA', value: '1' },
      { name: 'SettingB', value: '0' },
    ]);

    // 2. Object with { settings: [...] }
    get.mockResolvedValueOnce({
      json: async () => ({
        settings: [{ name: 'SettingC', value: 'true' }],
      }),
    });
    const result2 = await source.fetchFunction();
    expect(result2).toEqual([{ name: 'SettingC', value: 'true' }]);

    // 3. Unexpected response
    get.mockResolvedValueOnce({
      json: async () => ({}),
    });
    const result3 = await source.fetchFunction();
    expect(result3).toEqual([]);
  });

  it('returns settings, getSetting, and getSettingValue', () => {
    const initialItems = [
      { name: 'AutoStartTranscriptsAndNotes', value: '1' },
      { name: 'Theme', value: 'dark' },
    ];
    const { clientSettings } = createClientSettings({
      mockData: initialItems,
    });

    expect(clientSettings.settings).toEqual(initialItems);
    expect(clientSettings.getSetting('AutoStartTranscriptsAndNotes')).toEqual({
      name: 'AutoStartTranscriptsAndNotes',
      value: '1',
    });
    expect(clientSettings.getSettingValue('AutoStartTranscriptsAndNotes')).toBe(
      '1',
    );
    expect(clientSettings.getSetting('NonExistent')).toBeUndefined();
    expect(clientSettings.getSettingValue('NonExistent')).toBeUndefined();
  });

  it('patches settings and updates local cache', async () => {
    const initialItems = [{ name: 'AutoStartTranscriptsAndNotes', value: '0' }];
    const { clientSettings, patch, dataFetcher } = createClientSettings({
      mockData: initialItems,
    });

    await clientSettings.patchSetting('AutoStartTranscriptsAndNotes', '1');

    expect(patch).toHaveBeenCalledWith(
      CLIENT_SETTINGS_PATH,
      JSON.stringify([{ name: 'AutoStartTranscriptsAndNotes', value: '1' }]),
      undefined,
      {
        headers: {
          'Content-Type': 'application/json',
        },
      },
    );

    expect(dataFetcher.updateData).toHaveBeenCalledWith(
      expect.anything(),
      [{ name: 'AutoStartTranscriptsAndNotes', value: '1' }],
      expect.any(Number),
    );
  });

  it('patches a new setting that does not exist in local cache', async () => {
    const initialItems = [{ name: 'Existing', value: 'foo' }];
    const { clientSettings, patch, dataFetcher } = createClientSettings({
      mockData: initialItems,
    });

    await clientSettings.patch([{ name: 'NewSetting', value: 'bar' }]);

    expect(patch).toHaveBeenCalled();
    expect(dataFetcher.updateData).toHaveBeenCalledWith(
      expect.anything(),
      [
        { name: 'Existing', value: 'foo' },
        { name: 'NewSetting', value: 'bar' },
      ],
      expect.any(Number),
    );
  });

  it('handles WebSocket message updates and merges settings', () => {
    const initialItems = [
      { name: 'SettingA', value: '1' },
      { name: 'SettingB', value: '0' },
    ];
    const { message$, dataFetcher } = createClientSettings({
      mockData: initialItems,
    });

    // Send object with settings array
    message$.next({
      settings: [{ name: 'SettingC', value: 'new' }],
    });
    expect(dataFetcher.updateData).toHaveBeenCalledWith(
      expect.anything(),
      [
        { name: 'SettingA', value: '1' },
        { name: 'SettingB', value: '0' },
        { name: 'SettingC', value: 'new' },
      ],
      expect.any(Number),
    );
  });

  it('triggers passive fetchData on unrecognized WebSocket notification', () => {
    const { message$, dataFetcher } = createClientSettings();

    message$.next('invalid-body');
    expect(dataFetcher.fetchData).toHaveBeenCalledWith(expect.anything());
  });

  it('re-exports ClientSettings and types from index', () => {
    expect(ClientSettingsModule.ClientSettings).toBeDefined();
    expect(ClientSettingsModule.CLIENT_SETTINGS_PATH).toBeDefined();
    expect(ClientSettingsModule.CLIENT_SETTINGS_EVENT_REGEX).toBeDefined();
  });
});
