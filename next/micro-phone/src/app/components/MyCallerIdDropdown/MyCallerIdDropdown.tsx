import {
  FormattedPhoneNumber,
  useFormattedPhoneNumberFn,
} from '@ringcentral-integration/micro-auth/src/app/components';
import { useLocale } from '@ringcentral-integration/micro-core/src/app/hooks';
import { CaretDownMd, CaretUpMd, SearchMd } from '@ringcentral/spring-icon';
import {
  DropdownProps,
  dropdownStyle,
  Icon,
  MenuItem,
  MenuItemText,
  Popover,
  Squircle,
  TextField,
  VirtualizedList,
  virtualizedMenuStyle,
} from '@ringcentral/spring-ui';
import clsx from 'clsx';
import React, {
  FunctionComponent,
  KeyboardEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { VirtuosoHandle } from 'react-virtuoso';

import useContactRenderInfoI18n from '../../hooks/useContactRenderInfo/i18n';
import { UserPhoneNumberInfo } from '../../services/CallerId/CallerId.interface';

import i18n from './i18n';

const PHONE_QUERY_PATTERN = /^[\d\s()+-]+$/;
const OPTION_ROW_HEIGHT = 48;
const LIST_VERTICAL_PADDING = 16;
const SEARCH_HEADER_HEIGHT = 56;
const DEFAULT_MAX_AVAILABLE_HEIGHT = 360;
const MIN_LIST_HEIGHT = 96;

export interface SearchableCallerIdOption {
  option: UserPhoneNumberInfo;
  isAnonymousCaller: boolean;
  primaryText?: string;
  formattedPhoneNumber: string;
  phoneDigits: string;
}

export function matchesCallerIdQuery(
  item: SearchableCallerIdOption,
  rawQuery: string,
): boolean {
  const query = rawQuery.trim().toLowerCase();
  if (!query) {
    return true;
  }

  if (item.primaryText?.toLowerCase().includes(query)) {
    return true;
  }

  if (item.isAnonymousCaller) {
    return false;
  }

  const rawNumber = item.option.phoneNumber?.toLowerCase() ?? '';
  if (rawNumber.includes(query)) {
    return true;
  }

  if (item.formattedPhoneNumber.toLowerCase().includes(query)) {
    return true;
  }

  if (PHONE_QUERY_PATTERN.test(query)) {
    const queryDigits = query.replace(/\D/g, '');
    if (queryDigits && item.phoneDigits.includes(queryDigits)) {
      return true;
    }
  }

  return false;
}

export type MyCallerIdDropdownProps = {
  showAnonymous: boolean;
  options: UserPhoneNumberInfo[];
} & Omit<DropdownProps, 'data' | 'children'>;

export const MyCallerIdDropdown: FunctionComponent<MyCallerIdDropdownProps> = ({
  showAnonymous,
  value: fromNumber = null,
  options: fromNumbers,
  disabled = false,
  className,
  onChange,
  onOpenChange: onOpenChangeProp,
}) => {
  const { t } = useLocale(i18n, useContactRenderInfoI18n);
  const formatPhone = useFormattedPhoneNumberFn();
  const [searchQuery, setSearchQuery] = useState('');
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const [availableHeight, setAvailableHeight] = useState(
    DEFAULT_MAX_AVAILABLE_HEIGHT,
  );

  const buttonRef = useRef<HTMLButtonElement>(null);
  const chevronRef = useRef<HTMLDivElement>(null);
  const searchContainerRef = useRef<HTMLDivElement | null>(null);
  const virtuosoRef = useRef<VirtuosoHandle | null>(null);
  const wasMenuOpenRef = useRef(false);
  const pendingScrollIndexRef = useRef<number | null>(null);
  const pendingFocusRef = useRef(false);
  const scrollFrameIdRef = useRef<number | null>(null);
  const focusFrameIdRef = useRef<number | null>(null);

  const anonymousCallerLabel = t('Blocked');

  const options = useMemo(() => {
    if (showAnonymous) {
      return [
        ...fromNumbers,
        {
          phoneNumber: 'anonymous',
        },
      ];
    }

    return fromNumbers;
  }, [fromNumbers, showAnonymous]);

  const searchableOptions = useMemo<SearchableCallerIdOption[]>(() => {
    return options.map((option) => {
      const isAnonymousCaller = option.phoneNumber === 'anonymous';
      const primaryText = isAnonymousCaller
        ? anonymousCallerLabel
        : option.label || (option.usageType && t(option.usageType));
      const rawPhone = option.phoneNumber ?? '';
      const formattedPhoneNumber = isAnonymousCaller
        ? ''
        : (formatPhone(rawPhone) ?? rawPhone);

      return {
        option,
        isAnonymousCaller,
        primaryText,
        formattedPhoneNumber,
        phoneDigits: rawPhone.replace(/\D/g, ''),
      };
    });
  }, [anonymousCallerLabel, formatPhone, options, t]);

  const filteredOptions = useMemo(() => {
    if (!searchQuery.trim()) {
      return searchableOptions;
    }

    return searchableOptions.filter((item) =>
      matchesCallerIdQuery(item, searchQuery),
    );
  }, [searchableOptions, searchQuery]);

  const handleOpenChange = useCallback(
    (nextOpen: boolean) => {
      if (isMenuOpen === nextOpen) {
        return;
      }

      setIsMenuOpen(nextOpen);
      if (nextOpen) {
        onOpenChangeProp?.(true);
      }
    },
    [isMenuOpen, onOpenChangeProp],
  );

  const handleAfterClose = useCallback(() => {
    setSearchQuery('');
    setHighlightedIndex(-1);
    onOpenChangeProp?.(false);
  }, [onOpenChangeProp]);

  const handleClose = useCallback(() => {
    handleOpenChange(false);
  }, [handleOpenChange]);

  const handleSelect = useCallback(
    (phoneNumber: string) => {
      onChange?.(phoneNumber);
      handleOpenChange(false);
      buttonRef.current?.focus();
    },
    [handleOpenChange, onChange],
  );

  useEffect(() => {
    if (disabled) {
      handleOpenChange(false);
    }
  }, [disabled, handleOpenChange]);

  const flushInitialScroll = useCallback(() => {
    const targetIndex = pendingScrollIndexRef.current;
    if (targetIndex === null || !virtuosoRef.current) {
      return;
    }

    pendingScrollIndexRef.current = null;
    if (scrollFrameIdRef.current !== null) {
      cancelAnimationFrame(scrollFrameIdRef.current);
    }
    scrollFrameIdRef.current = requestAnimationFrame(() => {
      scrollFrameIdRef.current = null;
      virtuosoRef.current?.scrollIntoView({
        index: targetIndex,
        behavior: 'auto',
        align: 'center',
      });
    });
  }, []);

  const flushInitialFocus = useCallback(() => {
    if (!pendingFocusRef.current || !searchContainerRef.current) {
      return;
    }

    pendingFocusRef.current = false;
    if (focusFrameIdRef.current !== null) {
      cancelAnimationFrame(focusFrameIdRef.current);
    }
    focusFrameIdRef.current = requestAnimationFrame(() => {
      focusFrameIdRef.current = null;
      searchContainerRef.current?.querySelector('input')?.focus();
    });
  }, []);

  const handleVirtuosoRef = useCallback(
    (handle: VirtuosoHandle | null) => {
      virtuosoRef.current = handle;
      if (handle) {
        flushInitialScroll();
      }
    },
    [flushInitialScroll],
  );

  const handleSearchContainerRef = useCallback(
    (node: HTMLDivElement | null) => {
      searchContainerRef.current = node;
      if (node) {
        flushInitialFocus();
      }
    },
    [flushInitialFocus],
  );

  useEffect(() => {
    return () => {
      if (scrollFrameIdRef.current !== null) {
        cancelAnimationFrame(scrollFrameIdRef.current);
      }
      if (focusFrameIdRef.current !== null) {
        cancelAnimationFrame(focusFrameIdRef.current);
      }
    };
  }, []);

  // Focus search input and scroll to the currently selected item only when menu opens
  useEffect(() => {
    const wasOpen = wasMenuOpenRef.current;
    wasMenuOpenRef.current = isMenuOpen;

    if (!isMenuOpen) {
      pendingScrollIndexRef.current = null;
      pendingFocusRef.current = false;
      if (scrollFrameIdRef.current !== null) {
        cancelAnimationFrame(scrollFrameIdRef.current);
        scrollFrameIdRef.current = null;
      }
      if (focusFrameIdRef.current !== null) {
        cancelAnimationFrame(focusFrameIdRef.current);
        focusFrameIdRef.current = null;
      }
      return;
    }

    if (wasOpen) {
      return;
    }

    const selectedIdx = searchableOptions.findIndex(
      (item) => item.option.phoneNumber === fromNumber,
    );
    let initialIdx = selectedIdx;
    if (initialIdx === -1) {
      initialIdx = searchableOptions.length > 0 ? 0 : -1;
    }
    setHighlightedIndex(initialIdx);

    pendingFocusRef.current = true;
    pendingScrollIndexRef.current = initialIdx > 0 ? initialIdx : null;
    flushInitialFocus();
    flushInitialScroll();
  }, [
    isMenuOpen,
    fromNumber,
    searchableOptions,
    flushInitialFocus,
    flushInitialScroll,
  ]);

  const moveHighlight = useCallback(
    (nextIndex: number) => {
      if (filteredOptions.length === 0) {
        return;
      }
      const clampedIndex = Math.max(
        0,
        Math.min(nextIndex, filteredOptions.length - 1),
      );
      setHighlightedIndex(clampedIndex);
      virtuosoRef.current?.scrollIntoView({
        index: clampedIndex,
        behavior: 'auto',
      });
    },
    [filteredOptions.length],
  );

  const handleMenuKeyDown = useCallback(
    (e: KeyboardEvent<HTMLElement>) => {
      switch (e.key) {
        case 'ArrowDown': {
          e.preventDefault();
          if (filteredOptions.length === 0) return;
          const nextIndex =
            highlightedIndex < filteredOptions.length - 1
              ? highlightedIndex + 1
              : 0;
          moveHighlight(nextIndex);
          break;
        }
        case 'ArrowUp': {
          e.preventDefault();
          if (filteredOptions.length === 0) return;
          const nextIndex =
            highlightedIndex > 0
              ? highlightedIndex - 1
              : filteredOptions.length - 1;
          moveHighlight(nextIndex);
          break;
        }
        case 'Home': {
          if (filteredOptions.length === 0) return;
          e.preventDefault();
          moveHighlight(0);
          break;
        }
        case 'End': {
          if (filteredOptions.length === 0) return;
          e.preventDefault();
          moveHighlight(filteredOptions.length - 1);
          break;
        }
        case 'Enter': {
          if (
            highlightedIndex >= 0 &&
            highlightedIndex < filteredOptions.length
          ) {
            e.preventDefault();
            const phone = filteredOptions[highlightedIndex].option.phoneNumber;
            if (phone) {
              handleSelect(phone);
            }
          }
          break;
        }
        case 'Escape': {
          e.preventDefault();
          handleClose();
          buttonRef.current?.focus();
          break;
        }
        default:
          break;
      }
    },
    [
      filteredOptions,
      handleClose,
      handleSelect,
      highlightedIndex,
      moveHighlight,
    ],
  );

  const maxListHeight = Math.max(
    MIN_LIST_HEIGHT,
    availableHeight - SEARCH_HEADER_HEIGHT,
  );
  const listHeight = Math.min(
    filteredOptions.length * OPTION_ROW_HEIGHT + LIST_VERTICAL_PADDING,
    maxListHeight,
  );

  const renderTriggerValue = () => {
    if (fromNumber === null) {
      return 'Select a caller ID';
    }
    if (fromNumber === 'anonymous') {
      return anonymousCallerLabel;
    }
    return <FormattedPhoneNumber phoneNumber={fromNumber} />;
  };

  return (
    <>
      <div
        aria-disabled={disabled}
        title={t('myCallerId')}
        className={clsx(
          dropdownStyle['sui-dropdown-root'],
          disabled && dropdownStyle['sui-disabled'],
          className,
        )}
      >
        <span className={dropdownStyle['sui-dropdown-label']}>
          {t('myCallerId')}
        </span>
        <span className={dropdownStyle['sui-dropdown-colon']}>:</span>
        <button
          ref={buttonRef}
          type="button"
          data-sign="callFrom"
          aria-expanded={isMenuOpen}
          aria-haspopup="menu"
          disabled={disabled}
          className={clsx(
            dropdownStyle['sui-dropdown-button'],
            isMenuOpen && dropdownStyle['sui-dropdown-activated'],
          )}
          onClick={() => {
            if (!disabled) {
              handleOpenChange(!isMenuOpen);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
              e.preventDefault();
              if (!disabled) {
                handleOpenChange(true);
              }
            }
          }}
        >
          <span className={dropdownStyle['sui-dropdown-value']}>
            {renderTriggerValue()}
          </span>
          <Squircle
            className={dropdownStyle['sui-dropdown-chevron']}
            interactive={false}
            ref={chevronRef}
          >
            <Icon size="small" symbol={isMenuOpen ? CaretUpMd : CaretDownMd} />
          </Squircle>
        </button>
      </div>

      <Popover
        bordered
        open={isMenuOpen}
        anchorEl={chevronRef.current}
        onClose={handleClose}
        // The anchor sits at the top of the dialer pages, so opening downwards
        // is the product expectation. Keep `bottom-end` explicit so the menu's
        // right edge aligns with the trigger and the wider menu extends left on
        // wide viewports, instead of relying on flip.
        placement="bottom-end"
        PopperProps={{
          padding: 16,
        }}
        PopperPaperProps={{
          classes: {
            content: '!overflow-hidden',
          },
        }}
        onAvailableHeightChange={setAvailableHeight}
        onAfterClose={handleAfterClose}
      >
        <div
          role="presentation"
          className={clsx(
            virtualizedMenuStyle['sui-virtualized-menu-paper'],
            'w-[260px]',
          )}
          onKeyDown={handleMenuKeyDown}
        >
          <div
            ref={handleSearchContainerRef}
            className="bg-neutral-base px-3 py-2 border-b border-neutral-b4"
          >
            <TextField
              fullWidth
              size="medium"
              clearBtn
              value={searchQuery}
              placeholder={t('search')}
              startAdornment={<Icon symbol={SearchMd} size="small" />}
              onChange={(e) => {
                const nextQuery = e.target.value;
                setSearchQuery(nextQuery);
                const nextMatches = nextQuery.trim()
                  ? searchableOptions.filter((item) =>
                      matchesCallerIdQuery(item, nextQuery),
                    )
                  : searchableOptions;
                setHighlightedIndex(nextMatches.length > 0 ? 0 : -1);
              }}
              onClear={() => {
                setSearchQuery('');
                setHighlightedIndex(searchableOptions.length > 0 ? 0 : -1);
              }}
              inputProps={{
                'data-sign': 'callerIdSearchInput',
                'aria-label': t('search'),
                'aria-activedescendant':
                  highlightedIndex >= 0
                    ? `caller-id-option-${highlightedIndex}`
                    : undefined,
              }}
            />
          </div>

          {filteredOptions.length === 0 ? (
            <div
              data-sign="callerIdNoResults"
              className="px-4 py-3 text-center typography-descriptor text-neutral-b2"
            >
              {t('noMatchingCallerIds')}
            </div>
          ) : (
            <VirtualizedList
              virtuosoActions={handleVirtuosoRef}
              defaultItemHeight={OPTION_ROW_HEIGHT}
              className={virtualizedMenuStyle['sui-virtualized-menu-list']}
              style={{ height: listHeight }}
              data={filteredOptions}
              totalCount={filteredOptions.length}
              computeItemKey={(_, item) => item.option.phoneNumber ?? _}
              ListProps={{
                role: 'menu',
                'aria-label': t('myCallerId'),
              }}
            >
              {(index, item) => {
                const { option, isAnonymousCaller, primaryText } = item;
                const isSelected = option.phoneNumber === fromNumber;
                const isHighlighted = index === highlightedIndex;

                return (
                  <MenuItem
                    id={`caller-id-option-${index}`}
                    role="menuitemradio"
                    aria-checked={isSelected}
                    selected={isSelected}
                    highlighted={isHighlighted}
                    nowrap={false}
                    classes={{
                      container: '[&&]:h-12',
                    }}
                    key={option.phoneNumber}
                    onMouseEnter={() => setHighlightedIndex(index)}
                    onClick={() => {
                      if (option.phoneNumber) {
                        handleSelect(option.phoneNumber);
                      }
                    }}
                  >
                    <MenuItemText>
                      <div className="flex flex-col min-w-0">
                        <span
                          className="typography-subtitle truncate"
                          title={primaryText}
                        >
                          {primaryText}
                        </span>
                        {!isAnonymousCaller && (
                          <span
                            data-sign="phoneNumber"
                            className="typography-subtitleMini text-neutral-b2 truncate"
                          >
                            <FormattedPhoneNumber
                              phoneNumber={option.phoneNumber!}
                            />
                          </span>
                        )}
                      </div>
                    </MenuItemText>
                  </MenuItem>
                );
              }}
            </VirtualizedList>
          )}
        </div>
      </Popover>
    </>
  );
};
