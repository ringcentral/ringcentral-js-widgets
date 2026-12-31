import {
  AppFeatures,
  Auth,
  Client,
  DataFetcher,
  DataFetcherConsumer,
  DataSource,
  ExtensionFeatures,
  ExtensionPermissions,
} from '@ringcentral-integration/micro-auth/src/app/services';
import {
  Toast,
  ToastManager,
} from '@ringcentral-integration/micro-core/src/app/services';
import {
  action,
  computed,
  delegate,
  injectable,
  optional,
  PortManager,
  RouterPlugin,
  state,
  StoragePlugin,
  takeUntilAppDestroy,
  userStorage,
} from '@ringcentral-integration/next-core';
import type { ApiError } from '@ringcentral/sdk';
import { tap } from 'rxjs';

import { t } from './i18n';
import type {
  CreateServerSmsTemplateRequest,
  CreateSmsTemplateParams,
  ServerSmsTemplateItem,
  ServerSmsTemplatesResponse,
  SmsTemplateError,
  SmsTemplateItem,
  SmsTemplateOptions,
  SmsTemplateScope,
  UpdateServerSmsTemplateRequest,
  UpdateSmsTemplateParams,
} from './SmsTemplate.interface';

const ONE_HOUR = 1000 * 60 * 60;
const COMPANY_TEMPLATE_LIMIT = 50;
const PERSONAL_TEMPLATES_PATH =
  '/restapi/v1.0/account/~/extension/~/message-store-templates';
const COMPANY_TEMPLATES_PATH =
  '/restapi/v1.0/account/~/message-store-templates';

@injectable({
  name: 'SmsTemplate',
})
export class SmsTemplate extends DataFetcherConsumer<ServerSmsTemplatesResponse> {
  @state
  isLoading = false;

  @userStorage
  @state
  private _hasSeenCompanyTemplatePromotion = false;

  @action
  private _setLoading(loading: boolean) {
    this.isLoading = loading;
  }

  uniqueManager = this._toastManager.createUniqueManager();

  private haveEverViewedUseTemplateRelatedPaths = false;

  constructor(
    private _auth: Auth,
    private _toast: Toast,
    private _client: Client,
    private _router: RouterPlugin,
    private _toastManager: ToastManager,
    private _portManager: PortManager,
    private _extensionFeatures: ExtensionFeatures,
    private _extensionPermissions: ExtensionPermissions,
    private _appFeatures: AppFeatures,
    private _storage: StoragePlugin,
    protected override _dataFetcher: DataFetcher,
    @optional('SmsTemplateOptions')
    private _smsTemplateOptions?: SmsTemplateOptions,
  ) {
    super(_dataFetcher);
    this._storage.enable(this);

    this._source = new DataSource({
      ...this._smsTemplateOptions,
      key: 'smsTemplate',
      fetchFunction: async () => {
        const response = await this._client.service
          .platform()
          // Omit scope/siteIds to include both libraries across all sites.
          .get(PERSONAL_TEMPLATES_PATH);
        return response.json() as ServerSmsTemplatesResponse;
      },
      readyCheckFunction: () => {
        // when become logged out, clear the flag again
        if (
          !this.haveEverViewedUseTemplateRelatedPaths &&
          // check if the current path is every view SMS related path
          (this._router.currentPath.startsWith('/conversations') ||
            this._router.currentPath.startsWith('/composeText'))
        ) {
          this.haveEverViewedUseTemplateRelatedPaths = true;
        }

        return (
          this.haveEverViewedUseTemplateRelatedPaths && this._auth.loggedIn
        );
      },
      polling: true,
      pollingInterval: ONE_HOUR,
      cleanOnReset: true,
    });
    this._dataFetcher.register(this._source);

    const listener = () => {
      this._auth.afterLogout$
        .pipe(
          tap(() => {
            this.haveEverViewedUseTemplateRelatedPaths = false;
          }),
          takeUntilAppDestroy,
        )
        .subscribe();
    };

    if (this._portManager.shared) {
      this._portManager.onServer(() => {
        listener();
      });
    } else {
      listener();
    }
  }

  @computed
  get serverData() {
    return this.data ?? { records: [] };
  }

  @computed
  private get _templatesByScope(): SmsTemplateItem[] {
    return (
      this.serverData.records
        .map((template) => this._transformServerTemplate(template))
        // the server data is not sorted by id, so we need to sort it by id
        .sort((a, b) => -a.id.localeCompare(b.id))
    );
  }

  @computed
  get personalTemplates(): SmsTemplateItem[] {
    return this._templatesByScope.filter(
      (template) => template.scope === 'Personal',
    );
  }

  /** Account-wide approved templates; never expose cached records after entitlement loss. */
  @computed
  get companyTemplates(): SmsTemplateItem[] {
    if (!this.canUseCompanyTemplates) return [];
    return this._templatesByScope.filter(
      (template) => template.scope === 'Company',
    );
  }

  /** Controls visibility of the Company tab independently of the read entitlement. */
  get isCompanySmsTemplatesEnabled() {
    return this._appFeatures.config.CompanySmsTemplates ?? true;
  }

  /** Platform features include the account entitlements and user's permissions. */
  get canUseCompanyTemplates() {
    const features = this._extensionFeatures.features;
    return !!(
      this.isCompanySmsTemplatesEnabled &&
      features.SMSSending?.available &&
      features.ReadCompanySmsTemplates?.available
    );
  }

  /** Promotion availability is based on the platform read permission for company templates. */
  get shouldShowCompanyTemplatePromotion() {
    return (
      this.isCompanySmsTemplatesEnabled &&
      !this._extensionFeatures.features.ReadCompanySmsTemplates?.available
    );
  }

  /** Shows the promotion indicator until the current user views the Company tab. */
  get shouldShowCompanyTemplatePromotionDot() {
    return !!(
      this._auth.loggedIn &&
      this._storage.getRehydrated(this) &&
      this._storage.getUserId?.() &&
      this.shouldShowCompanyTemplatePromotion &&
      !this._hasSeenCompanyTemplatePromotion
    );
  }

  @action
  private _setCompanyTemplatePromotionSeen() {
    this._hasSeenCompanyTemplatePromotion = true;
  }

  /** Acknowledges the promotion for the current signed-in user. */
  @delegate('server')
  async markCompanyTemplatePromotionSeen(): Promise<void> {
    if (this.shouldShowCompanyTemplatePromotionDot) {
      this._setCompanyTemplatePromotionSeen();
    }
  }

  /** The Purchase role permission determines the promotion copy and CTA emphasis. */
  get canPurchaseCompanySmsBooster() {
    return (
      this.shouldShowCompanyTemplatePromotion &&
      !!this._extensionPermissions.permissions.Purchase
    );
  }

  /** Refreshes the purchase role permission when the promotion is available. */
  @delegate('server')
  async refreshCompanyTemplatePurchasePermission(): Promise<void> {
    if (this.shouldShowCompanyTemplatePromotion) {
      await this._extensionPermissions.fetchProfile({ refresh: true });
    }
  }

  /** Company actions require the existing Edit Company SMS Templates permission. */
  get canManageCompanyTemplates() {
    return !!(
      this.canUseCompanyTemplates &&
      this._extensionFeatures.features.EditCompanySmsTemplates?.available
    );
  }

  private _getTemplatesPath(scope: SmsTemplateScope) {
    return scope === 'Company'
      ? COMPANY_TEMPLATES_PATH
      : PERSONAL_TEMPLATES_PATH;
  }

  /**
   * Transform server template to local format
   */
  private _transformServerTemplate(
    serverTemplate: ServerSmsTemplateItem,
  ): SmsTemplateItem {
    return {
      id: serverTemplate.id,
      title: serverTemplate.displayName,
      content: serverTemplate.body.text,
      scope: serverTemplate.scope as SmsTemplateScope,
    };
  }

  /**
   * Transform local template to server format for creation
   */
  private _transformToServerRequest(
    params: CreateSmsTemplateParams,
  ): CreateServerSmsTemplateRequest {
    return {
      displayName: params.title,
      body: {
        text: params.content,
      },
    };
  }

  /**
   * Transform local template update to server format
   */
  private _transformToServerUpdateRequest(
    params: UpdateSmsTemplateParams,
  ): UpdateServerSmsTemplateRequest {
    const request: UpdateServerSmsTemplateRequest = {};

    if (params.title !== undefined) {
      request.displayName = params.title;
    }

    if (params.content !== undefined) {
      request.body = {
        text: params.content,
      };
    }

    return request;
  }

  /**
   * Create a new template on server
   */
  @delegate('server')
  async createTemplate(params: CreateSmsTemplateParams) {
    const scope = params.scope ?? 'Personal';
    if (this.isLoading) return null;
    if (scope === 'Company') {
      if (!this.canManageCompanyTemplates) return null;
      if (this.companyTemplates.length >= COMPANY_TEMPLATE_LIMIT) {
        this.uniqueManager.unique(() =>
          this._toast.danger(
            t('createTemplateFailedByLimit', { limit: COMPANY_TEMPLATE_LIMIT }),
          ),
        );
        return null;
      }
    }
    this._setLoading(true);
    try {
      const requestData = this._transformToServerRequest(params);
      await this._client.service
        .platform()
        .post(this._getTemplatesPath(scope), requestData);

      // Refresh data after successful creation
      await this.refreshTemplates();

      this.uniqueManager.unique(() =>
        this._toast.success(t('createTemplateSuccess')),
      );
      return true;
    } catch (error) {
      const result = await this._handleError(error, scope);
      if (result) {
        return typeof result === 'string' ? result : null;
      }

      this.logger.error('Failed to create SMS template:', error);
      this.uniqueManager.unique(() =>
        this._toast.danger(t('createTemplateFailed')),
      );
      return null;
    } finally {
      this._setLoading(false);
    }
  }

  /**
   * Update template on server
   */
  @delegate('server')
  async updateTemplate(params: UpdateSmsTemplateParams) {
    const scope = params.scope ?? 'Personal';
    if (
      this.isLoading ||
      (scope === 'Company' && !this.canManageCompanyTemplates)
    ) {
      return false;
    }
    this._setLoading(true);
    try {
      const requestData = this._transformToServerUpdateRequest(params);
      await this._client.service
        .platform()
        .put(`${this._getTemplatesPath(scope)}/${params.id}`, requestData);

      // Refresh data after successful update
      await this.refreshTemplates();

      this.uniqueManager.unique(() =>
        this._toast.success(t('updateTemplateSuccess')),
      );
      return true;
    } catch (error) {
      const result = await this._handleError(error, scope);
      if (result) {
        return typeof result === 'string' ? result : false;
      }

      this.logger.error('Failed to update SMS template:', error);
      this.uniqueManager.unique(() =>
        this._toast.danger(t('updateTemplateFailed')),
      );
      return false;
    } finally {
      this._setLoading(false);
    }
  }

  /**
   * Delete template from server
   */
  @delegate('server')
  async deleteTemplate(
    id: string,
    scope: SmsTemplateScope = 'Personal',
  ): Promise<boolean> {
    if (
      this.isLoading ||
      (scope === 'Company' && !this.canManageCompanyTemplates)
    ) {
      return false;
    }
    this._setLoading(true);
    try {
      await this._client.service
        .platform()
        .delete(`${this._getTemplatesPath(scope)}/${id}`);

      // Refresh data after successful deletion
      await this.refreshTemplates();

      this.uniqueManager.unique(() =>
        this._toast.success(t('deleteTemplateSuccess')),
      );
      return true;
    } catch (error) {
      this.logger.error('Failed to delete SMS template:', error);
      this.uniqueManager.unique(() =>
        this._toast.danger(t('deleteTemplateFailed')),
      );
      return false;
    } finally {
      this._setLoading(false);
    }
  }

  /**
   *
   * @returns does already handle the error
   */
  private async _handleError(error: unknown, scope: SmsTemplateScope) {
    try {
      const errorData = (await (error as ApiError).response
        ?.clone()
        .json()) as SmsTemplateError;
      const { errorCode, limit, resourceName, parameterName } = errorData;

      if (errorCode === 'CMN-423' && resourceName === 'Templates') {
        this.logger.error('Failed to create SMS template:', errorData);
        this.uniqueManager.unique(() =>
          this._toast.danger(
            t('createTemplateFailedByLimit', {
              limit:
                limit || (scope === 'Company' ? COMPANY_TEMPLATE_LIMIT : 25),
            }),
          ),
        );

        return true;
      }

      if (errorCode === 'CMN-152' && parameterName === 'displayName') {
        this.logger.error('Failed to create SMS template:', errorData);

        return t('sameTemplateName');
      }
    } catch (error) {
      this.logger.error('Failed to handle SMS template error:', error);
    }

    return false;
  }

  /**
   * Get template by ID
   */
  getTemplate(id: string): SmsTemplateItem | undefined {
    return this.personalTemplates.find((template) => template.id === id);
  }

  /**
   * Refresh templates from server
   */
  @delegate('server')
  async refreshTemplates(): Promise<void> {
    await this.fetchData({ passive: true });
  }
}
