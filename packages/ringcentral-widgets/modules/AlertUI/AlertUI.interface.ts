import type { Alert } from '@ringcentral-integration/commons/modules/Alert';
import { AudioSettings } from '@ringcentral-integration/commons/modules/AudioSettings';
import type { Brand } from '@ringcentral-integration/commons/modules/Brand';
import type { Locale } from '@ringcentral-integration/commons/modules/Locale';
import type { RateLimiter } from '@ringcentral-integration/commons/modules/RateLimiter';
import type { Softphone } from '@ringcentral-integration/commons/modules/Softphone';

import type { NotificationPanelProps } from '../../components/NotificationPanel/NotificationPanel.interface';
import type { CallLogSection } from '../CallLogSection';
import type { RouterInteraction } from '../RouterInteraction';

export interface AlertUIOptions {}
export interface Deps {
  alert: Alert;
  audioSettings: AudioSettings;
  brand: Brand;
  locale: Locale;
  rateLimiter?: RateLimiter;
  routerInteraction: RouterInteraction;
  softphone?: Softphone;
  callLogSection?: CallLogSection;
}

export type NotificationContainerProps = {
  regionSettingsUrl?: string;
  callingSettingsUrl?: string;
  getAdditionalRenderer?: Function;
} & Pick<
  NotificationPanelProps,
  'classes' | 'size' | 'messageAlign' | 'fullWidth' | 'className'
>;
