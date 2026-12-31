import { fireEvent, render } from '@testing-library/react';
import React from 'react';
import { vi } from 'vitest';

import { QueueConversationsView } from '../../src/app/views/ConversationsViewSpring/QueueConversations.view';

vi.mock('@ringcentral-integration/micro-phone/src/app/hooks', () => ({
  useContactRenderInfoFromConversation: vi.fn(() => ({
    formattedPhoneNumber: '(555) 000-2222',
  })),
}));

vi.mock('@ringcentral-integration/next-core', async () => {
  const actual = await vi.importActual<
    typeof import('@ringcentral-integration/next-core')
  >('@ringcentral-integration/next-core');
  return {
    ...actual,
    useConnector: (selector: () => unknown) => selector(),
  };
});

vi.mock(
  '../../src/app/views/ConversationsViewSpring/QueueConversationsPage/QueueConversationsFilter',
  () => ({
    QueueConversationsFilter: ({
      onCallQueuesChange,
      onFilterChange,
      onReset,
      onSearchInputChange,
      selectedCallQueueIds,
    }: any) => (
      <div
        data-sign="queueFilter"
        data-selected={selectedCallQueueIds.join(',')}
      >
        <button
          data-sign="changeSearch"
          onClick={() => onSearchInputChange('updated')}
        />
        <button
          data-sign="changeFilter"
          onClick={() => onFilterChange('Unread')}
        />
        <button
          data-sign="changeQueues"
          onClick={() => onCallQueuesChange(['q2'])}
        />
        <button data-sign="resetFilter" onClick={onReset} />
      </div>
    ),
  }),
);

vi.mock(
  '../../src/app/views/ConversationsViewSpring/ConversationsPage/ConversationsList',
  () => ({
    ConversationsList: ({
      conversations,
      notFoundMessage,
      onEndReached,
      readStatusFilter,
      setLastPosition,
      showLogPopover,
      useConversationItemInfo,
    }: any) => {
      const info = conversations[0]
        ? useConversationItemInfo(conversations[0])
        : undefined;
      return (
        <div
          data-sign="mockQueueList"
          data-count={conversations.length}
          data-not-found={notFoundMessage}
          data-queue-name={info?.queueName}
          data-read-filter={readStatusFilter}
          data-show-log-popover={showLogPopover}
        >
          <button data-sign="loadNext" onClick={onEndReached} />
          <button
            data-sign="savePosition"
            onClick={() => setLastPosition('queue', { ranges: [] })}
          />
        </div>
      );
    },
  }),
);

const createQueueConversationsView = ({
  hasPermission = true,
  searchInput = 'missing',
}: {
  hasPermission?: boolean;
  searchInput?: string;
} = {}) => {
  const conversation = {
    id: 'conversation-1',
    conversationId: 'conversation-1',
    owner: {
      name: 'Owner Queue',
    },
  };
  const queueConversations = {
    smsRecipientCallQueues: [{ id: 'q1', name: 'Sales' }],
    hasPermission,
    pagingConversations: [conversation],
    filter: 'Unread',
    loadingOldConversations: false,
    searchInput,
    selectedCallQueueIds: ['q1'],
    ready: true,
    getConversationQueue: vi.fn(() => ({ name: 'Resolved Queue' })),
    loadNextPage: vi.fn().mockResolvedValue(undefined),
    updateCallQueueSearchForm: vi.fn().mockResolvedValue(undefined),
    updateFilter: vi.fn().mockResolvedValue(undefined),
    updateSelectedCallQueueIds: vi.fn().mockResolvedValue(undefined),
  };
  const view = new QueueConversationsView(queueConversations as any);
  const useConversationItemInfo = vi.fn(() => ({
    actions: ['action'],
    extensionId: 'extension-1',
    info: { name: 'Customer' },
    threadInfo: { id: 'thread-1' },
  }));

  return {
    queueConversations,
    useConversationItemInfo,
    view,
  };
};

describe('QueueConversationsView', () => {
  it('renders queue conversations and delegates list/filter actions', () => {
    const { queueConversations, useConversationItemInfo, view } =
      createQueueConversationsView();
    const Component = view.component.bind(view);

    render(
      <Component
        createNewEntityTooltip="create"
        showLogPopover
        useConversationItemInfo={useConversationItemInfo}
      />,
    );

    const list = document.querySelector(
      '[data-sign="mockQueueList"]',
    ) as HTMLElement;
    expect(list).toHaveAttribute('data-count', '1');
    expect(list).toHaveAttribute('data-not-found', 'No search results found');
    expect(list).toHaveAttribute('data-queue-name', 'Resolved Queue');
    expect(list).toHaveAttribute('data-read-filter', 'Unread');
    expect(list).toHaveAttribute('data-show-log-popover', 'true');

    fireEvent.click(
      document.querySelector('[data-sign="changeSearch"]') as HTMLButtonElement,
    );
    fireEvent.click(
      document.querySelector('[data-sign="changeFilter"]') as HTMLButtonElement,
    );
    fireEvent.click(
      document.querySelector('[data-sign="changeQueues"]') as HTMLButtonElement,
    );
    fireEvent.click(
      document.querySelector('[data-sign="resetFilter"]') as HTMLButtonElement,
    );
    fireEvent.click(
      document.querySelector('[data-sign="loadNext"]') as HTMLButtonElement,
    );

    expect(
      queueConversations.updateCallQueueSearchForm,
    ).toHaveBeenNthCalledWith(1, {
      searchInput: 'updated',
    });
    expect(queueConversations.updateFilter).toHaveBeenCalledWith('Unread');
    expect(queueConversations.updateSelectedCallQueueIds).toHaveBeenCalledWith([
      'q2',
    ]);
    expect(
      queueConversations.updateCallQueueSearchForm,
    ).toHaveBeenNthCalledWith(2, 'reset');
    expect(queueConversations.loadNextPage).toHaveBeenCalledTimes(1);
  });

  it('hides conversations without permission and omits empty-search messaging', () => {
    const { view } = createQueueConversationsView({
      hasPermission: false,
      searchInput: '',
    });
    const Component = view.component.bind(view);

    render(<Component />);

    const list = document.querySelector(
      '[data-sign="mockQueueList"]',
    ) as HTMLElement;
    expect(list).toHaveAttribute('data-count', '0');
    expect(list).not.toHaveAttribute('data-not-found');
    expect(list).toHaveAttribute('data-read-filter', 'Unread');
  });
});
