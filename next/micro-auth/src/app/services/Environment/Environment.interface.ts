import type { SDKConfig } from '@ringcentral-integration/commons/lib/createSdkConfig';

export interface EnvironmentOptions {
  defaultRecordingHost?: string;
}

export interface SetDataOptions {
  server: SDKConfig['server'];
  enableAiNotes?: boolean;
  enablePiiSanitization?: boolean;
  recordingHost: string;
  enabled: boolean;
  environmentChanged?: boolean;
  allowDataTracking?: boolean;
  mfeDepsInfo?: string;
}

export type MfeDeps = { name: string; entry: string }[];
