import type ForwardingNumberInfo from '@rc-ex/core/lib/definitions/ForwardingNumberInfo';
import type { IContact } from '@ringcentral-integration/commons/interfaces/Contact.model';
import type { Entity } from '@ringcentral-integration/commons/interfaces/Entity.interface';
import type { NormalizedSession } from '@ringcentral-integration/commons/interfaces/Webphone.interface';
import type { IncomingCallView } from '@ringcentral-integration/widgets/components/IncomingCallView';
import type { ComponentType, ReactElement, ReactNode } from 'react';

import type { WebphoneLike } from '../../services/Webphone';

export interface IncomingCallViewOptions {
  component?: typeof IncomingCallView;
}

export interface IncomingCallViewProps extends Pick<
  IncomingCallViewPanelProps,
  'getAvatarUrl'
> {
  showContactDisplayPlaceholder?: boolean;
  phoneSourceNameRenderer?: (type: string) => string;
  showCallQueueName: boolean;
  sourceIcons?: Record<string, ComponentType | null>;
  phoneTypeRenderer?: (type: string) => ReactElement;
  children?: ReactNode;
}

export interface IncomingCallViewPanelProps {
  brand: string;
  nameMatches: Entity[];
  currentLocale: string;
  session: Partial<NormalizedSession>;
  activeSessionId: string | null | undefined;
  areaCode: string;
  countryCode: string;
  forwardingNumbers: ForwardingNumberInfo[];
  showContactDisplayPlaceholder: boolean;
  searchContactList: {
    id: string;
    name: string;
    phoneNumber: string;
  }[];
  phoneNumber?: string | null;
  /**
   * current call should should name if not match any contact
   */
  name: string | undefined | null;
  sourceIcons?: Record<string, ComponentType | null>;
  phoneTypeRenderer?: (type: string) => ReactElement;
  phoneSourceNameRenderer?: (type: string) => string;
  showCallQueueName: boolean;
  formatPhone: (phoneNumber: string) => string | undefined;
  answer: (sessionId: string) => void;
  reject: WebphoneLike['reject'];
  toVoiceMail: WebphoneLike['toVoiceMail'];
  onForward: WebphoneLike['forward'];
  replyWithMessage: WebphoneLike['replyWithMessage'];
  toggleMinimized: WebphoneLike['toggleMinimized'];
  updateSessionMatchedContact: WebphoneLike['updateSessionMatchedContact'];
  getAvatarUrl: (contact: IContact) => Promise<string | null> | null;
  hangup: WebphoneLike['hangup'];
  onHold: WebphoneLike['hold'];
  searchContact: (pattern: string) => Promise<void>;
}
