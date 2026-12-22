import { renderViewPanel } from '@ringcentral-integration/app-demo-test/test/steps/renderView';
import { globalTrackEvent$ } from '@ringcentral-integration/micro-auth/src/app/services/Analytics/trackEvent';
import { Toast } from '@ringcentral-integration/micro-core/src/app/services';
import { ModalView } from '@ringcentral-integration/micro-core/src/app/views';
import {
  Initiator,
  PortDetector,
  SharedAppOptions,
  testBed,
} from '@ringcentral-integration/next-core';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { vi } from 'vitest';

import { SmsTemplate } from '../../../src/app/services/SmsTemplate';
import { SmsTemplateView } from '../../../src/app/views/SmsTemplateView';

function createView({
  canManage = true,
  showPromotion = false,
  canPurchase = false,
  companyEnabled = true,
} = {}) {
  const smsTemplate = {
    personalTemplates: [
      { id: 'personal', title: 'Personal reply', content: 'Personal message' },
    ],
    companyTemplates: [
      { id: 'company', title: 'Approved reply', content: 'Approved message' },
    ],
    isCompanySmsTemplatesEnabled: companyEnabled,
    canManageCompanyTemplates: canManage,
    shouldShowCompanyTemplatePromotion: showPromotion,
    shouldShowCompanyTemplatePromotionDot: showPromotion,
    markCompanyTemplatePromotionSeen: vi.fn().mockResolvedValue(undefined),
    canPurchaseCompanySmsBooster: canPurchase,
    isLoading: false,
    refreshTemplates: vi.fn().mockResolvedValue(undefined),
    refreshCompanyTemplatePurchasePermission: vi
      .fn()
      .mockResolvedValue(undefined),
    createTemplate: vi.fn().mockResolvedValue(true),
    updateTemplate: vi.fn().mockResolvedValue(true),
    deleteTemplate: vi.fn().mockResolvedValue(true),
    uniqueManager: { unique: (callback: () => void) => callback() },
  };
  const toast = { success: vi.fn() };
  const modal = {
    create: vi.fn((config) => config),
    open: vi.fn((config, props) => ({
      closed: Promise.resolve(config.props(props).onConfirm()).then(() => true),
    })),
  };
  const view = testBed({
    main: SmsTemplateView,
    modules: [
      {
        provide: SharedAppOptions,
        useValue: { name: 'company-template-view-test', type: 'Base' },
      },
      PortDetector,
      {
        provide: Initiator,
        useValue: { shouldActivate: false, beforeInitialize: vi.fn() },
      },
      { provide: SmsTemplate, useValue: smsTemplate },
      { provide: Toast, useValue: toast },
      { provide: ModalView, useValue: modal },
    ],
  }).instance;
  return { view, smsTemplate, modal, toast };
}

describe('Company templates through SmsTemplateView', () => {
  const track = vi.fn();
  let subscription: ReturnType<typeof globalTrackEvent$.subscribe>;

  beforeEach(() => {
    track.mockClear();
    subscription = globalTrackEvent$.subscribe(track);
  });

  afterEach(() => {
    subscription.unsubscribe();
  });

  it('routes the Company promotion state from SmsTemplate through the view', async () => {
    const { view, smsTemplate } = createView({
      canManage: false,
      showPromotion: true,
      canPurchase: true,
    });
    const targetInputRef = React.createRef<HTMLTextAreaElement>();
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    await renderViewPanel(
      <>
        <textarea ref={targetInputRef} aria-label="Message" />
        <view.component targetInputRef={targetInputRef} />
      </>,
    );
    fireEvent.click(screen.getByTestId('templateButton'));
    expect(
      smsTemplate.refreshCompanyTemplatePurchasePermission,
    ).toHaveBeenCalledOnce();
    expect(smsTemplate.markCompanyTemplatePromotionSeen).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('tab', { name: 'Company' }));
    expect(smsTemplate.markCompanyTemplatePromotionSeen).toHaveBeenCalledOnce();
    expect(screen.getByTestId('companyTemplatePromotion')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Learn more' }));
    expect(open).toHaveBeenCalledWith(
      'https://support.ringcentral.com/article-v2/using-business-sms-booster-licenses.html?brand=RingCentral&product=RingEX&language=en_US',
      '_blank',
      'noopener,noreferrer',
    );
    open.mockRestore();
  });

  it('keeps Company templates open when acknowledging the promotion fails', async () => {
    const { view, smsTemplate } = createView({ showPromotion: true });
    const failure = new Error('Promotion preference unavailable');
    smsTemplate.markCompanyTemplatePromotionSeen.mockRejectedValueOnce(failure);
    const logged = Promise.withResolvers<void>();
    const log = vi.spyOn(view.logger, 'error').mockImplementation(() => {
      logged.resolve();
    });

    try {
      await renderViewPanel(
        <view.component
          targetInputRef={React.createRef<HTMLTextAreaElement>()}
        />,
      );
      fireEvent.click(screen.getByTestId('templateButton'));
      fireEvent.click(screen.getByRole('tab', { name: 'Company' }));
      await logged.promise;

      expect(log).toHaveBeenCalledExactlyOnceWith(
        'Failed to acknowledge the SMS template promotion:',
        failure,
      );
      expect(screen.getByRole('tab', { name: 'Company' })).toHaveAttribute(
        'aria-selected',
        'true',
      );
      expect(
        screen.getByTestId('companyTemplatePromotion'),
      ).toBeInTheDocument();
    } finally {
      log.mockRestore();
    }
  });

  it('shows only the Personal library when the Company feature is disabled', async () => {
    const { view } = createView({ companyEnabled: false });
    const targetInputRef = React.createRef<HTMLTextAreaElement>();
    await renderViewPanel(<view.component targetInputRef={targetInputRef} />);
    fireEvent.click(screen.getByTestId('templateButton'));
    expect(screen.getByText('Personal reply')).toBeInTheDocument();
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    expect(screen.queryByText('Approved reply')).not.toBeInTheDocument();
  });

  it('binds the real popup entry point and applies company text to an editable composer', async () => {
    const { view, smsTemplate } = createView({ canManage: false });
    const targetInputRef = React.createRef<HTMLTextAreaElement>();
    await renderViewPanel(
      <>
        <textarea ref={targetInputRef} aria-label="Message" />
        <view.component targetInputRef={targetInputRef} />
      </>,
    );
    const input = targetInputRef.current!;
    input.addEventListener('change-programmatically', (event) => {
      input.value = (event as CustomEvent<string>).detail;
    });
    fireEvent.click(screen.getByTestId('templateButton'));
    fireEvent.click(screen.getByRole('tab', { name: 'Company' }));
    expect(screen.getByText('Approved reply')).toBeInTheDocument();
    expect(screen.queryByTestId('addTemplateButton')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('applyTemplateButton'));
    await waitFor(() => expect(input).toHaveValue('Approved message'));
    await waitFor(() =>
      expect(
        screen.queryByRole('tab', { name: 'Company' }),
      ).not.toBeInTheDocument(),
    );
    fireEvent.change(input, {
      target: { value: 'Approved message with an appointment time.' },
    });
    expect(input).toHaveValue('Approved message with an appointment time.');
    expect(smsTemplate.refreshTemplates).toHaveBeenCalledTimes(1);
    expect(smsTemplate.companyTemplates[0].content).toBe('Approved message');
    expect(track).toHaveBeenCalledWith([
      'Int_Text_useTemplate',
      { templateActions: 'Apply' },
    ]);
  });

  it('sends company scope through the view when creating a template', async () => {
    const { view, smsTemplate } = createView();
    await renderViewPanel(
      <view.component
        targetInputRef={React.createRef<HTMLTextAreaElement>()}
      />,
    );
    fireEvent.click(screen.getByTestId('templateButton'));
    fireEvent.click(screen.getByRole('tab', { name: 'Company' }));
    fireEvent.click(screen.getByTestId('addTemplateButton'));
    fireEvent.change(screen.getByPlaceholderText('Enter template name'), {
      target: { value: 'Reminder' },
    });
    fireEvent.change(screen.getByPlaceholderText('Enter template text'), {
      target: { value: 'Your appointment is tomorrow.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(smsTemplate.createTemplate).toHaveBeenCalledWith({
        title: 'Reminder',
        content: 'Your appointment is tomorrow.',
        scope: 'Company',
      }),
    );
    expect(track).toHaveBeenCalledWith([
      'Int_Text_useTemplate',
      { templateActions: 'Add' },
    ]);
  });

  it('preserves company scope through confirmation and defaults existing callers to Personal', async () => {
    const { view, smsTemplate, modal } = createView();
    expect(await view.openDeleteConfirmDialog('company', 'Company')).toBe(true);
    expect(modal.open).toHaveBeenCalledWith(expect.any(Object), {
      id: 'company',
      scope: 'Company',
    });
    expect(smsTemplate.deleteTemplate).toHaveBeenCalledWith(
      'company',
      'Company',
    );
    expect(track).toHaveBeenCalledWith([
      'Int_Text_useTemplate',
      { templateActions: 'Delete' },
    ]);
    await view.openDeleteConfirmDialog('personal');
    expect(smsTemplate.deleteTemplate).toHaveBeenLastCalledWith(
      'personal',
      'Personal',
    );
  });
});
