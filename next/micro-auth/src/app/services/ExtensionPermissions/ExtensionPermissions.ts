import type ActivePermissionResource from '@rc-ex/core/lib/definitions/ActivePermissionResource';
import type AuthProfileResource from '@rc-ex/core/lib/definitions/AuthProfileResource';
import {
  computed,
  delegate,
  injectable,
} from '@ringcentral-integration/next-core';

import { Auth } from '../Auth';
import { Client } from '../Client';
import { DataFetcher, DataFetcherConsumer, DataSource } from '../DataFetcher';

interface ExtensionPermissionsResult {
  profile: AuthProfileResource | null;
}

@injectable({ name: 'ExtensionPermissions' })
export class ExtensionPermissions extends DataFetcherConsumer<ExtensionPermissionsResult> {
  constructor(
    private _auth: Auth,
    private _client: Client,
    dataFetcher: DataFetcher,
  ) {
    super(dataFetcher);

    this._source = new DataSource({
      key: 'extensionPermissions',
      disableCache: true,
      readyCheckFunction: () => this._auth.loggedIn,
      fetchFunction: async () => {
        try {
          const response = await this._client.service
            .platform()
            .get('/restapi/v1.0/account/~/extension/~/authz-profile');
          return { profile: (await response.json()) as AuthProfileResource };
        } catch (error) {
          this.logger.error(
            'Failed to load extension authorization profile:',
            error,
          );
          return { profile: null };
        }
      },
    });
    this._dataFetcher.register(this._source);
  }

  /** The signed-in extension's authorization profile. */
  get profile(): AuthProfileResource | null {
    return this._auth.loggedIn ? (this.data?.profile ?? null) : null;
  }

  /** Granted permissions indexed by ID for the signed-in extension. */
  @computed(({ profile }: ExtensionPermissions) => [profile])
  get permissions(): Partial<Record<string, ActivePermissionResource>> {
    return (this.profile?.permissions ?? []).reduce<
      Partial<Record<string, ActivePermissionResource>>
    >((permissions, entry) => {
      const id = entry?.permission?.id;
      if (id) permissions[id] = entry;

      return permissions;
    }, Object.create(null));
  }

  /** Uses the loaded profile or explicitly refreshes it from Platform. */
  @delegate('server')
  async fetchProfile({
    refresh = false,
  } = {}): Promise<AuthProfileResource | null> {
    if (!this._auth.loggedIn) return null;

    if (refresh || this.profile === null) {
      await this.fetchData({ passive: true });
    }

    return this.profile;
  }
}
