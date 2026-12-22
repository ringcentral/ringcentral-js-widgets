import type { DataSourceBaseProps } from '@ringcentral-integration/micro-auth/src/app/services';

export interface ClientSettingsNotificationBody {
  settings: ClientSettingsItem[];
}

export interface ClientSettingsItem {
  name: string;
  value: string;
  locked?: boolean;
}

export interface ClientSettingsOptions extends DataSourceBaseProps {}
