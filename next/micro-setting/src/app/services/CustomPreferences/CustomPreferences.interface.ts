import type { DataSourceBaseProps } from '@ringcentral-integration/micro-auth/src/app/services';

export interface CustomPreferenceRecord<T = unknown> {
  id: string;
  value: T;
}

export interface CustomPreferencesData {
  records: CustomPreferenceRecord[];
  eTag: string;
}

export interface CustomPreferencesSubscribeData {
  preferences: CustomPreferenceRecord[];
  eTag: string;
  previousEtag: string;
}

export interface CustomPreferencesOptions extends DataSourceBaseProps {
  preferenceIds?: string[];
}
