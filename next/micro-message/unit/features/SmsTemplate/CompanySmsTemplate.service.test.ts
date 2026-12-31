import {
  AppFeatures,
  Auth,
  Client,
  DataFetcher,
  ExtensionFeatures,
  ExtensionPermissions,
} from '@ringcentral-integration/micro-auth/src/app/services';
import {
  Toast,
  ToastManager,
} from '@ringcentral-integration/micro-core/src/app/services';
import {
  type IStorageOptions,
  Initiator,
  PortDetector,
  PortManager,
  RouterPlugin,
  SharedAppOptions,
  StorageOptions,
  StoragePlugin,
  testBed,
} from '@ringcentral-integration/next-core';
import { waitFor } from '@testing-library/react';
import { NEVER } from 'rxjs';
import { vi } from 'vitest';

import { SmsTemplate } from '../../../src/app/services/SmsTemplate';
import i18n from '../../../src/app/services/SmsTemplate/i18n';
import type { ServerSmsTemplateItem } from '../../../src/app/services/SmsTemplate/SmsTemplate.interface';

const record = (
  id: string,
  scope: 'Personal' | 'Company' = 'Company',
): ServerSmsTemplateItem => ({
  id,
  scope,
  displayName: `${scope} ${id}`,
  body: { text: `Approved reply ${id}` },
});

function createService({
  records = [record('1', 'Personal'), record('2')],
  sending = true,
  reading = true,
  editing = true,
  purchase = false,
  companyEnabled = true,
  storageOptions,
}: {
  records?: ServerSmsTemplateItem[];
  sending?: boolean;
  reading?: boolean;
  editing?: boolean;
  purchase?: boolean;
  companyEnabled?: boolean;
  storageOptions?: IStorageOptions;
} = {}) {
  const get = vi.fn().mockResolvedValue({ json: async () => ({ records }) });
  const post = vi.fn().mockResolvedValue(undefined);
  const put = vi.fn().mockResolvedValue(undefined);
  const deleteRequest = vi.fn().mockResolvedValue(undefined);
  const toast = { success: vi.fn(), danger: vi.fn() };
  const extensionPermissions = {
    permissions: purchase
      ? { Purchase: { permission: { id: 'Purchase' } } }
      : {},
    fetchProfile: vi.fn().mockResolvedValue(null),
  };
  const dataFetcher = {
    ready$: NEVER,
    register: vi.fn(),
    getData: () => ({ records }),
    fetchData: vi.fn(),
  };
  const features = {
    SMSSending: { available: sending },
    ReadCompanySmsTemplates: { available: reading },
    EditCompanySmsTemplates: { available: editing },
  };
  const app = testBed({
    main: SmsTemplate,
    modules: [
      {
        provide: SharedAppOptions,
        useValue: { name: 'company-template-test', type: 'Base' },
      },
      PortDetector,
      {
        provide: Initiator,
        useValue: { shouldActivate: false, beforeInitialize: vi.fn() },
      },
      { provide: Auth, useValue: { loggedIn: true, afterLogout$: NEVER } },
      {
        provide: AppFeatures,
        useValue: { config: { CompanySmsTemplates: companyEnabled } },
      },
      {
        provide: Client,
        useValue: {
          service: {
            platform: () => ({ get, post, put, delete: deleteRequest }),
          },
        },
      },
      { provide: ExtensionFeatures, useValue: { features } },
      { provide: ExtensionPermissions, useValue: extensionPermissions },
      { provide: Toast, useValue: toast },
      {
        provide: ToastManager,
        useValue: {
          createUniqueManager: () => ({ unique: (fn: () => void) => fn() }),
        },
      },
      { provide: RouterPlugin, useValue: { currentPath: '/composeText' } },
      { provide: PortManager, useValue: { shared: false } },
      { provide: DataFetcher, useValue: dataFetcher },
      ...(storageOptions
        ? [
            StoragePlugin,
            { provide: StorageOptions, useValue: { ...storageOptions } },
          ]
        : [
            {
              provide: StoragePlugin,
              useValue: {
                enable: vi.fn(),
                getRehydrated: () => true,
                getUserId: () => 'sms-user',
              },
            },
          ]),
    ],
  });
  const service = app.instance;
  const refresh = vi.spyOn(service, 'refreshTemplates').mockResolvedValue();
  return {
    service,
    app,
    extensionPermissions,
    get,
    post,
    put,
    deleteRequest,
    refresh,
    toast,
    features,
    dataFetcher,
  };
}

const params = {
  title: 'Approved reply',
  content: 'Thank you for contacting us.',
};
const companyPath = '/restapi/v1.0/account/~/message-store-templates';
const personalPath =
  '/restapi/v1.0/account/~/extension/~/message-store-templates';

describe('Company SMS templates', () => {
  beforeAll(async () => {
    await i18n.setLocale('en-US');
  });

  it('persists the dismissed promotion indicator for the current user across reloads', async () => {
    const persisted = new Map<string, string>();
    const storageOptions: IStorageOptions = {
      storage: {
        getItem: async (key: string) => persisted.get(key) ?? null,
        setItem: async (key: string, value: string) => {
          persisted.set(key, value);
        },
        removeItem: async (key: string) => {
          persisted.delete(key);
        },
      },
    };
    const { app, service } = createService({ reading: false, storageOptions });
    const storage = app.container.get(StoragePlugin);
    storage.getUserId = () => 'first-user';
    try {
      await waitFor(() =>
        expect(service.shouldShowCompanyTemplatePromotionDot).toBe(true),
      );
      await service.markCompanyTemplatePromotionSeen();
      expect(service.shouldShowCompanyTemplatePromotionDot).toBe(false);
      expect(service.shouldShowCompanyTemplatePromotion).toBe(true);
      await storage.flush();
    } finally {
      app.destroy();
    }

    const reloaded = createService({ reading: false, storageOptions });
    const reloadedStorage = reloaded.app.container.get(StoragePlugin);
    reloadedStorage.getUserId = () => 'first-user';
    try {
      await waitFor(() =>
        expect(reloadedStorage.getRehydrated(reloaded.service)).toBe(true),
      );
      expect(reloaded.service.shouldShowCompanyTemplatePromotionDot).toBe(
        false,
      );

      reloadedStorage.getUserId = () => 'second-user';
      expect(reloaded.service.shouldShowCompanyTemplatePromotionDot).toBe(true);
    } finally {
      reloaded.app.destroy();
    }
  });

  it.each([true, false])(
    'uses the authorization profile for purchase access (%s)',
    async (purchase) => {
      const { service, extensionPermissions } = createService({
        reading: false,
        purchase,
      });
      expect(service.shouldShowCompanyTemplatePromotion).toBe(true);
      expect(service.canPurchaseCompanySmsBooster).toBe(purchase);
      await service.refreshCompanyTemplatePurchasePermission();
      expect(extensionPermissions.fetchProfile).toHaveBeenCalledWith({
        refresh: true,
      });
    },
  );

  it('skips refreshing the authorization profile when the template library is available', async () => {
    const { service, extensionPermissions } = createService();
    expect(service.shouldShowCompanyTemplatePromotion).toBe(false);
    await service.refreshCompanyTemplatePurchasePermission();
    expect(extensionPermissions.fetchProfile).not.toHaveBeenCalled();
  });

  it.each([true, false])(
    'disables Company templates, purchase and mutations when configured off (read entitlement %s)',
    async (reading) => {
      const { service, extensionPermissions, post, put, deleteRequest } =
        createService({
          companyEnabled: false,
          purchase: true,
          reading,
        });
      expect(service.isCompanySmsTemplatesEnabled).toBe(false);
      expect(service.companyTemplates).toEqual([]);
      expect(service.personalTemplates.map(({ id }) => id)).toEqual(['1']);
      expect(service.shouldShowCompanyTemplatePromotion).toBe(false);
      expect(service.canPurchaseCompanySmsBooster).toBe(false);
      await service.refreshCompanyTemplatePurchasePermission();
      expect(extensionPermissions.fetchProfile).not.toHaveBeenCalled();
      expect(
        await service.createTemplate({ ...params, scope: 'Company' }),
      ).toBe(null);
      expect(
        await service.updateTemplate({ ...params, id: '2', scope: 'Company' }),
      ).toBe(false);
      expect(await service.deleteTemplate('2', 'Company')).toBe(false);
      expect(post).not.toHaveBeenCalled();
      expect(put).not.toHaveBeenCalled();
      expect(deleteRequest).not.toHaveBeenCalled();
    },
  );

  it('separates the combined account-wide list without a site filter', async () => {
    const { service, get } = createService({
      records: [record('1'), record('2', 'Personal'), record('3')],
    });
    await service.source.fetchFunction();
    expect(get).toHaveBeenCalledWith(personalPath);
    expect(service.personalTemplates.map(({ id }) => id)).toEqual(['2']);
    expect(service.companyTemplates.map(({ id }) => id)).toEqual(['3', '1']);
  });

  it('looks up only personal templates by ID from the combined library', () => {
    const { service, app } = createService({
      records: [record('company-1'), record('personal-1', 'Personal')],
    });

    try {
      expect(service.getTemplate('personal-1')).toEqual(
        service.personalTemplates[0],
      );
      expect(service.getTemplate('company-1')).toBeUndefined();
      expect(service.getTemplate('missing')).toBeUndefined();
    } finally {
      app.destroy();
    }
  });

  it('uses account endpoints for company creation, update and delete, then refreshes', async () => {
    const { service, post, put, deleteRequest, refresh } = createService();
    expect(await service.createTemplate({ ...params, scope: 'Company' })).toBe(
      true,
    );
    expect(post).toHaveBeenCalledWith(companyPath, {
      displayName: params.title,
      body: { text: params.content },
    });
    expect(
      await service.updateTemplate({ id: '2', ...params, scope: 'Company' }),
    ).toBe(true);
    expect(put).toHaveBeenCalledWith(`${companyPath}/2`, {
      displayName: params.title,
      body: { text: params.content },
    });
    expect(await service.deleteTemplate('2', 'Company')).toBe(true);
    expect(deleteRequest).toHaveBeenCalledWith(`${companyPath}/2`);
    expect(refresh).toHaveBeenCalledTimes(3);
    expect(service.isLoading).toBe(false);
  });

  it('keeps existing Personal calls on extension endpoints by default', async () => {
    const { service, post, put, deleteRequest } = createService();
    await service.createTemplate(params);
    await service.updateTemplate({ id: '1', ...params });
    await service.deleteTemplate('1');
    expect(post).toHaveBeenCalledWith(personalPath, expect.any(Object));
    expect(put).toHaveBeenCalledWith(`${personalPath}/1`, expect.any(Object));
    expect(deleteRequest).toHaveBeenCalledWith(`${personalPath}/1`);
  });

  it('allows non-admin reading but blocks all company mutations in the service', async () => {
    const { service, post, put, deleteRequest } = createService({
      editing: false,
    });
    expect(service.companyTemplates).toHaveLength(1);
    expect(service.canManageCompanyTemplates).toBe(false);
    expect(await service.createTemplate({ ...params, scope: 'Company' })).toBe(
      null,
    );
    expect(
      await service.updateTemplate({ id: '2', ...params, scope: 'Company' }),
    ).toBe(false);
    expect(await service.deleteTemplate('2', 'Company')).toBe(false);
    expect(post).not.toHaveBeenCalled();
    expect(put).not.toHaveBeenCalled();
    expect(deleteRequest).not.toHaveBeenCalled();
  });

  it.each([{ sending: false }, { reading: false }])(
    'hides cached company records and creation when an entitlement is unavailable: %j',
    async (entitlements) => {
      const { service, post } = createService(entitlements);
      expect(service.companyTemplates).toEqual([]);
      expect(service.canManageCompanyTemplates).toBe(false);
      expect(
        await service.createTemplate({ ...params, scope: 'Company' }),
      ).toBe(null);
      expect(post).not.toHaveBeenCalled();
      expect(service.personalTemplates).toHaveLength(1);
    },
  );

  it('permits the 50th company template and does not count personal templates', async () => {
    const { service, post } = createService({
      records: [
        ...Array.from({ length: 49 }, (_, i) => record(`${i}`)),
        ...Array.from({ length: 25 }, (_, i) =>
          record(`personal-${i}`, 'Personal'),
        ),
      ],
    });
    expect(await service.createTemplate({ ...params, scope: 'Company' })).toBe(
      true,
    );
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('blocks the 51st company template but permits update, delete and personal creation', async () => {
    const { service, post, toast } = createService({
      records: Array.from({ length: 50 }, (_, i) => record(`${i}`)),
    });
    expect(await service.createTemplate({ ...params, scope: 'Company' })).toBe(
      null,
    );
    expect(post).not.toHaveBeenCalled();
    expect(toast.danger).toHaveBeenCalledWith(
      'You can only create 50 templates.',
    );
    expect(
      await service.updateTemplate({ id: '1', ...params, scope: 'Company' }),
    ).toBe(true);
    expect(await service.deleteTemplate('1', 'Company')).toBe(true);
    expect(await service.createTemplate(params)).toBe(true);
  });

  it('handles a concurrent server limit rejection without reporting success', async () => {
    const { service, post, toast, refresh } = createService();
    post.mockRejectedValue({
      response: new Response(
        JSON.stringify({
          errorCode: 'CMN-423',
          resourceName: 'Templates',
          limit: '50',
        }),
      ),
    });
    expect(await service.createTemplate({ ...params, scope: 'Company' })).toBe(
      null,
    );
    expect(toast.danger).toHaveBeenCalledWith(
      'You can only create 50 templates.',
    );
    expect(toast.success).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
    expect(service.isLoading).toBe(false);
  });

  it('refreshes the shared source even before the consumer is marked ready', async () => {
    const { service, refresh, dataFetcher } = createService();
    refresh.mockRestore();
    await service.refreshTemplates();
    expect(dataFetcher.fetchData).toHaveBeenCalledWith(service.source);
  });

  it('does not submit concurrent creation requests from the same instance', async () => {
    const { service, post } = createService();
    let complete!: () => void;
    post.mockReturnValue(
      new Promise<void>((resolve) => {
        complete = resolve;
      }),
    );
    const firstSave = service.createTemplate({ ...params, scope: 'Company' });
    expect(service.isLoading).toBe(true);
    expect(await service.createTemplate({ ...params, scope: 'Company' })).toBe(
      null,
    );
    complete();
    expect(await firstSave).toBe(true);
    expect(post).toHaveBeenCalledTimes(1);
    expect(service.isLoading).toBe(false);
  });

  it.each(['create', 'update', 'delete'] as const)(
    'reports %s network failure without success or a refresh',
    async (operation) => {
      const { service, post, put, deleteRequest, refresh, toast } =
        createService();
      const request = { create: post, update: put, delete: deleteRequest }[
        operation
      ];
      request.mockRejectedValue(new Error('Network unavailable'));
      if (operation === 'create') {
        expect(
          await service.createTemplate({ ...params, scope: 'Company' }),
        ).toBe(null);
      } else if (operation === 'update') {
        expect(
          await service.updateTemplate({
            id: '2',
            ...params,
            scope: 'Company',
          }),
        ).toBe(false);
      } else {
        expect(await service.deleteTemplate('2', 'Company')).toBe(false);
      }
      expect(toast.danger).toHaveBeenCalledTimes(1);
      expect(toast.success).not.toHaveBeenCalled();
      expect(refresh).not.toHaveBeenCalled();
      expect(service.isLoading).toBe(false);
    },
  );

  it('retains duplicate-name validation and releases loading on failure', async () => {
    const { service, put, refresh } = createService();
    put.mockRejectedValue({
      response: new Response(
        JSON.stringify({ errorCode: 'CMN-152', parameterName: 'displayName' }),
      ),
    });
    expect(
      await service.updateTemplate({ id: '2', ...params, scope: 'Company' }),
    ).toBe(
      'You already have a template with the same name, please use a different name.',
    );
    expect(service.isLoading).toBe(false);
    expect(refresh).not.toHaveBeenCalled();
  });
});
