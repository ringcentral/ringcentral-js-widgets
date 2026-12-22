import {
  Initiator,
  logConfig,
  PortManager,
  StoragePlugin,
  testBed,
} from '@ringcentral-integration/next-core';
import { SDK } from '@ringcentral/sdk';
import { PortDetector } from 'reactant-share';
import { vi } from 'vitest';

import { Client } from '../Client';

import { Environment } from './Environment';

const createEnvironment = () => {
  const storage = { enable: vi.fn() };
  const client = {
    setService: vi.fn(async () => undefined),
  };
  const app = testBed({
    main: Environment,
    modules: [
      { provide: Client, useValue: client },
      { provide: StoragePlugin, useValue: storage },
      {
        provide: 'SdkConfig',
        useValue: { clientId: 'client-id', server: SDK.server.sandbox },
      },
      { provide: PortManager, useValue: { shared: false } },
      { provide: PortDetector, useValue: { isClient: false } },
      Initiator,
    ],
  });
  const environment = app.instance;

  return { app, environment, storage, client };
};

const waitUntilReady = async (environment: Environment) => {
  for (let attempt = 0; attempt < 20 && !environment.ready; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
};

describe('Environment AI notes setting', () => {
  it('persists enableAiNotes instead of the removed AI note host fields', () => {
    const { storage, environment } = createEnvironment();

    expect(storage.enable).toHaveBeenCalledWith(
      environment,
      expect.objectContaining({
        whitelist: expect.arrayContaining(['enableAiNotes']),
      }),
    );
    const whitelist = storage.enable.mock.calls[0][1].whitelist as string[];
    expect(whitelist).not.toEqual(
      expect.arrayContaining(['aiApiUrl', 'smartNotesEnv']),
    );
    expect(environment.enableAiNotes).toBe(true);
  });

  it('stores a disabled AI notes switch without reinitializing the SDK', async () => {
    const { environment, client } = createEnvironment();
    await waitUntilReady(environment);

    await environment.setData({
      server: environment.server,
      recordingHost: 'https://recording.example',
      enabled: false,
      enableAiNotes: false,
    });

    expect(environment.enableAiNotes).toBe(false);
    expect(client.setService).not.toHaveBeenCalled();
  });

  it('defaults omitted enableAiNotes back to true', async () => {
    const { environment } = createEnvironment();
    await waitUntilReady(environment);
    environment.enableAiNotes = false;

    await environment.setData({
      server: environment.server,
      recordingHost: 'https://recording.example',
      enabled: false,
    });

    expect(environment.enableAiNotes).toBe(true);
  });

  it('still reinitializes the SDK when the server environment changes', async () => {
    const { environment, client } = createEnvironment();
    await waitUntilReady(environment);
    client.setService.mockClear();

    await environment.setData({
      server: 'https://platform.example',
      recordingHost: 'https://recording.example',
      enabled: true,
      enableAiNotes: false,
    });

    expect(environment.enableAiNotes).toBe(false);
    expect(environment.enabled).toBe(true);
    expect(client.setService).toHaveBeenCalledTimes(1);
  });
});

describe('Environment PII sanitization setting', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    delete logConfig.isPiiSanitizationEnabled;
  });

  it('persists the setting and supplies a live getter without restarting the SDK', async () => {
    vi.stubEnv('BUILD_ENVIRONMENT', 'local');
    const { app, environment, storage, client } = createEnvironment();
    await waitUntilReady(environment);

    expect(storage.enable).toHaveBeenCalledWith(
      environment,
      expect.objectContaining({
        whitelist: expect.arrayContaining(['enablePiiSanitization']),
      }),
    );
    const isPiiSanitizationEnabled = logConfig.isPiiSanitizationEnabled!;
    expect(isPiiSanitizationEnabled()).toBe(true);
    const settings = {
      server: environment.server,
      recordingHost: 'https://recording.example',
      enabled: false,
    };

    await environment.setData({ ...settings, enablePiiSanitization: false });
    expect(environment.enablePiiSanitization).toBe(false);
    expect(isPiiSanitizationEnabled()).toBe(false);

    await environment.setData(settings);
    expect(environment.enablePiiSanitization).toBe(false);
    expect(isPiiSanitizationEnabled()).toBe(false);

    await environment.setData({ ...settings, enablePiiSanitization: true });
    expect(environment.enablePiiSanitization).toBe(true);
    expect(isPiiSanitizationEnabled()).toBe(true);
    expect(logConfig.isPiiSanitizationEnabled).toBe(isPiiSanitizationEnabled);
    expect(client.setService).not.toHaveBeenCalled();
    app.destroy();
  });

  it('ignores changes to the setting in prod', async () => {
    vi.stubEnv('BUILD_ENVIRONMENT', 'prod');
    const { app, environment } = createEnvironment();
    await waitUntilReady(environment);

    await environment.setData({
      server: environment.server,
      recordingHost: 'https://recording.example',
      enabled: false,
      enablePiiSanitization: false,
    });

    expect(environment.enablePiiSanitization).toBe(true);
    expect(logConfig.isPiiSanitizationEnabled).toBeUndefined();
    app.destroy();
  });
});
