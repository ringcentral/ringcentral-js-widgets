import { subscriptionFilters } from '@ringcentral-integration/commons/enums/subscriptionFilters';
import type { Message } from '@ringcentral-integration/commons/interfaces/MessageStore.model';
import { buildAttachmentUri } from '@ringcentral-integration/commons/lib/messageHelper';
import type {
  NumberFormatter,
  WebSocketSubscription as Subscription,
} from '@ringcentral-integration/micro-auth/src/app/services';
import {
  AppFeatures,
  Auth,
  Client,
  ExtensionInfo,
} from '@ringcentral-integration/micro-auth/src/app/services';
import { ContactMatcher } from '@ringcentral-integration/micro-contacts/src/app/services';
import { Toast } from '@ringcentral-integration/micro-core/src/app/services';
import {
  CallQueueInfo,
  CallQueues,
  Grant,
} from '@ringcentral-integration/micro-phone/src/app/services';
import {
  action,
  computed,
  delegate,
  dynamic,
  fromWatchValue,
  injectable,
  optional,
  PortManager,
  RcModule,
  RouterPlugin,
  state,
  storage,
  StoragePlugin,
  takeUntilAppDestroy,
} from '@ringcentral-integration/next-core';
import { base64ToFile } from '@ringcentral-integration/utils';
import isEqual from 'lodash/isEqual';
import { findLast } from 'ramda';
import {
  concatMap,
  debounceTime,
  defer,
  distinctUntilChanged,
  EMPTY,
  filter,
  firstValueFrom,
  interval,
  map,
  mergeMap,
  merge,
  of,
  pairwise,
  share,
  skip,
  startWith,
  Subject,
  switchMap,
  take,
  takeUntil,
  tap,
  timeout,
  catchError,
  retry,
  timer,
} from 'rxjs';

import { ConversationLogger } from '../ConversationLogger';
import {
  buildConversationId,
  type CorrespondentMatch,
  type FilteredConversation,
} from '../Conversations';
import { ATTACHMENT_SIZE_LIMITATION, MessageSender } from '../MessageSender';
import type { Attachment } from '../MessageSender/MessageSender.interface';
import { SmsOptOut } from '../SmsOptOut';

import { t } from './i18n';
import type {
  ListThreadMessagesOptions,
  ListThreadNotesOptions,
  ListThreadsOptions,
  MessageThreadData,
  MessageThreadListResponse,
  MessageThreadMessageListResponse,
  MessageThreadMessageResponse,
  MessageThreadOptions,
  MessageThreadRecord,
  SendNewThreadMessagePayload,
  MessageThreadSyncData,
  SyncSuccessOptions,
  ThreadInfo,
  ThreadInfoSyncData,
  ThreadMetaData,
  ThreadNoteCreateRequest,
  ThreadNoteListResponse,
  ThreadNoteModel,
  ThreadNotesDeleteRequest,
  ThreadNoteUpdateRequest,
  ThreadsMap,
  ThreadSyncSuccessOptions,
} from './MessageThread.interface';

const DEFAULT_TTL = 5 * 60 * 1000; // 5 min
const RECORD_COUNT = 250;
const THREADS_PER_PAGE = 100;
const MESSAGES_PER_PAGE = 300;

type GroupedThreadInfo = {
  id: string;
  threads: ThreadsMap[string][];
  threadRecords: MessageThreadRecord[];
  messages: Message[];
  latestThread: ThreadsMap[string];
  unreadCount: number;
};

@injectable({
  name: 'MessageThread',
})
export class MessageThread extends RcModule {
  message$ = new Subject<Message>();
  private _incomingRecord$ = new Subject<MessageThreadRecord>();

  private manualSync$ = new Subject<void>();
  private syncDone$ = new Subject<'thread' | 'entries'>();
  private get _enable() {
    return this._messageThreadOptions?.enable ?? false;
  }

  private get _ttl() {
    return this._messageThreadOptions?.ttl ?? DEFAULT_TTL;
  }

  private get _recordCount() {
    return this._messageThreadOptions?.recordCount ?? RECORD_COUNT;
  }

  @computed
  get hasCompanySiteSupport() {
    // when have site support, also show the message thread
    return (
      this._appFeatures.hasMessageThreadSiteSupported &&
      this._messageSender.senderNumbersList.some(
        (x) => x.phoneNumber && this.isSharedSmsSenderNumber(x.phoneNumber),
      )
    );
  }

  @computed
  get hasPermission() {
    return Boolean(
      this._enable &&
      this._appFeatures.hasReadMessagesPermission &&
      this._appFeatures.hasMessageThreadsPermission &&
      (this.smsRecipients.length > 0 || this.hasCompanySiteSupport),
    );
  }

  @computed
  get uniqueNumbers() {
    return this.threadConversationsInfo.conversations
      .map((conversation) =>
        conversation.correspondents?.map(
          (correspondent) => correspondent.phoneNumber,
        ),
      )
      .flat()
      .filter(Boolean) as string[];
  }

  @computed
  get conversationLogIds() {
    const threadConversations = this.threadConversationsInfo.conversations;
    const threadLogIds = threadConversations?.length
      ? threadConversations
          .map((c) => c.conversationLogId)
          .filter((id): id is string => !!id)
      : [];
    return threadLogIds;
  }

  hasPermission$ = fromWatchValue(this, () => this.hasPermission);

  @storage
  @state
  historyLoaded = {
    threadsPageNumber: 1,
    messagesPageNumber: 1,
    threadsTotalPages: 0,
    messagesTotalPages: 0,
  };

  @state
  historyLoading = false;

  @action
  private _setLoadingHistory(loading: boolean) {
    this.historyLoading = loading;
  }

  @action
  private _setHistoryLoadedThreadsPageNumber(pageNumber: number) {
    this.historyLoaded.threadsPageNumber = pageNumber;
  }

  @action
  private _setHistoryLoadedMessagesPageNumber(pageNumber: number) {
    this.historyLoaded.messagesPageNumber = pageNumber;
  }

  @action
  private _setHistoryLoadedThreadsTotalPages(totalPages: number) {
    this.historyLoaded.threadsTotalPages = totalPages;
  }

  @action
  private _setHistoryLoadedMessagesTotalPages(totalPages: number) {
    this.historyLoaded.messagesTotalPages = totalPages;
  }

  @computed
  get smsRecipients(): CallQueueInfo[] {
    if (
      !this._appFeatures.hasMessageThreadCallQueueSupported &&
      !this._appFeatures.hasMessageThreadSiteSupported
    ) {
      return [];
    }

    return this._grant.grants.reduce((acc, grant) => {
      if (!grant.smsRecipient && !grant.callQueueSmsRecipient) {
        return acc;
      }

      const extensionType = grant.extension.type;

      if (
        extensionType === 'Department' &&
        this._appFeatures.hasMessageThreadCallQueueSupported
      ) {
        const queueInfo = this._callQueues.getQueue(grant.extension.id);
        if (queueInfo) {
          acc.push(queueInfo);
        }
      } else if (
        (extensionType === 'Site' || extensionType === 'CompanyExtension') &&
        this._appFeatures.hasMessageThreadSiteSupported
      ) {
        acc.push({
          id: grant.extension.id,
          name: grant.extension.name,
          extensionNumber: grant.extension.extensionNumber,
          extensionType,
          uri: grant.extension.uri,
        });
      }

      return acc;
    }, [] as CallQueueInfo[]);
  }

  @computed
  get smsRecipientExtensionIds(): string[] {
    return this.smsRecipients.map((queue) => queue.id);
  }

  private _getSmsSenderNumber(fromNumber: string) {
    const formattedPhoneNumber =
      this._numberFormatter?.formatNumber(fromNumber);

    return formattedPhoneNumber
      ? this._messageSender.senderNumberMap.get(formattedPhoneNumber)
      : undefined;
  }

  isSharedSmsSenderNumber(fromNumber: string) {
    const senderNumber = this._getSmsSenderNumber(fromNumber);

    if (!senderNumber) {
      return false;
    }

    const isMainCompanyGrant =
      !!senderNumber.usageType &&
      (senderNumber.usageType === 'MainCompanyNumber' ||
        senderNumber.usageType === 'CompanyNumber') &&
      // must have CompanyExtension mens able to send shared sms
      this._grant.hasCompanyExtensionGrant;

    const id = senderNumber.extension?.id;

    const isQueue = senderNumber.extension?.type === 'Department';

    return Boolean(
      // when be main company grant should have MessageThreadSiteSupported permission
      (isMainCompanyGrant && this._appFeatures.hasMessageThreadSiteSupported) ||
      // when be normal shared SMS recipient grant, should have hasMessageThreadCallQueueSupported
      (id &&
        this._grant.isSharedSmsRecipientGrant(id.toString()) &&
        (isQueue
          ? this._appFeatures.hasMessageThreadCallQueueSupported
          : this._appFeatures.hasMessageThreadSiteSupported)),
    );
  }

  isCallQueueSmsSenderNumber(fromNumber: string) {
    return Boolean(
      this.isSharedSmsSenderNumber(fromNumber) &&
      this._getSmsSenderNumber(fromNumber)?.extension?.type === 'Department',
    );
  }

  @dynamic('NumberFormatter')
  private _numberFormatter?: NumberFormatter;

  constructor(
    private _toast: Toast,
    private _auth: Auth,
    private _client: Client,
    private _appFeatures: AppFeatures,
    private _storage: StoragePlugin,
    private _router: RouterPlugin,
    private _callQueues: CallQueues,
    private _grant: Grant,
    private _messageSender: MessageSender,
    private _portManager: PortManager,
    @optional('Subscription') protected _subscription?: Subscription,
    @optional('MessageThreadOptions')
    private _messageThreadOptions?: MessageThreadOptions,
    @optional() private _smsOptOut?: SmsOptOut,
    @optional() protected _extensionInfo?: ExtensionInfo,
    @optional() protected _contactMatcher?: ContactMatcher,
    @optional() protected _conversationLogger?: ConversationLogger,
  ) {
    super();
    this._storage.enable(this);

    this._subscription?.register(this, {
      filters: [
        subscriptionFilters.messageThreadsSync,
        subscriptionFilters.messageThreadsEntriesSync,
      ],
    });

    this._contactMatcher?.addQuerySource({
      getQueriesFn: () => this.uniqueNumbers,
      readyCheckFn: () => true,
    });

    if (this._portManager.shared) {
      this._portManager.onServer(() => {
        this.initListener();
        this.listenMessageUpdate$();
      });
    } else {
      this.initListener();
      this.listenMessageUpdate$();
    }
  }

  @storage
  @state
  data: MessageThreadData = {
    threads: {},
    messages: {},
    token: null,
    entriesToken: null,
  };

  @state
  threadMetadataMap: Record<string, ThreadMetaData> = {};

  @state
  inputValueMap: Record<string, string> = {};

  @state
  attachmentMap: Record<string, Attachment[]> = {};

  private listenMessageUpdate$() {
    const data$ = fromWatchValue(this, () => this.data.threads);

    this._incomingRecord$
      .pipe(
        mergeMap((record) => {
          const threadId = record.threadId;

          return data$.pipe(
            filter((threads) => Boolean(threads[threadId]?.threadInfo)),
            take(1),
            map(() => record),
            // if the thread info is not back in 10 seconds, we just emit the message
            timeout({
              first: 10_000,
              with: () => {
                this.logger.log(
                  'the record message not able to wait the info back more than 10s, skip this record',
                  record,
                );
                return EMPTY;
              },
            }),
          );
        }),
        tap((record) => {
          this.message$.next(this.convertThreadRecordToMessage(record));
        }),
        takeUntilAppDestroy,
      )
      .subscribe();
  }

  @action
  private _setInputValue(threadId: string, value: string) {
    this.inputValueMap[threadId] = value;
  }

  @action
  private _setAttachment(threadId: string, attachment: Attachment) {
    const existedAttachments = this.attachmentMap[threadId];
    if (existedAttachments) {
      const attachments = existedAttachments.filter(
        (file) => file.name !== attachment.name,
      );
      attachments.push(attachment);
      this.attachmentMap[threadId] = attachments;
    } else {
      this.attachmentMap[threadId] = [attachment];
    }
  }

  @action
  private _removeAttachment(threadId: string, attachment: Attachment) {
    const existedAttachments = this.attachmentMap[threadId];
    if (existedAttachments) {
      this.attachmentMap[threadId] = existedAttachments.filter(
        (file) => file.name !== attachment.name,
      );
    }
  }

  private getConversationHashId(threadId: string) {
    const thread = this.getThread(threadId);
    const guestPhone = thread?.threadInfo?.guestParty?.phoneNumber;
    const ownerPhone = thread?.threadInfo?.ownerParty?.phoneNumber;
    if (!guestPhone || !ownerPhone) {
      return '';
    }
    return buildConversationId([guestPhone], ownerPhone);
  }

  @delegate('server')
  async setInputValue(threadId: string, value: string) {
    const hashId = this.getConversationHashId(threadId);
    this._setInputValue(hashId, value);
  }

  getInputValue(threadId: string) {
    const hashId = this.getConversationHashId(threadId);

    // use hash as the input to ensure the input value can use same cache between threads
    return this.inputValueMap[hashId] || '';
  }

  getAttachments(threadId: string) {
    const hashId = this.getConversationHashId(threadId);

    // use hash as the attachments cache to ensure the attachments can use same cache between threads
    return this.attachmentMap[hashId] || [];
  }

  @delegate('server')
  async addAttachments(threadId: string, attachments: Attachment[]) {
    const hashId = this.getConversationHashId(threadId);
    const existedAttachments = this.attachmentMap[hashId] || [];
    const totalAttachments = [...existedAttachments, ...attachments];

    if (totalAttachments.length > 10) {
      this._toast.danger({
        message: t('attachmentCountLimitation'),
        ttl: 5000,
      });
      return;
    }

    const size = totalAttachments.reduce((prev, curr) => prev + curr.size, 0);
    if (size > ATTACHMENT_SIZE_LIMITATION) {
      this._toast.danger({
        message: t('attachmentSizeLimitation'),
        ttl: 5000,
      });
      return;
    }

    for (const attachment of attachments) {
      this._setAttachment(hashId, attachment);
    }
  }

  @delegate('server')
  async removeAttachment(threadId: string, attachment: Attachment) {
    const hashId = this.getConversationHashId(threadId);
    this._removeAttachment(hashId, attachment);
  }

  @action
  resetInputValue(threadId: string) {
    const hashId = this.getConversationHashId(threadId);
    delete this.inputValueMap[hashId];
  }

  @action
  resetAttachments(threadId: string) {
    const hashId = this.getConversationHashId(threadId);
    delete this.attachmentMap[hashId];
  }

  @action
  resetData() {
    this.data = {
      threads: {},
      messages: {},
      token: null,
      entriesToken: null,
    };
    this.threadMetadataMap = {};
    this.inputValueMap = {};
    this.attachmentMap = {};
    this.historyLoaded = {
      threadsPageNumber: 1,
      messagesPageNumber: 1,
      threadsTotalPages: 0,
      messagesTotalPages: 0,
    };
    this.historyLoading = false;
  }

  @action
  setUnreadCount(threadId: string, count = 0) {
    this.logger.log('set unread count', { threadId, count });
    const group = this.getThreadGroup(threadId);
    group?.threads.forEach(({ threadId }) => {
      const thread = this.getThread(threadId);
      if (thread) {
        thread.unreadCount = count;
      }
    });
  }

  getThreadMetadata(threadId: string): ThreadMetaData {
    return this.threadMetadataMap[threadId] || {};
  }

  @action
  private updateThreadMetaData(threadId: string, metadata: ThreadMetaData) {
    const thread = this.getThread(threadId);
    if (thread) {
      this.threadMetadataMap[threadId] = {
        ...this.threadMetadataMap[threadId],
        ...metadata,
      };
    }
  }

  @delegate('server')
  async reopenResolvedThread(threadId: string) {
    this.updateThreadMetaData(threadId, { reopen: true });
  }

  @action
  private setThreadLoading(threadId: string, loading: boolean) {
    this.updateThreadMetaData(threadId, { loading });
  }

  @action
  private syncEntriesSuccess(
    { syncToken, records = [] }: SyncSuccessOptions,
    fromSync = true,
  ) {
    if (syncToken) {
      this.data.entriesToken = syncToken;
    }

    const needToSortThreads = new Set<ThreadInfo>();

    // Add/update messages
    records.forEach((record) => {
      if (!record.id) return;

      // Add message to its thread first to check if it's new
      const threadId = record.threadId;
      if (!threadId) return;

      if (!this.data.threads[threadId]) {
        this.data.threads[threadId] = {
          threadId,
          messages: [],
          unreadCount: 0,
        };
      }

      const thread = this.data.threads[threadId];
      const isNewMessage = !this.data.messages[record.id];

      needToSortThreads.add(thread);

      // Add message to messages map
      this.data.messages[record.id] = record;

      // Add message id to thread if not already present
      if (isNewMessage) {
        thread.messages.push(record.id);

        // if not from sync, means that is history data, don't emit to message$
        if (!fromSync) return;

        // only new message will emit to message$
        this._incomingRecord$.next(record);

        const group = this.getThreadGroup(thread.threadId);

        if (
          group &&
          // when the user is on the thread page, ignore the unread count
          this._router.currentPath.includes(
            `/conversations/${group.latestThread.threadId}`,
          )
        ) {
          return;
        }

        const currentExtensionId = this._auth.ownerId;
        // Handle different record types for unread count management
        switch (record.recordType) {
          case 'AliveMessage': {
            const threadInfo = thread.threadInfo;
            const assigneeExtensionId = threadInfo?.assignee?.extensionId;

            // Increment unreadCount if thread is not assigned or assigned to current user
            if (
              (!assigneeExtensionId ||
                assigneeExtensionId === currentExtensionId) &&
              // only non self message will increment unread count
              record.direction !== 'Outbound' &&
              record.author?.extensionId !== currentExtensionId
            ) {
              thread.unreadCount = (thread.unreadCount || 0) + 1;
            }
            break;
          }
          case 'ThreadAssignedHint':
            // when thread is assigned to other user, set unread count to 0, because the thread is not assigned to current user anymore
            if (record.assignee) {
              if (record.assignee.extensionId !== currentExtensionId) {
                thread.unreadCount = 0;
              } else if (record.initiator?.extensionId !== currentExtensionId) {
                // Self-initiated assignments must not add unread when replayed on sync.
                thread.unreadCount = (thread.unreadCount || 0) + 1;
              }
            }
            break;
          case 'ThreadResolvedHint':
            thread.unreadCount = 0;
            break;
          default:
            break;
        }
      }
    });

    // after save sync data success, sort the messages by lastModifiedTime to ensure the messages are in the correct order
    needToSortThreads.forEach((thread) => {
      thread.messages.sort(
        (a, b) =>
          this.convertTimestamp(this.data.messages[a].lastModifiedTime)! -
          this.convertTimestamp(this.data.messages[b].lastModifiedTime)!,
      );
    });
  }

  @action
  private syncThreadSuccess({
    syncToken,
    records = [],
  }: ThreadSyncSuccessOptions) {
    if (syncToken) {
      this.data.token = syncToken;
    }

    // Update thread metadata
    records.forEach((record) => {
      if (!record.id) return;

      const threadId = record.id;

      // Ensure thread exists
      if (!this.data.threads[threadId]) {
        this.data.threads[threadId] = {
          threadId,
          messages: [],
          unreadCount: 0,
        };
      }

      // Update thread info metadata
      this.data.threads[threadId].threadInfo = record;
    });
  }

  private isNotEligibleRecipient(ownerExtensionId: string | undefined) {
    const eligibleRecipientIds = this.eligibleRecipientIds;

    return (
      eligibleRecipientIds.size > 0 &&
      (!ownerExtensionId || !eligibleRecipientIds.has(ownerExtensionId))
    );
  }

  /**
   * Convert timestamp from ISO string to number
   */
  private convertTimestamp(timestamp?: string): number | undefined {
    if (!timestamp) {
      return undefined;
    }
    const date = new Date(timestamp).getTime();
    return isNaN(date) ? undefined : date;
  }

  /**
   * Get subject text based on recordType using i18n
   */
  private getSubjectByRecordType(record: MessageThreadRecord): string {
    const recordType = record.recordType;

    switch (recordType) {
      case 'AliveMessage':
        return record.text || '';
      case 'ThreadCreatedHint':
        return t('threadCreatedHint', { name: record.initiator?.name || '' });
      case 'ThreadResolvedHint': {
        // when not have initiator name, it means the thread is expired, resolved by server automatically
        if (!record.initiator?.name) {
          return t('threadExpiredHint');
        }

        return t('threadResolvedHint', { name: record.initiator.name });
      }
      case 'ThreadAssignedHint':
        if (record.assignee) {
          const isOwner = record.assignee.extensionId === this._auth.ownerId;
          return isOwner
            ? t('threadAssignedToOwnerHint')
            : t('threadAssignedHint', { name: record.assignee.name });
        } else if (record.previousAssignee) {
          return t('threadUnassignedHint');
        }
        return '';
      default:
        return '';
    }
  }

  /**
   * Convert MessageThreadRecord to Message format
   */
  private convertThreadRecordToMessage(record: MessageThreadRecord): Message {
    const creationTime = this.convertTimestamp(record.creationTime);
    const lastModifiedTime = this.convertTimestamp(record.lastModifiedTime);

    const isMessage = record.recordType === 'AliveMessage';
    const subject = this.getSubjectByRecordType(record);

    const thread = this.getThread(record.threadId);
    const threadInfo = thread?.threadInfo;
    const threadOwner = threadInfo?.owner;
    const threadAuthor = record.author;
    const direction = record.direction || 'Inbound';
    const isOutbound = direction === 'Outbound';

    // Convert attachments for message display
    const accessToken = this._auth.accessToken;
    const mmsAttachments =
      isMessage && record.attachments
        ? record.attachments.map((att) => ({
            id: parseInt(att.id, 10),
            uri: buildAttachmentUri(att.contentUri, accessToken),
            contentType: att.contentType,
            fileName: att.filename,
            size: att.size,
            width: att.width,
            height: att.height,
          }))
        : [];

    return {
      id: record.id as any,
      conversationId: record.threadId,
      type: 'Text' as const,
      // always set direction to outbound, because the thread ownerParty will be us
      direction,
      readStatus: 'Read' as const,
      creationTime,
      lastModifiedTime,
      subject,
      messageType: isMessage ? 'message' : 'info',
      messageStatus: record.messageStatus || 'Received',
      availability: record.availability || 'Alive',
      uri: '',
      attachments: [],
      mmsAttachments,
      from: {
        phoneNumber: isOutbound
          ? threadInfo?.ownerParty?.phoneNumber
          : threadInfo?.guestParty?.phoneNumber,
      },
      to: [
        {
          phoneNumber: isOutbound
            ? threadInfo?.guestParty?.phoneNumber
            : threadInfo?.ownerParty?.phoneNumber,
        },
      ],
      extensionId: '',
      priority: 'Normal',
      threadOwner,
      threadAuthor,
    } as Message;
  }

  /**
   * Convert a thread to FilteredConversation
   */
  private convertThreadToConversation(
    thread: ThreadsMap[string],
    messages: MessageThreadRecord[],
    unreadCount: number | undefined,
  ): FilteredConversation | null {
    const latestMessage = messages[messages.length - 1] as
      | MessageThreadRecord
      | undefined;

    const threadInfo = thread.threadInfo;

    // Use getNumbersFromMessage to get self and correspondents, same as ConversationsBase
    // Create a minimal Message-like object for getNumbersFromMessage
    const extensionNumber = this._extensionInfo?.extensionNumber;

    // if the latest message is a deleted hint, don't show the conversation, that means the conversation is deleted
    if (
      !latestMessage ||
      latestMessage.recordType === 'ThreadDeletedHint' ||
      !threadInfo ||
      !extensionNumber
    ) {
      return null;
    }

    // Use threadId as conversationId since threads represent shared conversations
    const conversationId = thread.threadId;
    const creationTime = this.convertTimestamp(
      latestMessage.lastModifiedTime || latestMessage.creationTime,
    );
    const lastModifiedTime = this.convertTimestamp(
      latestMessage.lastModifiedTime,
    );

    const latestTextMessage =
      latestMessage.recordType === 'AliveMessage'
        ? latestMessage
        : findLast((msg) => msg?.recordType === 'AliveMessage', messages) ||
          latestMessage;

    if (!latestMessage) return null;

    let correspondents: Array<{
      phoneNumber?: string;
      extensionNumber?: string;
    }> = [];
    let self: { phoneNumber?: string; extensionNumber?: string } | undefined =
      undefined;

    const threadOwner = threadInfo?.owner;
    const from = threadInfo.ownerParty;
    const to = threadInfo.guestParty;

    correspondents = [{ phoneNumber: to?.phoneNumber }];
    self = from;

    // Get matches using the same approach as ConversationsBase
    const contactMapping = this._contactMatcher?.dataMapping || {};
    const loggingMap = this._conversationLogger?.loggingMap || {};

    const selfNumber = self && (self.phoneNumber || self.extensionNumber);
    const selfMatches = (selfNumber && contactMapping[selfNumber]) || [];
    const correspondentMatchesList: CorrespondentMatch[][] = [];
    const correspondentMatches = correspondents.reduce((acc, curr) => {
      const phoneNumber = curr.phoneNumber || curr.extensionNumber;

      if (phoneNumber) {
        correspondentMatchesList.push(contactMapping[phoneNumber] || []);
      }

      return phoneNumber &&
        contactMapping[phoneNumber] &&
        contactMapping[phoneNumber].length
        ? acc.concat(contactMapping[phoneNumber])
        : acc;
    }, [] as CorrespondentMatch[]);

    const conversationLogId = conversationId;
    const isLogging = !!(conversationLogId && loggingMap[conversationLogId]);
    const conversationLogMapping = this._conversationLogger?.dataMapping || {};
    const conversationMatches = conversationLogMapping[conversationLogId] || [];

    // Convert attachments from latest message
    const accessToken = this._auth.accessToken;
    const mmsAttachments =
      latestTextMessage.recordType === 'AliveMessage' &&
      latestTextMessage.attachments
        ? latestTextMessage.attachments.map((att) => ({
            id: parseInt(att.id, 10),
            uri: buildAttachmentUri(att.contentUri, accessToken),
            contentType: att.contentType,
            fileName: att.filename,
            size: att.size,
            width: att.width,
            height: att.height,
          }))
        : [];

    // Build the conversation object matching FilteredConversation interface
    const conversation: FilteredConversation = {
      // Basic Message fields
      id: latestMessage.id as any,
      conversationId,
      type: 'Text' as const,
      // always set direction to outbound, because the thread ownerParty will be us
      direction: 'Outbound',
      readStatus: 'Read' as const,
      creationTime,
      lastModifiedTime,
      subject: latestTextMessage.text || '',
      messageStatus: latestMessage.messageStatus || 'Received',
      availability: latestMessage.availability || 'Alive',
      uri: '',
      attachments: [],
      from,
      to: [to],
      extensionId: '',
      priority: 'Normal',
      // FormattedConversation fields
      unreadCounts: unreadCount ?? 0,
      self,
      correspondents,
      mmsAttachments,
      conversationLogId,
      isLogging,
      correspondentMatches,
      correspondentMatchesList,
      conversationMatches,
      selfMatches,
      threadOwner,
    } as FilteredConversation;

    return conversation;
  }

  /**
   * Get threadConversations as FilteredConversation[]
   */
  @computed
  get threadConversationsInfo() {
    const map = new Map<string, FilteredConversation>();
    const threads = Array.from(this.groupedThreadsMap.values()).map((group) => {
      const conversation = this.convertThreadToConversation(
        group.latestThread,
        group.threadRecords,
        group.unreadCount,
      );
      if (conversation) {
        // set each thread to the map let the target thread can find the belong conversation
        group.threads.forEach((thread) => {
          map.set(thread.threadId, conversation);
        });
      }
      return conversation;
    });

    const conversations = threads
      .filter((con): con is FilteredConversation => con !== null)
      .sort((a, b) => {
        if (!a.lastModifiedTime || !b.lastModifiedTime) return 0;
        return b.lastModifiedTime - a.lastModifiedTime;
      });

    return {
      conversations,
      map,
    };
  }

  getThread(threadId: string): ThreadsMap[string] | undefined {
    return this.data.threads[threadId];
  }

  /**
   * Get threads grouped by phone number hash (ownerParty + guestParty)
   */
  @computed
  get groupedThreadsMap() {
    const groupsMap = new Map<string, GroupedThreadInfo>();

    Object.values(this.data.threads).forEach((thread) => {
      const threadInfo = thread.threadInfo;
      const ownerExtensionId = threadInfo?.owner?.extensionId;

      if (this.isNotEligibleRecipient(ownerExtensionId)) {
        return;
      }

      const hashId = this.getConversationHashId(thread.threadId);

      if (!hashId) {
        // Skip threads without valid phone numbers
        return;
      }

      if (!groupsMap.has(hashId)) {
        groupsMap.set(hashId, {
          id: hashId,
          threads: [],
          threadRecords: [],
          messages: [],
          latestThread: thread,
          unreadCount: 0,
        });
      }

      const item = groupsMap.get(hashId)!;
      item.threads.push(thread);

      const records = thread.messages
        .map((msgId) => this.data.messages[msgId])
        .filter((record): record is MessageThreadRecord => !!record);

      if (records.length > 0) {
        const firstRecord = records[0];

        // when this is history data, which means already resolved, add a fake ThreadCreatedHint to the beginning, if there is no ThreadCreatedHint
        if (
          threadInfo?.status === 'Resolved' &&
          firstRecord.recordType !== 'ThreadCreatedHint'
        ) {
          const startTime = new Date(
            new Date(firstRecord.lastModifiedTime).getTime() - 1,
          ).toISOString();
          // Add fake AliveMessage as anchor at the beginning
          const startAnchor: MessageThreadRecord = {
            id: `anchor-start-${thread.threadId}`,
            threadId: thread.threadId,
            recordType: 'ThreadCreatedHint',
            lastModifiedTime: startTime,
            creationTime: startTime,
            availability: 'Alive',
          };

          item.threadRecords.push(startAnchor);
        }

        item.threadRecords.push(...records);

        const lastRecord = records[records.length - 1];

        // when this is history data, which means already resolved, add a fake ThreadResolvedHint to the end, if there is no ThreadResolvedHint or ThreadDeletedHint
        if (
          threadInfo?.status === 'Resolved' &&
          lastRecord.recordType !== 'ThreadResolvedHint' &&
          lastRecord.recordType !== 'ThreadDeletedHint'
        ) {
          const endTime = new Date(
            new Date(lastRecord.lastModifiedTime).getTime() + 1,
          ).toISOString();
          // Add fake AliveMessage as anchor at the end
          const endAnchor: MessageThreadRecord = {
            id: `anchor-end-${thread.threadId}`,
            threadId: thread.threadId,
            recordType: 'ThreadResolvedHint',
            initiator:
              // when be expired, not set initiator to make that show as expired hint
              threadInfo.statusReason === 'ThreadExpired'
                ? undefined
                : {
                    extensionId: 'unknown',
                    name: t('someone'),
                  },
            lastModifiedTime: endTime,
            creationTime: endTime,
            availability: 'Alive',
          };
          item.threadRecords.push(endAnchor);
        }
      }

      const lastModifiedTime = thread.threadInfo?.lastModifiedTime;
      if (
        lastModifiedTime &&
        this.convertTimestamp(lastModifiedTime)! >
          this.convertTimestamp(
            item.latestThread.threadInfo?.lastModifiedTime!,
          )!
      ) {
        item.latestThread = thread;
      }

      item.unreadCount += thread.unreadCount ?? 0;
    });

    groupsMap.forEach((item) => {
      item.threadRecords.sort(
        (a, b) =>
          this.convertTimestamp(a.lastModifiedTime)! -
          this.convertTimestamp(b.lastModifiedTime)!,
      );

      // push the same order of threadRecords
      item.messages.push(
        ...item.threadRecords.map((record) =>
          this.convertThreadRecordToMessage(record),
        ),
      );
    });

    return groupsMap;
  }

  @computed
  get eligibleRecipientIds() {
    return new Set(this.smsRecipientExtensionIds);
  }

  // Local unread count including thread messages
  @computed
  get threadUnreadCount(): number {
    return Object.values(this.data.threads).reduce((total, thread) => {
      const ownerExtensionId = thread?.threadInfo?.owner?.extensionId;

      if (this.isNotEligibleRecipient(ownerExtensionId)) {
        return total;
      }
      return total + (thread?.unreadCount ?? 0);
    }, 0);
  }
  /**
   * Get conversation by threadId
   */
  getThreadConversation(threadId: string): FilteredConversation | undefined {
    return this.threadConversationsInfo.map.get(threadId);
  }

  /**
   * Get messages for a thread by threadId
   */
  getThreadMessages(threadId: string): Message[] {
    const thread = this.getThread(threadId);
    if (!thread) {
      return [];
    }

    const group = this.getThreadGroup(threadId);

    return group?.messages || [];
  }

  getThreadGroup(threadId: string) {
    const hashId = this.getConversationHashId(threadId);

    const groupedMessages = this.groupedThreadsMap.get(hashId);
    return groupedMessages;
  }

  getLatestThreadByParties(fromNumber: string, toNumber: string) {
    if (!fromNumber || !toNumber) {
      return undefined;
    }

    const hashId = buildConversationId([toNumber], fromNumber);
    return this.groupedThreadsMap.get(hashId)?.latestThread;
  }

  getLatestThreadIdByParties(
    fromNumber: string,
    toNumber: string,
  ): string | undefined {
    return this.getLatestThreadByParties(fromNumber, toNumber)?.threadId;
  }

  getThreadLogMessages(threadId: string): Message[] {
    const messages = this.getThreadMessages(threadId);
    if (!messages) {
      return [];
    }

    return messages?.filter(
      (message) =>
        message.conversationId === threadId &&
        message.messageType === 'message',
    );
  }
  /**
   * Check if a conversationId is a threadId
   */
  isThreadId(conversationId: string): boolean {
    return !!this.data.threads[conversationId];
  }

  get token() {
    return this.data.token;
  }

  get entriesToken() {
    return this.data.entriesToken;
  }

  private initListener() {
    const _subscription = this._subscription;
    if (!_subscription) return;

    const messageThreadSyncEvent$ = _subscription
      .fromMessage$(/\/message-threads\/sync/)
      .pipe(
        tap(() => {
          this.logger.log('thread sync event detected');
        }),
      );

    const messageThreadEntriesSyncEvent$ = _subscription
      .fromMessage$(/\/message-threads\/entries\/sync/)
      .pipe(
        tap(() => {
          this.logger.log('entries sync event detected');
        }),
      );

    const messageThreadChanges$ = merge(
      messageThreadSyncEvent$,
      messageThreadEntriesSyncEvent$,
      this.manualSync$,
      // a polling to avoid some miss server side push event
      interval(this._ttl),
    ).pipe(
      // share one interval to trigger both polling together
      share(),
      // to avoid too many sync events, because the events may trigger together in a short time, use debounce to avoid too many sync events
      debounceTime(500),
      startWith(null),
    );

    const messageThreadEvent$ = messageThreadChanges$.pipe(
      map(() => this.token),
      // use concatMap to ensure the sync api called one by one
      concatMap((token) =>
        defer(async () => {
          if (!token) {
            this.logger.log('thread info fsync start');
            await this._threadFSync();
            this.logger.log('thread info fsync done');
          } else {
            this.logger.log('thread info isync start');
            await this._threadISync();
            this.logger.log('thread info isync done');
          }
        }).pipe(
          retry({
            count: 3,
            delay: (err) => {
              this.logger.error('thread sync error, retry after 1s', err);
              // error: ApiError

              //     const errResp = error.response;
              //     let errorJson: SendErrorResponse;
              return timer(1000);
            },
          }),
          catchError((error) => {
            this.logger.error('thread sync error', error);
            return EMPTY;
          }),
        ),
      ),
      tap(() => {
        this.syncDone$.next('thread');
      }),
    );

    const messageThreadEntriesEvent$ = messageThreadChanges$.pipe(
      map(() => this.entriesToken),
      // use concatMap to ensure the sync api called one by one
      concatMap((token) =>
        defer(async () => {
          if (!token) {
            this.logger.log('entries fsync start');
            await this._entriesFSync();
            this.logger.log('entries fsync done');
          } else {
            this.logger.log('entries isync start');
            await this._entriesISync();
            this.logger.log('entries isync done');
          }
        }).pipe(
          retry({
            count: 3,
            delay: (err) => {
              this.logger.error('entries sync error, retry after 1s', err);
              return timer(1000);
            },
          }),
          catchError((error) => {
            this.logger.error('entries sync error', error);
            return EMPTY;
          }),
        ),
      ),
      tap(() => {
        this.syncDone$.next('entries');
      }),
    );

    const smsRecipientsIdChange$ = fromWatchValue(
      this,
      () => this.smsRecipients,
    ).pipe(
      map((queues) => queues.map((queue) => queue.id).join('_')),
      distinctUntilChanged(),
      // skip the first value, only trigger when change
      skip(1),
    );

    const uniqueNumbers$ = fromWatchValue(this, () => this.uniqueNumbers).pipe(
      filter((numbers) => numbers.length > 0),
      distinctUntilChanged((a, b) => isEqual(a, b)),
      tap(() => {
        this._contactMatcher?.triggerMatch();
      }),
    );

    this.rehydrated$
      .pipe(
        switchMap(() => _subscription.readyState$),
        switchMap((ready) =>
          ready
            ? this.hasPermission$.pipe(
                startWith(false),
                pairwise(),
                tap(([prev, current]) => {
                  if (prev && !current) {
                    this.logger.log(
                      'from permission become no permission, reset data',
                    );
                    this.resetData();
                  }
                }),
                map(([, current]) => current),
              )
            : EMPTY,
        ),
        switchMap((hasPermission) => {
          return hasPermission
            ? merge(
                smsRecipientsIdChange$.pipe(
                  tap((smsRecipientsIdChange) => {
                    this.logger.log(
                      'recipient ids changed, reset data to ensure the user have correct data',
                      smsRecipientsIdChange,
                    );
                    this.resetData();
                  }),
                  startWith(null),
                  switchMap(() =>
                    merge(
                      messageThreadEvent$,
                      messageThreadEntriesEvent$,
                      defer(() => this._loadInitialHistory()),
                    ),
                  ),
                  takeUntil(this._auth.beforeLogout$),
                ),
                uniqueNumbers$,
              )
            : EMPTY;
        }),
        takeUntilAppDestroy,
      )
      .subscribe();
  }

  /**
   * Load initial historical data using listThreads and listThreadMessages
   * Loads the first page (which contains the latest data) with perPage: 100
   */
  @delegate('server')
  private async _loadInitialHistory() {
    // when threadsTotalPages > 0 means already fetched the initial history, not need fetch again
    if (this.historyLoaded.threadsTotalPages > 0) {
      this.logger.log('Initial history data already fetched, skipping');
      return;
    }

    this._setLoadingHistory(true);
    try {
      this.logger.log('Loading initial history data');

      // Wait for dependent services' data to be ready before evaluating recipients filter
      const dataReadyTasks: Promise<any>[] = [];
      if (this._grant?.dataReady$) {
        dataReadyTasks.push(firstValueFrom(this._grant.dataReady$));
      }
      if (
        this._appFeatures.hasMessageThreadCallQueueSupported &&
        this._callQueues?.dataReady$
      ) {
        dataReadyTasks.push(firstValueFrom(this._callQueues.dataReady$));
      }

      if (dataReadyTasks.length > 0) {
        await Promise.all(dataReadyTasks);
      }

      const ownerExtensionIds = this.smsRecipientExtensionIds;
      if (ownerExtensionIds.length === 0) {
        this.logger.log('No sms recipients found, skipping history load');
        return;
      }

      // Load the first page of threads; paging info includes totalPages directly
      const firstThreadPage = await this.listThreads({
        perPage: THREADS_PER_PAGE,
        pageNumber: 1,
        ownerExtensionIds,
      });

      const totalThreadPages = firstThreadPage.paging.totalPages || 0;

      if (
        totalThreadPages === 0 ||
        firstThreadPage.paging.totalElements === 0
      ) {
        this.logger.log('No threads found, skipping history load');
        return;
      }

      this._setHistoryLoadedThreadsPageNumber(1);
      this._setHistoryLoadedThreadsTotalPages(totalThreadPages);

      this.logger.log(
        `Loaded ${firstThreadPage.records.length} threads from page 1 (total pages: ${totalThreadPages})`,
      );

      // Load the first page of messages; paging info includes totalPages directly
      const firstMessagePage = await this.listThreadMessages({
        perPage: MESSAGES_PER_PAGE,
        pageNumber: 1,
        availability: ['Alive'],
        threadStatus: 'Resolved',
        ownerExtensionIds,
      });

      const totalMessagePages = firstMessagePage.paging.totalPages || 0;

      if (
        totalMessagePages === 0 ||
        firstMessagePage.paging.totalElements === 0
      ) {
        this.logger.log('No messages found, skipping message load');
        return;
      }

      this._setHistoryLoadedMessagesPageNumber(1);
      this._setHistoryLoadedMessagesTotalPages(totalMessagePages);

      this.logger.log(
        `Loaded ${firstMessagePage.records.length} messages from page 1 (total pages: ${totalMessagePages})`,
      );
      this.logger.log('Initial history data loaded successfully');
    } catch (error: any) {
      this.logger.error('Failed to load initial history', error);
      // Don't throw - allow app to continue with sync mechanism
    } finally {
      this._setLoadingHistory(false);
    }
  }

  @delegate('server')
  private async _entriesFSync() {
    try {
      const params = new URLSearchParams();
      params.append('syncType', 'FSync');
      params.append('recordCount', this._recordCount.toString());
      params.append('messageType', 'SMS');
      params.append('scope', 'Accessible');

      const queryString = params.toString();
      const res = await this._client.service
        .platform()
        .get(
          `/restapi/v1.0/account/~/message-threads/entries/sync?${queryString}`,
        );

      const data: MessageThreadSyncData = await res.json();

      this.syncEntriesSuccess({
        records: data.records,
        syncToken: data.syncInfo?.syncToken,
      });
    } catch (error: any) {
      this.logger.error('_entriesFSync error', error);
      throw error;
    }
  }

  @delegate('server')
  private async _entriesISync() {
    try {
      const params = new URLSearchParams();
      params.append('syncType', 'ISync');
      params.append('syncToken', this.entriesToken!);

      const queryString = params.toString();
      const res = await this._client.service
        .platform()
        .get(
          `/restapi/v1.0/account/~/message-threads/entries/sync?${queryString}`,
        );

      const data: MessageThreadSyncData = await res.json();

      this.syncEntriesSuccess({
        records: data.records,
        syncToken: data.syncInfo?.syncToken,
      });
    } catch (error: any) {
      this.logger.error('_entriesISync error', error);

      try {
        if (error.response?.status === 400) {
          const errorData = await error.response.clone().json();
          const errorCode = errorData.errors?.[0]?.errorCode;
          switch (errorCode) {
            case 'MSG-411':
            case 'CMN-101':
              this.logger.error(`entriesISync ${errorCode} error`, errorData);
              await this._entriesFSync();
              break;
            default:
              break;
          }
        }
      } catch (error) {
        this.logger.error('full sync error', error);
      }

      throw error;
    }
  }

  @delegate('server')
  private async _threadFSync() {
    try {
      const params = new URLSearchParams();
      params.append('syncType', 'FSync');
      params.append('recordCount', this._recordCount.toString());

      const queryString = params.toString();
      const res = await this._client.service
        .platform()
        .get(`/restapi/v1.0/account/~/message-threads/sync?${queryString}`);

      const data: ThreadInfoSyncData = await res.json();

      this.syncThreadSuccess({
        records: data.records,
        syncToken: data.syncInfo?.syncToken,
      });
    } catch (error: any) {
      this.logger.error('_threadFSync error', error);
      throw error;
    }
  }

  @delegate('server')
  private async _threadISync() {
    try {
      const params = new URLSearchParams();
      params.append('syncType', 'ISync');
      params.append('syncToken', this.token!);

      const queryString = params.toString();
      const res = await this._client.service
        .platform()
        .get(`/restapi/v1.0/account/~/message-threads/sync?${queryString}`);

      const data: ThreadInfoSyncData = await res.json();

      this.syncThreadSuccess({
        records: data.records,
        syncToken: data.syncInfo?.syncToken,
      });
    } catch (error: any) {
      this.logger.error('_threadISync error', error);

      try {
        if (error.response?.status === 400) {
          const errorData = await error.response.clone().json();
          const errorCode = errorData.errors?.[0]?.errorCode;

          switch (errorCode) {
            case 'MSG-411':
            case 'CMN-101':
              this.logger.error(`threadISync ${errorCode} error`, errorData);
              await this._threadFSync();
              break;
            default:
              this.logger.error('threadISync non expect', error);

              break;
          }
        }
      } catch (error) {
        // ignore error
      }

      throw error;
    }
  }

  /**
   * Resolve a thread (set status to Resolved)
   */
  @delegate('server')
  async resolveThread(threadId: string) {
    this.setThreadLoading(threadId, true);
    try {
      const res = await this._client.service
        .platform()
        .post(`/restapi/v1.0/account/~/message-threads/${threadId}/resolve`);

      // Trigger sync to update thread status
      await this.emitUpdateAndWaitSyncDone();
      return await res.json();
    } catch (error: any) {
      this.logger.error('resolveThread error', error);
      throw error;
    } finally {
      this.setThreadLoading(threadId, false);
    }
  }

  /**
   * Assign or unassign a thread
   */
  @delegate('server')
  async assignThread(threadId: string, assigneeExtensionId: string | null) {
    this.setThreadLoading(threadId, true);
    try {
      const body = {
        assignee: assigneeExtensionId
          ? { extensionId: assigneeExtensionId }
          : null,
      };
      const res = await this._client.service
        .platform()
        .post(
          `/restapi/v1.0/account/~/message-threads/${threadId}/assign`,
          body,
        );

      // Trigger sync to update thread assignment
      await this.emitUpdateAndWaitSyncDone();
      return await res.json();
    } catch (error: any) {
      this.logger.error('assignThread error', error);
      throw error;
    } finally {
      this.setThreadLoading(threadId, false);
    }
  }

  /**
   * Unassign a thread (set assignee to null)
   */
  async unassignThread(threadId: string) {
    return this.assignThread(threadId, null);
  }

  /**
   * List message threads
   */
  @delegate('server')
  async listThreads(
    options: ListThreadsOptions = {},
    saveSync: boolean = true,
  ): Promise<MessageThreadListResponse> {
    try {
      const params = new URLSearchParams();

      if (options.threadStatus) {
        params.append('threadStatus', options.threadStatus);
      }

      if (options.ownerExtensionIds?.length) {
        options.ownerExtensionIds.forEach((id) => {
          params.append('ownerExtensionIds', id);
        });
      }

      if (options.ownerPhoneNumber) {
        params.append('ownerPhoneNumber', options.ownerPhoneNumber);
      }

      if (options.guestPhoneNumber) {
        params.append('guestPhoneNumber', options.guestPhoneNumber);
      }

      if (options.availability?.length) {
        options.availability.forEach((avail) => {
          params.append('availability', avail);
        });
      }

      if (options.perPage) {
        params.append('perPage', options.perPage.toString());
      }

      if (options.pageNumber) {
        params.append('pageNumber', options.pageNumber.toString());
      }

      const queryString = params.toString();

      const res = await this._client.service
        .platform()
        .get(
          `/restapi/v1.0/account/~/message-threads${
            queryString ? `?${queryString}` : ''
          }`,
        );

      const data: MessageThreadListResponse = await res.json();

      if (saveSync) {
        this.syncThreadSuccess({
          records: data.records,
        });
      }
      return data;
    } catch (error: any) {
      this.logger.error('listThreads error', error);
      throw error;
    }
  }

  /**
   * List messages across one or more threads
   */
  @delegate('server')
  async listThreadMessages(
    options: ListThreadMessagesOptions = {},
    saveSync: boolean = true,
  ): Promise<MessageThreadMessageListResponse> {
    try {
      const params = new URLSearchParams();

      if (options.threadStatus) {
        params.append('threadStatus', options.threadStatus);
      }

      if (options.ownerExtensionIds?.length) {
        options.ownerExtensionIds.forEach((id) => {
          params.append('ownerExtensionIds', id);
        });
      }

      if (options.availability?.length) {
        options.availability.forEach((avail) => {
          params.append('availability', avail);
        });
      }

      if (options.messageIds?.length) {
        options.messageIds.forEach((id) => {
          params.append('messageIds', id);
        });
      }

      if (options.perPage) {
        params.append('perPage', options.perPage.toString());
      }

      if (options.pageNumber) {
        params.append('pageNumber', options.pageNumber.toString());
      }

      const queryString = params.toString();

      const res = await this._client.service
        .platform()
        .get(
          `/restapi/v1.0/account/~/message-threads/messages${
            queryString ? `?${queryString}` : ''
          }`,
        );

      const data: MessageThreadMessageListResponse = await res.json();

      if (saveSync) {
        const notExistThreadDataIds = new Set<string>();

        // Add recordType to records since API response doesn't include it
        const recordsWithType: MessageThreadRecord[] = data.records.map(
          (record) => {
            // when found some record belong thread is not exist, accumulate them and sync later
            const thread = this.getThread(record.threadId);

            if (!thread) {
              notExistThreadDataIds.add(record.threadId);
            }

            return {
              ...record,
              recordType: 'AliveMessage' as const,
            };
          },
        );

        if (notExistThreadDataIds.size > 0) {
          // Keep fetching until all notExistThreadDataIds are found or no more data available
          while (notExistThreadDataIds.size > 0) {
            const currentPage = this.historyLoaded.threadsPageNumber;
            const totalPages = this.historyLoaded.threadsTotalPages;

            // Check if there's more data to fetch
            if (totalPages > 0 && currentPage >= totalPages) {
              this.logger.warn(
                `Cannot find ${notExistThreadDataIds.size} thread(s) after fetching all available pages`,
              );
              break;
            }

            // Increment page number and fetch
            const nextPage = currentPage + 1;

            const response = await this.listThreads({
              perPage: THREADS_PER_PAGE,
              pageNumber: nextPage,
              ...(options.ownerExtensionIds?.length
                ? { ownerExtensionIds: options.ownerExtensionIds }
                : {}),
            });

            this._setHistoryLoadedThreadsPageNumber(nextPage);

            // Update total pages if available
            if (response.paging.totalPages) {
              this._setHistoryLoadedThreadsTotalPages(
                response.paging.totalPages,
              );
            }

            // Check which thread IDs now exist and remove them from notExistThreadDataIds
            for (const threadId of Array.from(notExistThreadDataIds)) {
              if (this.getThread(threadId)) {
                notExistThreadDataIds.delete(threadId);
              }
            }
          }
        }

        this.syncEntriesSuccess(
          {
            records: recordsWithType,
          },
          false,
        );
      }
      return data;
    } catch (error: any) {
      this.logger.error('listThreadMessages error', error);
      throw error;
    }
  }

  @delegate('server')
  async loadMoreMessages() {
    if (this.historyLoading) {
      this.logger.log('Already loading history, skipping');
      return;
    }

    this.logger.log('load more messages');

    try {
      const currentPage = this.historyLoaded.messagesPageNumber;
      const totalPages = this.historyLoaded.messagesTotalPages;

      // Check if there are more pages to load
      if (totalPages > 0 && currentPage >= totalPages) {
        this.logger.log('No more messages needed to load');
        return;
      }

      this._setLoadingHistory(true);

      const nextPage = currentPage + 1;
      const ownerExtensionIds = this.smsRecipientExtensionIds;

      const response = await this.listThreadMessages({
        perPage: MESSAGES_PER_PAGE,
        pageNumber: nextPage,
        ...(ownerExtensionIds.length > 0 ? { ownerExtensionIds } : {}),
      });
      this._setHistoryLoadedMessagesPageNumber(nextPage);

      // Update total pages if available
      if (response.paging.totalPages) {
        this._setHistoryLoadedMessagesTotalPages(response.paging.totalPages);
      }
    } finally {
      this._setLoadingHistory(false);
    }
  }

  /**
   * List notes across one or more threads
   */
  @delegate('server')
  async listThreadNotes(
    options: ListThreadNotesOptions = {},
  ): Promise<ThreadNoteListResponse> {
    try {
      const params = new URLSearchParams();

      if (options.ownerExtensionIds?.length) {
        options.ownerExtensionIds.forEach((id) => {
          params.append('ownerExtensionIds', id);
        });
      }

      if (options.availability?.length) {
        options.availability.forEach((avail) => {
          params.append('availability', avail);
        });
      }

      if (options.threadIds?.length) {
        options.threadIds.forEach((id) => {
          params.append('threadIds', id);
        });
      }

      if (options.noteIds?.length) {
        options.noteIds.forEach((id) => {
          params.append('noteIds', id);
        });
      }

      if (options.perPage) {
        params.append('perPage', options.perPage.toString());
      }

      if (options.pageNumber) {
        params.append('pageNumber', options.pageNumber.toString());
      }

      const queryString = params.toString();

      const res = await this._client.service
        .platform()
        .get(
          `/restapi/v1.0/account/~/message-threads/notes${
            queryString ? `?${queryString}` : ''
          }`,
        );

      const data: ThreadNoteListResponse = await res.json();
      return data;
    } catch (error: any) {
      this.logger.error('listThreadNotes error', error);
      throw error;
    }
  }

  /**
   * Create a new note in a thread
   */
  @delegate('server')
  async createThreadNote(
    request: ThreadNoteCreateRequest,
  ): Promise<ThreadNoteModel> {
    try {
      const res = await this._client.service
        .platform()
        .post(`/restapi/v1.0/account/~/message-threads/notes`, request);

      const data: ThreadNoteModel = await res.json();
      return data;
    } catch (error: any) {
      this.logger.error('createThreadNote error', error);
      throw error;
    }
  }

  /**
   * Update a note
   */
  @delegate('server')
  async updateThreadNote(
    noteId: string,
    request: ThreadNoteUpdateRequest,
  ): Promise<ThreadNoteModel> {
    try {
      const res = await this._client.service
        .platform()
        .patch(
          `/restapi/v1.0/account/~/message-threads/notes/${noteId}`,
          request,
        );

      const data: ThreadNoteModel = await res.json();
      return data;
    } catch (error: any) {
      this.logger.error('updateThreadNote error', error);
      throw error;
    }
  }

  /**
   * Delete thread notes
   */
  @delegate('server')
  async deleteThreadNotes(request: ThreadNotesDeleteRequest): Promise<void> {
    try {
      await this._client.service
        .platform()
        .delete(`/restapi/v1.0/account/~/message-threads/notes`, request);

      // DELETE returns 204 No Content, so no JSON to parse
    } catch (error: any) {
      this.logger.error('deleteThreadNotes error', error);
      throw error;
    }
  }

  /**
   * Send a new message thread with explicit from/to parties.
   */
  @delegate('server')
  async sendNewThreadMessage({
    fromNumber,
    toNumbers,
    text,
    attachments = [],
  }: SendNewThreadMessagePayload) {
    await this._messageSender.uniqueManager.dismissAll();

    if (!this._messageSender.validateContent(text, attachments, false)) {
      return;
    }

    // find does there have exist thread between fromNumber and toNumbers, if yes, send message in that thread, otherwise create a new thread
    const existingThread = this.getLatestThreadByParties(
      fromNumber,
      toNumbers[0],
    );
    const isOpen = existingThread?.threadInfo?.status === 'Open';
    const existingThreadId = existingThread?.threadId;
    const threadId = isOpen && existingThreadId ? existingThreadId : null;
    const currentUserId = this._auth.ownerId;

    // when thread exist and be open, assign to me then send message in that thread, otherwise backend api will throw error
    if (
      threadId &&
      currentUserId &&
      existingThread?.threadInfo?.assignee?.extensionId !== this._auth.ownerId
    ) {
      await this.assignThread(threadId, currentUserId);
    }

    return this._sendThreadMessage({
      threadId,
      text,
      from: { phoneNumber: fromNumber },
      to: toNumbers.map((phoneNumber) => ({ phoneNumber })),
      attachments,
    });
  }

  /**
   * Send a message in a thread
   */
  @delegate('server')
  async sendThreadMessage(
    threadId: string,
    text: string,
    newThread: boolean = false,
    attachments: Attachment[] = [],
  ) {
    await this._messageSender.uniqueManager.dismissAll();

    try {
      const thread = this.getThread(threadId);
      const threadInfo = thread?.threadInfo;
      if (
        !threadInfo?.ownerParty?.phoneNumber ||
        !threadInfo.guestParty?.phoneNumber
      ) {
        throw new Error('Cannot get thread info');
      }

      const from = { phoneNumber: threadInfo.ownerParty.phoneNumber };
      const to = [{ phoneNumber: threadInfo.guestParty.phoneNumber }];

      const messageText =
        this._smsOptOut?.attachOptOutHint(threadId, text) ?? text;

      if (
        !this._messageSender.validateContent(messageText, attachments, false)
      ) {
        return;
      }

      const response = await this._sendThreadMessage({
        threadId: newThread ? null : threadId,
        text: messageText,
        from,
        to,
        attachments,
      });

      // when be new thread, revert the reopen state to false
      if (newThread) {
        this.showAssignedToYouToast();
        this.updateThreadMetaData(threadId, { reopen: false });
      }

      this.resetInputValue(threadId);
      this.resetAttachments(threadId);
      this._smsOptOut?.resetOptOut(threadId);

      return response;
    } catch (error) {
      this.logger.error('sendThreadMessage error', error);

      await this._messageSender._onSendError(error as any);
    }
  }

  private async _sendThreadMessage({
    threadId,
    text,
    from,
    to,
    attachments = [],
  }: {
    threadId: string | null;
    text: string;
    from: { phoneNumber: string };
    to: Array<{ phoneNumber: string }>;
    attachments?: Attachment[];
  }) {
    if (threadId) {
      this.setThreadLoading(threadId, true);
    }
    try {
      const body = threadId
        ? {
            threadId,
            from,
            to,
            text,
          }
        : {
            from,
            to,
            text,
          };
      const endpoint = `/restapi/v1.0/account/~/message-threads/messages`;

      const response =
        attachments.length > 0
          ? await this._client.multipart.post(endpoint, {
              fields: {
                metadata: body,
              },
              files: {
                attachments: attachments.map((attachment) =>
                  attachment.base64Url
                    ? base64ToFile(attachment.base64Url, attachment.name)
                    : attachment.file,
                ),
              },
            })
          : await this._client.service.platform().post(endpoint, body);

      await this.emitUpdateAndWaitSyncDone();

      if (attachments.length > 0) {
        return response as MessageThreadMessageResponse;
      }

      const httpResponse = response as Response;
      return (await httpResponse.json()) as MessageThreadMessageResponse;
    } catch (error: any) {
      this.logger.error('sendThreadMessage error', error);
      throw error;
    } finally {
      if (threadId) {
        this.setThreadLoading(threadId, false);
      }
    }
  }

  private emitUpdateAndWaitSyncDone() {
    this.manualSync$.next();

    return Promise.all([
      this.waitSyncDone('thread'),
      this.waitSyncDone('entries'),
    ]);
  }

  private async waitSyncDone(type: 'thread' | 'entries') {
    await firstValueFrom(
      this.syncDone$.pipe(
        filter((done) => done === type),
        timeout({
          each: 10_000,
          with: () => {
            this.logger.error(
              `wait ${type} sync done timeout after 10 seconds`,
            );
            return of(false);
          },
        }),
      ),
    );
  }

  showAssignedToYouToast() {
    this._toast.success({ message: t('assignedToYouTooltip') });
  }
}
