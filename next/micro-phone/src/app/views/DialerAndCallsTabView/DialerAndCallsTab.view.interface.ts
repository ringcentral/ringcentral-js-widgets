import type {
  TabContentView,
  TabContentViewChildren,
} from '@ringcentral-integration/widgets/components/TabContentView';

import type { CallingSettings, CallMonitor } from '../../services';
import type { WebphoneLike } from '../../services/Webphone';

export interface DialerAndCallsTabViewOptions {
  component?: typeof TabContentView;
}

export interface DialerAndCallsTabViewProps {
  hasActiveCalls?: (options: {
    callingSettings: CallingSettings;
    webphone?: WebphoneLike;
    callMonitor?: CallMonitor;
  }) => boolean;
  children?: TabContentViewChildren;
}
