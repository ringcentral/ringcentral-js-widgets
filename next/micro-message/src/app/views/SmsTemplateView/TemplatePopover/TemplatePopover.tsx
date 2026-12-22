/* eslint-disable jsx-a11y/no-static-element-interactions */

/* eslint-disable jsx-a11y/click-events-have-key-events */
import { useLocale } from '@ringcentral-integration/micro-core/src/app/hooks';
import { DEFAULT_WIDTH } from '@ringcentral-integration/next-core/src/modules/Root';
import { MasterTemplateMd, PlusMd, SearchMd } from '@ringcentral/spring-icon';
import {
  Icon,
  IconButton,
  Popper,
  Tab,
  TabContext,
  Tabs,
} from '@ringcentral/spring-ui';
import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { usePromise } from 'react-use';

import { useLeaveGuard } from '../../../hooks/useLeaveGuard';
import type { SmsTemplateScope } from '../../../services/SmsTemplate/SmsTemplate.interface';

import { AddTemplateForm } from './AddTemplateForm';
import { CompanyTemplatePromotion } from './CompanyTemplatePromotion';
import i18n from './i18n';
import { TemplateItem } from './TemplateItem';

export interface TemplatePopoverProps {
  onApplyTemplate: (content: string) => Promise<boolean>;
  templates: Array<{
    id: string;
    title: string;
    content: string;
  }>;
  companyTemplates?: TemplatePopoverProps['templates'];
  isCompanySmsTemplatesEnabled: boolean;
  canManageCompanyTemplates?: boolean;
  showCompanyPromotion?: boolean;
  showCompanyPromotionDot?: boolean;
  onCompanyPromotionSeen?: () => void;
  canPurchaseCompanySmsBooster?: boolean;
  onOpen?: () => void;
  onCopy: (content: string) => void;
  onDelete: (id: string, scope: SmsTemplateScope) => Promise<boolean>;
  onAddTemplate: (
    title: string,
    content: string,
    scope: SmsTemplateScope,
  ) => Promise<string | boolean | null>;
  onUpdateTemplate: (
    id: string,
    title: string,
    content: string,
    scope: SmsTemplateScope,
  ) => Promise<string | boolean>;
  isLoading: boolean;
}

export const TemplatePopover: React.FunctionComponent<TemplatePopoverProps> = ({
  onApplyTemplate,
  templates: personalTemplates,
  companyTemplates = [],
  isCompanySmsTemplatesEnabled,
  canManageCompanyTemplates = false,
  showCompanyPromotion = false,
  showCompanyPromotionDot = false,
  onCompanyPromotionSeen,
  canPurchaseCompanySmsBooster = false,
  onOpen,
  onCopy,
  onDelete,
  onAddTemplate,
  onUpdateTemplate,
  isLoading,
}) => {
  const { t } = useLocale(i18n);
  const tabsId = useId();
  const [isOpen, setIsOpen] = useState(false);
  const [isAdding, setIsAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [filters, setFilters] = useState<
    Partial<Record<SmsTemplateScope, string>>
  >({});
  const [selectedScope, setSelectedScope] =
    useState<SmsTemplateScope>('Personal');
  const pendingScopeRef = useRef<SmsTemplateScope | null>(null);
  const scope = isCompanySmsTemplatesEnabled ? selectedScope : 'Personal';
  const filterValue = isCompanySmsTemplatesEnabled
    ? (filters[scope] ?? '')
    : '';
  const templatesProp =
    scope === 'Company' ? companyTemplates : personalTemplates;
  const canManage = scope === 'Personal' || canManageCompanyTemplates;
  const isCompanyPromotionVisible = scope === 'Company' && showCompanyPromotion;
  const showPromotionDot =
    isCompanySmsTemplatesEnabled &&
    showCompanyPromotion &&
    showCompanyPromotionDot;

  useEffect(() => {
    if (isOpen && isCompanyPromotionVisible && showPromotionDot) {
      onCompanyPromotionSeen?.();
    }
  }, [
    isOpen,
    isCompanyPromotionVisible,
    showPromotionDot,
    onCompanyPromotionSeen,
  ]);

  useEffect(() => {
    if (!isCompanySmsTemplatesEnabled && selectedScope === 'Company') {
      setSelectedScope('Personal');
      setIsAdding(false);
      setEditingId(null);
      setExpandedId(null);
    }
  }, [isCompanySmsTemplatesEnabled, selectedScope]);

  const anchorElRef = useRef<HTMLButtonElement>(null);
  const mounted = usePromise();

  const { attemptLeave, LeaveGuardDialog } = useLeaveGuard({
    dataSign: 'templateLeaveGuard',
    condition: () => isAdding || !!editingId,
    labels: {
      cancel: t('cancel'),
      discard: t('discard'),
      message: t('discardChangesMessage'),
    },
    onLeave: () => {
      setIsAdding(false);
      setEditingId(null);
      setExpandedId(null);
      if (pendingScopeRef.current) {
        setSelectedScope(
          isCompanySmsTemplatesEnabled ? pendingScopeRef.current : 'Personal',
        );
        pendingScopeRef.current = null;
      } else {
        setIsOpen(false);
      }
    },
    onCancel: () => {
      pendingScopeRef.current = null;
    },
  });

  const handleToggle = () => {
    if (isOpen) {
      handleClose();
    } else {
      setFilters({});
      setIsOpen(true);
      onOpen?.();
    }
  };

  const handleClose = () => {
    pendingScopeRef.current = null;
    attemptLeave();
  };

  const handleScopeChange = (nextScope: SmsTemplateScope) => {
    if (scope === nextScope || isLoading) return;
    pendingScopeRef.current = nextScope;
    attemptLeave();
  };

  const handleClickAway = () => {
    handleClose();
  };

  const handleUpdateTemplate = async (
    id: string,
    title: string,
    content: string,
  ) => {
    const result = await mounted(onUpdateTemplate(id, title, content, scope));
    if (typeof result === 'string') {
      return result;
    }
    if (!result) return;

    setEditingId(null);
    setExpandedId(null);
  };

  const handleEditTemplate = (id: string) => {
    setEditingId(id);
    setExpandedId(id);
  };

  const handleCancelEdit = () => {
    setEditingId(null);
  };

  const handleDeleteTemplate = async (id: string) => {
    const success = await mounted(onDelete(id, scope));
    return success;
  };

  const handleApplyTemplate = async (content: string) => {
    const success = await mounted(onApplyTemplate(content));

    if (success) {
      handleClose();
    }
  };

  const handleCopyTemplate = (content: string) => {
    onCopy(content);
  };

  const handleTemplateClick = (templateId: string) => {
    setExpandedId(expandedId === templateId ? null : templateId);
  };

  const handleStartAdd = () => {
    setIsAdding(true);
    setFilters((current) => ({ ...current, [scope]: '' }));
  };

  const highlightWords = useMemo(
    () => filterValue.toLowerCase().split(' ').filter(Boolean),
    [filterValue],
  );

  const templates = useMemo(() => {
    return templatesProp.filter((template) => {
      const title = template.title.toLowerCase();
      const content = template.content.toLowerCase();

      return highlightWords.every(
        (search) => title.includes(search) || content.includes(search),
      );
    });
  }, [highlightWords, templatesProp]);

  return (
    <>
      <span className="relative inline-flex">
        <IconButton
          variant="icon"
          size="large"
          color="secondary"
          className="text-neutral-b2"
          ref={anchorElRef}
          TooltipProps={{
            title: t('useTemplate'),
          }}
          data-sign="templateButton"
          symbol={MasterTemplateMd}
          onMouseDown={(e) => {
            e.preventDefault();
          }}
          onClick={handleToggle}
        />
        {showPromotionDot && canPurchaseCompanySmsBooster && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute right-1 top-1 size-2 rounded-full bg-primary-b"
            data-sign="templatePromotionDot"
          />
        )}
      </span>
      {isOpen && (
        <>
          <div
            data-sign="templatePopoverBackdrop"
            className="absolute top-0 left-0 size-full z-modal"
            onClick={handleClickAway}
          />
          <Popper
            placement="top"
            className="z-modal !w-full"
            anchorEl={anchorElRef.current}
            padding={16}
            autoUpdate={{
              ancestorScroll: false, // Updates when parent scrolls
              ancestorResize: false, // Updates when parent resizes
              elementResize: true, // 🔑 Key: Auto-detects when popper content size changes
              animationFrame: false, // Keep false for performance unless smooth animations needed
            }}
            style={{
              maxWidth: DEFAULT_WIDTH - 32,
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label={t('useTemplate')}
              className="border border-neutral-b0-t20 overflow-hidden rounded-sui-sm shadow-md bg-neutral-base"
            >
              <div className="flex flex-col h-[350px]">
                {/* Header */}
                <div className="flex items-center justify-between px-3 py-1 border-b border-neutral-b4">
                  <span className="typography-subtitle text-neutral-b1 truncate flex-1">
                    {t('title')}
                  </span>
                  <i className="h-8" />
                  {/* Add Button */}
                  {!isAdding && canManage && (
                    <IconButton
                      variant="icon"
                      TooltipProps={{
                        title: t('addTemplate'),
                      }}
                      size="medium"
                      color="secondary"
                      symbol={PlusMd}
                      disabled={isLoading}
                      onClick={handleStartAdd}
                      data-sign="addTemplateButton"
                    />
                  )}
                </div>

                {isCompanySmsTemplatesEnabled && (
                  <TabContext
                    value={scope}
                    onChange={(_, value) =>
                      handleScopeChange(value as SmsTemplateScope)
                    }
                  >
                    <Tabs
                      variant="standard"
                      className="flex-none [&_.sui-tab]:max-w-none"
                      aria-label={t('title')}
                    >
                      <Tab
                        id={`${tabsId}-personal`}
                        aria-controls={`${tabsId}-panel`}
                        data-sign="personalSmsTemplateTab"
                        value="Personal"
                        label={t('personal')}
                        disabled={isLoading}
                      />
                      <Tab
                        id={`${tabsId}-company`}
                        aria-controls={`${tabsId}-panel`}
                        data-sign="companySmsTemplateTab"
                        value="Company"
                        label={
                          <span className="inline-flex items-center gap-1">
                            {t('company')}
                            {showPromotionDot && (
                              <span
                                aria-hidden="true"
                                className="size-2 rounded-full bg-primary-b"
                                data-sign="companyTemplatePromotionDot"
                              />
                            )}
                          </span>
                        }
                        disabled={isLoading}
                      />
                    </Tabs>
                  </TabContext>
                )}

                {/* Search bar */}
                {isCompanySmsTemplatesEnabled &&
                  !isAdding &&
                  !isCompanyPromotionVisible &&
                  templatesProp.length > 0 && (
                    <div
                      className="border-b border-neutral-b4 flex gap-2 items-center typography-mainText text-neutral-b2"
                      data-sign="searchTemplate"
                    >
                      <label htmlFor="searchTemplate" className="pl-3">
                        <Icon size="small" symbol={SearchMd} />
                      </label>
                      <input
                        id="searchTemplate"
                        data-sign="searchTemplateInput"
                        className="w-full outline-none py-3 pr-3 text-neutral-b0 placeholder:text-neutral-b2 bg-transparent"
                        placeholder={t('searchTemplate')}
                        value={filterValue}
                        onChange={(e) => {
                          const value = e.target.value;
                          setFilters((current) => ({
                            ...current,
                            [scope]: value,
                          }));
                        }}
                      />
                    </div>
                  )}

                {/* Content */}
                <div
                  id={`${tabsId}-panel`}
                  role={isCompanySmsTemplatesEnabled ? 'tabpanel' : undefined}
                  aria-labelledby={
                    isCompanySmsTemplatesEnabled
                      ? `${tabsId}-${scope === 'Company' ? 'company' : 'personal'}`
                      : undefined
                  }
                  className="flex-1 overflow-y-auto"
                >
                  {isCompanyPromotionVisible ? (
                    <CompanyTemplatePromotion
                      canPurchase={canPurchaseCompanySmsBooster}
                    />
                  ) : (
                    <>
                      {isAdding && canManage && (
                        <AddTemplateForm
                          isLoading={isLoading}
                          onAddTemplate={(title, content) =>
                            onAddTemplate(title, content, scope)
                          }
                          onAddingChange={setIsAdding}
                        />
                      )}
                      {/* Template List */}
                      {templatesProp.length === 0 && (
                        <div className="flex flex-col items-center justify-center h-full py-8 px-3 text-center">
                          <div className="typography-subtitle text-neutral-b0 mb-2">
                            {t(
                              scope === 'Company'
                                ? 'noCompanyTemplatesYet'
                                : 'noTemplatesYet',
                            )}
                          </div>
                          <div className="typography-descriptor text-neutral-b2">
                            {t(
                              scope === 'Company'
                                ? 'companyTemplatesHint'
                                : 'createTemplatesHint',
                            )}
                          </div>
                        </div>
                      )}
                      {templatesProp.length > 0 && templates.length === 0 && (
                        <div className="flex flex-col items-center justify-center h-full py-8 px-3 text-center">
                          <div className="typography-subtitle text-neutral-b0">
                            {t('noResults')}
                          </div>
                        </div>
                      )}
                      {templates.length > 0 && (
                        <div className="flex-1 overflow-hidden pb-2">
                          <div className="space-y-1 overflow-y-auto">
                            {templates.map((template) => {
                              const isExpanded = expandedId === template.id;
                              const isEditing =
                                canManage && editingId === template.id;

                              return (
                                <TemplateItem
                                  key={template.id}
                                  template={template}
                                  highlightWords={highlightWords}
                                  isExpanded={isExpanded}
                                  isEditing={isEditing}
                                  onTemplateClick={handleTemplateClick}
                                  onApplyTemplate={handleApplyTemplate}
                                  onCopyTemplate={handleCopyTemplate}
                                  onEditTemplate={handleEditTemplate}
                                  onUpdateTemplate={handleUpdateTemplate}
                                  onDeleteTemplate={handleDeleteTemplate}
                                  onCancelEdit={handleCancelEdit}
                                  isLoading={isLoading}
                                  canManage={canManage}
                                />
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>
            </div>
          </Popper>
        </>
      )}
      <LeaveGuardDialog />
    </>
  );
};
