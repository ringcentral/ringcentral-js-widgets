import { flip, shift, size } from '@floating-ui/react-dom';
import { PopperProps, Popper } from '@ringcentral/spring-ui';
import React, { forwardRef, useCallback, useMemo } from 'react';

import {
  ReferenceWidgetProps,
  SelectedIdMap,
  ReferenceItemClickHandler,
  SimpleCrmObject,
} from '../ReferenceWidget.interface';

import { FilterAndSearchHint } from './FilterAndSearchHint';
import { t } from './i18n';
import { ReferenceList } from './ReferenceList';

export const referencePopperMiddlewares = [
  flip({ padding: 12 }),
  shift({ padding: 12 }),
  size({
    padding: 12,
    apply({ availableWidth, availableHeight, elements }) {
      // jsdom reports 0 available space; do not collapse the popper to 0px.
      if (availableWidth > 0) {
        elements.floating.style.setProperty(
          '--max-width',
          `${availableWidth}px`,
        );
        elements.floating.style.maxWidth = 'var(--max-width)';
      }
      if (availableHeight > 0) {
        elements.floating.style.setProperty(
          '--max-height',
          `${availableHeight}px`,
        );
        elements.floating.style.maxHeight = 'var(--max-height)';
      }
    },
  }),
];

interface ReferenceProps {
  filterTerm: string;
  formKey: string;
  allDisplayList: ReferenceWidgetProps['allDisplayList'];
  currentValue: ReferenceWidgetProps['currentValue'];
  onItemClick: ReferenceItemClickHandler;
  enableSearch?: boolean;
  errorHint?: string;
  searchFn: () => void;
  useMenuList?: boolean;
  getIcon?: (item: SimpleCrmObject) => React.ReactNode;
  /**
   * if you want to change the display of the popper width and anchor, use this prop
   */
  anchorEl?: PopperProps['anchorEl'];
}
interface ReferencePopperComponentProps extends PopperProps {
  referenceProps: ReferenceProps;
}

export const ReferenceMainContent = ({
  filterTerm,
  allDisplayList,
  currentValue,
  onItemClick,
  enableSearch,
  errorHint,
  searchFn,
  useMenuList,
  getIcon,
}: ReferenceProps) => {
  const selectedMap = useMemo(
    () =>
      (currentValue as SimpleCrmObject[]).reduce((acc, item) => {
        acc[item.id!] = true;
        return acc;
      }, {} as SelectedIdMap),
    [currentValue],
  );

  const allDisplayItemMap = useMemo(
    () =>
      allDisplayList.reduce((acc, item) => {
        item.values.forEach((record) => {
          acc[record.id!] = true;
        });
        return acc;
      }, {} as SelectedIdMap),
    [allDisplayList],
  );
  const fromAllList = currentValue.filter(
    (item) => !allDisplayItemMap[item.id!],
  );
  const finalList = useMemo(
    () =>
      fromAllList.length
        ? [
            {
              label: t('fromAllListLabel'),
              values: fromAllList,
            },
            ...allDisplayList,
          ]
        : allDisplayList,
    [fromAllList, allDisplayList],
  );

  const displayList = useMemo(
    () =>
      finalList
        .map((item) => {
          const records = item.values.filter((record) => {
            return record.name
              ?.toLowerCase()
              .includes(filterTerm.toLowerCase());
          });
          return {
            icon: item.icon,
            label: item.label,
            values: records,
            toolTipText: item.toolTipText,
            customCallBack: item.customCallBack,
          };
        })
        .filter((item) => !!item),
    [finalList, filterTerm],
  );

  return (
    <>
      <FilterAndSearchHint
        searchValue={filterTerm}
        onClickHandler={searchFn}
        enableSearch={enableSearch}
        errorHint={errorHint}
      />
      <div className="overflow-y-auto overflow-x-hidden flex-auto">
        {displayList.map((displayListItem) => {
          return (
            <ReferenceList
              onItemClick={onItemClick}
              selectedMap={selectedMap}
              key={displayListItem.label}
              list={displayListItem.values}
              showGroupLabel={true}
              label={displayListItem.label}
              groupIcon={displayListItem.icon}
              toolTipText={displayListItem.toolTipText}
              customCallBack={displayListItem.customCallBack}
              highLightText={filterTerm}
              useMenuList={useMenuList}
              getIcon={getIcon}
            />
          );
        })}
      </div>
    </>
  );
};

const ReferencePopperComponent = forwardRef(
  ({ referenceProps, ...rest }: ReferencePopperComponentProps, ref) => {
    return (
      <Popper
        {...rest}
        ref={ref as any}
        data-sign={'call-log-reference-popper'}
        middlewares={referencePopperMiddlewares}
      >
        <div
          className="bg-neutral-base rounded-sui-sm shadow-sui-md border border-neutral-b4 overflow-hidden flex flex-col h-full"
          data-sign={`${referenceProps.formKey}-popper`}
          style={{
            maxWidth: 'var(--max-width)',
            maxHeight: 'var(--max-height)',
          }}
        >
          <ReferenceMainContent {...referenceProps} />
        </div>
      </Popper>
    );
  },
);

export const useReferencePopper = ({
  filterTerm,
  allDisplayList,
  currentValue,
  formKey,
  onItemClick,
  enableSearch = true,
  searchFn,
  useMenuList,
  getIcon,
  anchorEl,
}: ReferenceProps) => {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const MemoizedReferencePopperComponent = useCallback(
    forwardRef((props: PopperProps, ref) => {
      const defaultAnchorEl = props.anchorEl;
      const resolvedAnchorEl = useCallback(() => {
        if (anchorEl) {
          if (typeof anchorEl !== 'function') {
            return anchorEl;
          }
          const element = anchorEl();
          if (element) return element;
        }

        if (defaultAnchorEl) {
          if (typeof defaultAnchorEl !== 'function') {
            return defaultAnchorEl;
          }
          return defaultAnchorEl();
        }

        return null;
      }, [defaultAnchorEl]);

      return (
        <ReferencePopperComponent
          {...props}
          anchorEl={resolvedAnchorEl}
          ref={ref}
          referenceProps={{
            searchFn,
            onItemClick,
            formKey,
            allDisplayList,
            filterTerm,
            currentValue,
            enableSearch,
            useMenuList,
            getIcon,
          }}
        />
      );
    }),
    [
      anchorEl,
      formKey,
      allDisplayList,
      onItemClick,
      currentValue,
      filterTerm,
      enableSearch,
      searchFn,
      useMenuList,
      getIcon,
    ],
  );

  return MemoizedReferencePopperComponent;
};
