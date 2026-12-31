import { SleepDetector } from '@ringcentral-integration/micro-core/src/app/services';
import {
  Initiator,
  PortDetector,
  SharedAppOptions,
  StoragePlugin,
  testBed,
} from '@ringcentral-integration/next-core';
import { vi } from 'vitest';

import { Auth } from '../../src/app/services/Auth';
import { Client } from '../../src/app/services/Client';
import { ExtensionPermissions } from '../../src/app/services/ExtensionPermissions';

const purchase = {
  permission: { id: 'Purchase', assignable: true },
  effectiveRole: { id: '1' },
  scopes: ['Account'],
};
const profile = {
  permissions: [purchase, { permission: {} }, {}],
};

function createService() {
  const auth = { ownerId: 'employee', loggedIn: true };
  const get = vi.fn().mockResolvedValue({ json: async () => profile });
  const service = testBed({
    main: ExtensionPermissions,
    modules: [
      {
        provide: SharedAppOptions,
        useValue: { name: 'extension-permissions-test', type: 'Base' },
      },
      PortDetector,
      {
        provide: Initiator,
        useValue: { shouldActivate: false, beforeInitialize: vi.fn() },
      },
      { provide: Auth, useValue: auth },
      {
        provide: Client,
        useValue: { service: { platform: () => ({ get }) } },
      },
      { provide: StoragePlugin, useValue: { enable: vi.fn() } },
      { provide: SleepDetector, useValue: {} },
    ],
  }).instance;
  return { auth, get, service };
}

describe('ExtensionPermissions', () => {
  it('shares one request and reuses the loaded profile across callers', async () => {
    const { get, service } = createService();

    expect(service.permissions.Purchase).toBeUndefined();
    await expect(
      Promise.all([service.fetchProfile(), service.fetchProfile()]),
    ).resolves.toEqual([profile, profile]);
    expect(get).toHaveBeenCalledWith(
      '/restapi/v1.0/account/~/extension/~/authz-profile',
    );
    expect(service.permissions.Purchase).toEqual(purchase);
    expect(service.permissions.AccountAdministration).toBeUndefined();
    expect(service.permissions.toString).toBeUndefined();
    expect(Object.keys(service.permissions)).toEqual(['Purchase']);
    expect(service.permissions).toBe(service.permissions);
    await expect(service.fetchProfile()).resolves.toEqual(profile);
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('clears grants when a refresh fails and can retry', async () => {
    const { get, service } = createService();
    await service.fetchProfile();

    get.mockRejectedValueOnce(new Error('Profile unavailable'));
    await expect(service.fetchProfile({ refresh: true })).resolves.toBeNull();
    expect(service.permissions.Purchase).toBeUndefined();

    await expect(service.fetchProfile()).resolves.toEqual(profile);
    expect(service.permissions.Purchase).toEqual(purchase);
  });

  it('hides profile data and skips requests when signed out', async () => {
    const { auth, get, service } = createService();
    await service.fetchProfile();
    auth.loggedIn = false;

    expect(service.profile).toBeNull();
    expect(service.permissions.Purchase).toBeUndefined();
    await expect(service.fetchProfile({ refresh: true })).resolves.toBeNull();
    expect(get).toHaveBeenCalledTimes(1);
  });
});
