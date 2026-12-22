import type { Alert } from '../Alert';
import type { Auth } from '../Auth';
import type {
  DataFetcherV2ConsumerBaseDeps,
  DataSourceBaseProps,
} from '../DataFetcherV2';
import type { ExtensionFeatures } from '../ExtensionFeatures';
export interface TierChecker {
  isCRMEnabled?: boolean;
}

export interface Deps extends DataFetcherV2ConsumerBaseDeps {
  alert: Alert;
  auth: Auth;
  client: any;
  extensionFeatures: ExtensionFeatures;
  tierChecker?: TierChecker;
  accountInfoOptions?: AccountInfoOptions;
}

export interface AccountInfoOptions extends DataSourceBaseProps {}
