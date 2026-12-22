import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { VirtuosoMockContext } from 'react-virtuoso';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { UserPhoneNumberInfo } from '../../services/CallerId/CallerId.interface';

import { matchesCallerIdQuery, MyCallerIdDropdown } from './MyCallerIdDropdown';

const { scrollIntoViewMock } = vi.hoisted(() => ({
  scrollIntoViewMock: vi.fn(),
}));

vi.unmock('react-virtuoso');

vi.mock('@ringcentral/spring-ui', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@ringcentral/spring-ui')>();
  const ActualVirtualizedList = actual.VirtualizedList;
  return {
    ...actual,
    VirtualizedList: (
      props: React.ComponentProps<typeof ActualVirtualizedList>,
    ) => {
      const { virtuosoActions, ...rest } = props;
      const wrappedActions = React.useCallback(
        (handle: any) => {
          const proxiedHandle = handle
            ? { ...handle, scrollIntoView: scrollIntoViewMock }
            : null;
          if (typeof virtuosoActions === 'function') {
            virtuosoActions(proxiedHandle);
          } else if (virtuosoActions && 'current' in virtuosoActions) {
            (virtuosoActions as React.MutableRefObject<any>).current =
              proxiedHandle;
          }
        },
        [virtuosoActions],
      );
      return (
        <VirtuosoMockContext.Provider
          value={{ viewportHeight: 400, itemHeight: 40 }}
        >
          <ActualVirtualizedList {...rest} virtuosoActions={wrappedActions} />
        </VirtuosoMockContext.Provider>
      );
    },
  };
});

vi.mock('@ringcentral-integration/micro-core/src/app/hooks', () => {
  const translations: Record<string, string> = {
    myCallerId: 'My caller ID',
    Blocked: 'Blocked',
    DirectNumber: 'Direct number',
    MainCompanyNumber: 'Main company number',
    CompanyNumber: 'Company number',
    search: 'Search',
    noMatchingCallerIds: 'No matching caller IDs',
  };
  return {
    useLocale: () => ({
      t: (key: string) => translations[key] ?? key,
    }),
  };
});

vi.mock('@ringcentral-integration/micro-auth/src/app/components', () => {
  const formatMock = (phoneNumber: string) => {
    if (phoneNumber === '+16505550101') return '(650) 555-0101';
    if (phoneNumber === '+12057230003') return '(205) 723-0003';
    if (phoneNumber === '+13032610399') return '(303) 261-0399';
    return phoneNumber;
  };
  return {
    useFormattedPhoneNumberFn: () => formatMock,
    FormattedPhoneNumber: ({ phoneNumber }: { phoneNumber: string }) => (
      <span>{formatMock(phoneNumber)}</span>
    ),
  };
});

const mockOptions: UserPhoneNumberInfo[] = [
  {
    phoneNumber: '+16505550101',
    usageType: 'DirectNumber',
    label: 'Alice Support',
  },
  {
    phoneNumber: '+12057230003',
    usageType: 'MainCompanyNumber',
    label: 'Billing Desk',
  },
  {
    phoneNumber: '+13032610399',
    usageType: 'CompanyNumber',
  },
];

const renderDropdown = (
  props?: Partial<React.ComponentProps<typeof MyCallerIdDropdown>>,
) =>
  render(
    <MyCallerIdDropdown
      showAnonymous
      value="+16505550101"
      options={mockOptions}
      onChange={vi.fn()}
      {...props}
    />,
  );

describe('matchesCallerIdQuery', () => {
  const item = {
    option: mockOptions[0],
    isAnonymousCaller: false,
    primaryText: 'Alice Support',
    formattedPhoneNumber: '(650) 555-0101',
    phoneDigits: '16505550101',
  };

  it('accepts blank queries and matches labels case-insensitively', () => {
    expect(matchesCallerIdQuery(item, '   ')).toBe(true);
    expect(matchesCallerIdQuery(item, 'alice')).toBe(true);
    expect(matchesCallerIdQuery(item, 'SUPPORT')).toBe(true);
    expect(matchesCallerIdQuery(item, 'billing')).toBe(false);
  });

  it('matches by raw, formatted, or digits-only phone number', () => {
    expect(matchesCallerIdQuery(item, '+1650')).toBe(true);
    expect(matchesCallerIdQuery(item, '(650) 555')).toBe(true);
    expect(matchesCallerIdQuery(item, '6505550101')).toBe(true);
    expect(matchesCallerIdQuery(item, '650-555')).toBe(true);
  });

  it('matches Blocked option by label only', () => {
    const blockedItem = {
      option: { phoneNumber: 'anonymous' },
      isAnonymousCaller: true,
      primaryText: 'Blocked',
      formattedPhoneNumber: '',
      phoneDigits: '',
    };
    expect(matchesCallerIdQuery(blockedItem, 'block')).toBe(true);
    expect(matchesCallerIdQuery(blockedItem, '650')).toBe(false);
  });

  it('does not match a caller ID without a label or phone number', () => {
    const incomplete = {
      option: {},
      isAnonymousCaller: false,
      formattedPhoneNumber: '',
      phoneDigits: '',
    };
    expect(matchesCallerIdQuery(incomplete, '123')).toBe(false);
    expect(matchesCallerIdQuery(incomplete, 'unknown')).toBe(false);
  });
});

describe('MyCallerIdDropdown', () => {
  beforeEach(() => {
    scrollIntoViewMock.mockClear();
  });

  it('keeps keyboard navigation inactive when there are no caller IDs', () => {
    const onChange = vi.fn();
    renderDropdown({
      options: [],
      showAnonymous: false,
      value: null,
      onChange,
    });
    const trigger = screen.getByTestId('callFrom');
    fireEvent.click(trigger);
    const input = screen.getByTestId('callerIdSearchInput');
    expect(screen.getByTestId('callerIdNoResults')).toBeInTheDocument();
    expect(input).not.toHaveAttribute('aria-activedescendant');

    fireEvent.change(input, { target: { value: '123' } });
    for (const key of ['ArrowDown', 'ArrowUp', 'Home', 'End', 'Enter']) {
      fireEvent.keyDown(input, { key });
    }
    expect(onChange).not.toHaveBeenCalled();
    expect(scrollIntoViewMock).not.toHaveBeenCalled();
    expect(input).not.toHaveAttribute('aria-activedescendant');

    fireEvent.click(screen.getByRole('button', { name: 'clear' }));
    expect(input).toHaveValue('');
    expect(input).not.toHaveAttribute('aria-activedescendant');
    expect(screen.getByTestId('callerIdNoResults')).toBeInTheDocument();
  });

  it('wraps keyboard navigation from the final caller ID to the first', () => {
    const onChange = vi.fn();
    renderDropdown({ onChange });
    fireEvent.click(screen.getByTestId('callFrom'));
    const input = screen.getByTestId('callerIdSearchInput');

    fireEvent.keyDown(input, { key: 'End' });
    expect(input).toHaveAttribute(
      'aria-activedescendant',
      'caller-id-option-3',
    );
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(input).toHaveAttribute(
      'aria-activedescendant',
      'caller-id-option-0',
    );
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onChange).toHaveBeenCalledExactlyOnceWith('+16505550101');
  });

  it('closes and restores focus after selection when callbacks are omitted', () => {
    renderDropdown({ onChange: undefined, onOpenChange: undefined });
    const trigger = screen.getByTestId('callFrom');
    fireEvent.click(trigger);
    fireEvent.keyDown(screen.getByTestId('callerIdSearchInput'), {
      key: 'Enter',
    });
    expect(trigger).toHaveFocus();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
  });

  it('opens from the keyboard and closes when it becomes disabled', async () => {
    const onOpenChange = vi.fn();
    const onChange = vi.fn();
    const { rerender } = renderDropdown({
      value: '+15550001',
      onOpenChange,
      onChange,
    });
    const trigger = screen.getByTestId('callFrom');
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });

    const input = await screen.findByTestId('callerIdSearchInput');
    expect(input).toHaveAttribute(
      'aria-activedescendant',
      'caller-id-option-0',
    );
    expect(onOpenChange).toHaveBeenLastCalledWith(true);

    rerender(
      <MyCallerIdDropdown
        disabled
        showAnonymous
        value="+15550001"
        options={mockOptions}
        onOpenChange={onOpenChange}
        onChange={onChange}
      />,
    );

    await waitFor(() => expect(onOpenChange).toHaveBeenLastCalledWith(false));
    expect(screen.queryByTestId('callerIdSearchInput')).not.toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('scrolls to the selected option and focuses search input after Popover mounts VirtualizedList', async () => {
    const user = userEvent.setup();
    renderDropdown({ value: '+13032610399' });

    await user.click(screen.getByTestId('callFrom'));

    const searchInput = await screen.findByTestId('callerIdSearchInput');
    await waitFor(() => {
      expect(scrollIntoViewMock).toHaveBeenCalledWith({
        index: 2,
        behavior: 'auto',
        align: 'center',
      });
    });
    await waitFor(() => {
      expect(searchInput).toHaveFocus();
    });
  });

  it.each(['close', 'unmount'] as const)(
    'cancels pending focus and scroll when the picker is about to %s',
    async (action) => {
      const cancel = vi.spyOn(window, 'cancelAnimationFrame');
      const { unmount } = renderDropdown({ value: '+13032610399' });
      try {
        const trigger = screen.getByTestId('callFrom');
        fireEvent.click(trigger);
        const input = screen.getByTestId('callerIdSearchInput');
        const focus = vi.spyOn(input, 'focus');
        expect(scrollIntoViewMock).not.toHaveBeenCalled();

        if (action === 'close') {
          fireEvent.keyDown(input, { key: 'Escape' });
        } else {
          unmount();
        }
        expect(cancel.mock.calls.length).toBeGreaterThanOrEqual(2);
        await act(async () => {
          await new Promise<void>((resolve) => {
            requestAnimationFrame(() => resolve());
          });
        });
        expect(scrollIntoViewMock).not.toHaveBeenCalled();
        expect(focus).not.toHaveBeenCalled();
      } finally {
        unmount();
        cancel.mockRestore();
      }
    },
  );

  it('restores the option list and keyboard selection after clearing a search', () => {
    const onChange = vi.fn();
    renderDropdown({ onChange });
    fireEvent.click(screen.getByTestId('callFrom'));
    const input = screen.getByTestId('callerIdSearchInput');
    fireEvent.change(input, { target: { value: 'no matching name' } });
    expect(input).not.toHaveAttribute('aria-activedescendant');

    fireEvent.click(screen.getByRole('button', { name: 'clear' }));

    expect(input).toHaveValue('');
    expect(screen.getByText('Billing Desk')).toBeInTheDocument();
    expect(input).toHaveAttribute(
      'aria-activedescendant',
      'caller-id-option-0',
    );
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onChange).toHaveBeenCalledExactlyOnceWith('+16505550101');
  });

  it('lets the user move past a labeled option that has no phone number', () => {
    const onChange = vi.fn();
    renderDropdown({
      options: [
        { label: 'Pending caller ID', usageType: 'CompanyNumber' },
        ...mockOptions,
      ],
      onChange,
    });
    fireEvent.click(screen.getByTestId('callFrom'));
    const input = screen.getByTestId('callerIdSearchInput');
    expect(screen.getByText('Pending caller ID')).toBeInTheDocument();

    fireEvent.keyDown(input, { key: 'Home' });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onChange).not.toHaveBeenCalled();
    expect(input).toBeInTheDocument();

    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onChange).toHaveBeenCalledExactlyOnceWith('+16505550101');
  });

  it('preserves the matching caller ID item when a search changes its index', () => {
    renderDropdown();
    fireEvent.click(screen.getByTestId('callFrom'));
    const matching = screen.getByText('Billing Desk');

    fireEvent.change(screen.getByTestId('callerIdSearchInput'), {
      target: { value: 'Billing' },
    });

    expect(screen.getByText('Billing Desk')).toBe(matching);
    expect(screen.queryByText('Alice Support')).not.toBeInTheDocument();
  });

  it('renders search input when opened and filters options by name and number', async () => {
    const user = userEvent.setup();
    renderDropdown();

    await user.click(screen.getByTestId('callFrom'));

    const searchInput = await screen.findByTestId('callerIdSearchInput');
    expect(searchInput).toBeInTheDocument();
    expect(screen.getByText('Alice Support')).toBeInTheDocument();
    expect(screen.getByText('Billing Desk')).toBeInTheDocument();
    expect(screen.getByText('Company number')).toBeInTheDocument();
    expect(screen.getByText('Blocked')).toBeInTheDocument();

    // Filter by caller ID name
    fireEvent.change(searchInput, { target: { value: 'billing' } });
    expect(screen.getByText('Billing Desk')).toBeInTheDocument();
    expect(screen.queryByText('Alice Support')).not.toBeInTheDocument();
    expect(screen.queryByText('Blocked')).not.toBeInTheDocument();

    // Filter by digits-only phone number
    fireEvent.change(searchInput, { target: { value: '303261' } });
    expect(screen.getByText('Company number')).toBeInTheDocument();
    expect(screen.queryByText('Billing Desk')).not.toBeInTheDocument();

    // Empty state when no match
    fireEvent.change(searchInput, { target: { value: 'nonexistent' } });
    expect(screen.getByTestId('callerIdNoResults')).toHaveTextContent(
      'No matching caller IDs',
    );
  });

  it('supports keyboard navigation (ArrowDown, ArrowUp, Home, End, Enter, Escape)', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    renderDropdown({ onChange });

    await user.click(screen.getByTestId('callFrom'));
    const searchInput = await screen.findByTestId('callerIdSearchInput');

    // Initial highlight is index 0 (matches current value '+16505550101')
    expect(searchInput).toHaveAttribute(
      'aria-activedescendant',
      'caller-id-option-0',
    );

    // ArrowDown moves to index 1 ('+12057230003')
    fireEvent.keyDown(searchInput, { key: 'ArrowDown' });
    expect(searchInput).toHaveAttribute(
      'aria-activedescendant',
      'caller-id-option-1',
    );

    // End jumps to last option (index 3: 'anonymous')
    fireEvent.keyDown(searchInput, { key: 'End' });
    expect(searchInput).toHaveAttribute(
      'aria-activedescendant',
      'caller-id-option-3',
    );

    // Home jumps back to first option (index 0)
    fireEvent.keyDown(searchInput, { key: 'Home' });
    expect(searchInput).toHaveAttribute(
      'aria-activedescendant',
      'caller-id-option-0',
    );

    // ArrowUp wraps to last option (index 3), then ArrowUp moves to index 2 ('+13032610399')
    fireEvent.keyDown(searchInput, { key: 'ArrowUp' });
    expect(searchInput).toHaveAttribute(
      'aria-activedescendant',
      'caller-id-option-3',
    );
    fireEvent.keyDown(searchInput, { key: 'ArrowUp' });
    expect(searchInput).toHaveAttribute(
      'aria-activedescendant',
      'caller-id-option-2',
    );

    // Enter selects highlighted option and closes menu
    fireEvent.keyDown(searchInput, { key: 'Enter' });
    expect(onChange).toHaveBeenCalledWith('+13032610399');
    await waitFor(() => {
      expect(
        screen.queryByTestId('callerIdSearchInput'),
      ).not.toBeInTheDocument();
    });

    // Reopen and Escape closes menu
    await user.click(screen.getByTestId('callFrom'));
    const reopenedInput = await screen.findByTestId('callerIdSearchInput');
    fireEvent.keyDown(reopenedInput, { key: 'Escape' });
    await waitFor(() => {
      expect(
        screen.queryByTestId('callerIdSearchInput'),
      ).not.toBeInTheDocument();
    });
  });

  it('selects a filtered option and clears search query when reopened', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    renderDropdown({ onChange });

    await user.click(screen.getByTestId('callFrom'));
    const searchInput = await screen.findByTestId('callerIdSearchInput');

    fireEvent.change(searchInput, { target: { value: 'Billing' } });
    await user.click(screen.getByText('Billing Desk'));

    expect(onChange).toHaveBeenCalledWith('+12057230003');
    await waitFor(() => {
      expect(
        screen.queryByTestId('callerIdSearchInput'),
      ).not.toBeInTheDocument();
    });

    // Reopen dropdown and verify search query is cleared
    await user.click(screen.getByTestId('callFrom'));
    const reopenedInput = await screen.findByTestId('callerIdSearchInput');
    await waitFor(() => {
      expect(reopenedInput).toHaveValue('');
    });
    expect(screen.getByText('Alice Support')).toBeInTheDocument();
    expect(screen.getByText('Billing Desk')).toBeInTheDocument();
  });
});
