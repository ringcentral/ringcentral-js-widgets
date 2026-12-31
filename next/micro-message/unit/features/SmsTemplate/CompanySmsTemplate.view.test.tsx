import { renderViewPanel } from '@ringcentral-integration/app-demo-test/test/steps/renderView';
import {
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import React from 'react';
import { vi } from 'vitest';

import {
  TemplatePopover,
  type TemplatePopoverProps,
} from '../../../src/app/views/SmsTemplateView/TemplatePopover/TemplatePopover';

const personal = {
  id: 'personal-1',
  title: 'Personal reply',
  content: 'My personal reply',
};
const company = {
  id: 'company-1',
  title: 'Approved reply',
  content: 'Thank you for contacting us.',
};

function createPopoverProps(
  overrides: Partial<TemplatePopoverProps> = {},
): TemplatePopoverProps {
  return {
    templates: [personal],
    companyTemplates: [company],
    isCompanySmsTemplatesEnabled: true,
    canManageCompanyTemplates: false,
    showCompanyPromotionDot: true,
    onApplyTemplate: vi.fn().mockResolvedValue(true),
    onCopy: vi.fn(),
    onDelete: vi.fn().mockResolvedValue(true),
    onAddTemplate: vi.fn().mockResolvedValue(true),
    onUpdateTemplate: vi.fn().mockResolvedValue(true),
    onOpen: vi.fn(),
    isLoading: false,
    ...overrides,
  };
}

async function openTemplates(overrides: Partial<TemplatePopoverProps> = {}) {
  const props = createPopoverProps(overrides);
  await renderViewPanel(<TemplatePopover {...props} />);
  fireEvent.click(screen.getByTestId('templateButton'));
  return props;
}

const switchToCompany = () =>
  fireEvent.click(screen.getByRole('tab', { name: 'Company' }));
const expandCompany = () => fireEvent.click(screen.getByText(company.title));

function fillForm(
  title = 'Reminder',
  content = 'Your appointment is tomorrow.',
) {
  fireEvent.change(screen.getByPlaceholderText('Enter template name'), {
    target: { value: title },
  });
  fireEvent.change(screen.getByPlaceholderText('Enter template text'), {
    target: { value: content },
  });
}

describe('Company SMS template popup', () => {
  it('keeps a separate search for each tab and clears both searches after reopening', async () => {
    const props = await openTemplates();
    expect(screen.getByRole('tab', { name: 'Personal' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getByText(personal.title)).toBeInTheDocument();
    expect(screen.queryByText(company.title)).not.toBeInTheDocument();
    const search = () => screen.getByPlaceholderText('Search templates');
    const switchToPersonal = () =>
      fireEvent.click(screen.getByRole('tab', { name: 'Personal' }));
    fireEvent.change(search(), { target: { value: 'my personal' } });
    switchToCompany();
    expect(screen.getByRole('tab', { name: 'Company' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(search()).toHaveValue('');
    fireEvent.change(search(), {
      target: { value: 'missing' },
    });
    expect(screen.getByText('No search results found')).toBeInTheDocument();
    switchToPersonal();
    expect(search()).toHaveValue('my personal');
    switchToCompany();
    expect(search()).toHaveValue('missing');
    fireEvent.click(screen.getByTestId('templatePopoverBackdrop'));
    fireEvent.click(screen.getByTestId('templateButton'));
    expect(screen.getByRole('tab', { name: 'Company' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(search()).toHaveValue('');
    switchToPersonal();
    expect(search()).toHaveValue('');
    expect(props.onOpen).toHaveBeenCalledTimes(2);
  });

  it('returns to Personal when the Company feature is disabled', async () => {
    const props = createPopoverProps({
      canManageCompanyTemplates: true,
    });
    function ConfigurablePopover() {
      const [enabled, setEnabled] = React.useState(true);
      return (
        <>
          <button type="button" onClick={() => setEnabled(!enabled)}>
            Toggle Company
          </button>
          <TemplatePopover {...props} isCompanySmsTemplatesEnabled={enabled} />
        </>
      );
    }
    await renderViewPanel(<ConfigurablePopover />);
    fireEvent.click(screen.getByTestId('templateButton'));
    switchToCompany();
    fireEvent.click(screen.getByTestId('addTemplateButton'));
    expect(
      screen.getByPlaceholderText('Enter template name'),
    ).toBeInTheDocument();

    const toggleCompany = screen.getByRole('button', {
      name: 'Toggle Company',
    });
    fireEvent.click(toggleCompany);
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    expect(
      screen.queryByPlaceholderText('Search templates'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByPlaceholderText('Enter template name'),
    ).not.toBeInTheDocument();
    expect(screen.getByText(personal.title)).toBeInTheDocument();
    expect(screen.queryByText(company.title)).not.toBeInTheDocument();

    fireEvent.click(toggleCompany);
    expect(screen.getByRole('tab', { name: 'Personal' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });

  it('starts on Personal after the popup is remounted', async () => {
    await openTemplates();
    switchToCompany();
    fireEvent.click(screen.getByTestId('templatePopoverBackdrop'));

    cleanup();
    global.instance.app.unmount();
    await openTemplates();

    expect(screen.getByRole('tab', { name: 'Personal' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });

  it('allows applying company text but hides every company management action for non-admins', async () => {
    const props = await openTemplates();
    switchToCompany();
    expect(screen.queryByTestId('addTemplateButton')).not.toBeInTheDocument();
    expect(screen.queryByText(personal.title)).not.toBeInTheDocument();
    expandCompany();
    expect(
      screen.queryByRole('button', { name: 'Copy' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Edit' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Delete' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'More' }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    await waitFor(() =>
      expect(
        screen.queryByRole('tab', { name: 'Company' }),
      ).not.toBeInTheDocument(),
    );
    expect(props.onApplyTemplate).toHaveBeenCalledWith(company.content);
    expect(props.onCopy).not.toHaveBeenCalled();
    expect(props.onDelete).not.toHaveBeenCalled();
  });

  it('shows the promotion and upgrade action for users with Purchase permission', async () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    await openTemplates({
      companyTemplates: [],
      showCompanyPromotion: true,
      canPurchaseCompanySmsBooster: true,
    } as Partial<TemplatePopoverProps>);
    switchToCompany();

    expect(
      screen.getByTestId('companyTemplatePromotionTitle'),
    ).toHaveTextContent('Your SMS Company Templates early access has ended.');
    expect(
      screen.getByTestId('companyTemplatePromotionDescription'),
    ).toHaveTextContent(
      'To keep using this feature, upgrade your account with the Business SMS Booster for access to templates, a company shared inbox, analytics, and more.',
    );
    expect(
      screen.getByTestId('companyTemplatePromotionDot'),
    ).toBeInTheDocument();
    expect(screen.getByTestId('templatePromotionDot')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Learn more' })).toHaveClass(
      'sui-button-contained',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Learn more' }));
    expect(open).toHaveBeenCalledWith(
      'https://support.ringcentral.com/article-v2/using-business-sms-booster-licenses.html?brand=RingCentral&product=RingEX&language=en_US',
      '_blank',
      'noopener,noreferrer',
    );
    open.mockRestore();
  });

  it('clears both promotion dots after viewing Company and keeps the promotion accessible', async () => {
    const props = createPopoverProps({
      companyTemplates: [],
      showCompanyPromotion: true,
      canPurchaseCompanySmsBooster: true,
    });
    const onSeen = vi.fn();

    function PromotionPopover() {
      const [showDot, setShowDot] = React.useState(true);
      return (
        <TemplatePopover
          {...props}
          showCompanyPromotionDot={showDot}
          onCompanyPromotionSeen={() => {
            onSeen();
            setShowDot(false);
          }}
        />
      );
    }

    await renderViewPanel(<PromotionPopover />);
    const templateButton = screen.getByTestId('templateButton');
    expect(screen.getByTestId('templatePromotionDot')).toBeInTheDocument();
    fireEvent.click(templateButton);
    expect(
      screen.getByTestId('companyTemplatePromotionDot'),
    ).toBeInTheDocument();
    expect(onSeen).not.toHaveBeenCalled();

    switchToCompany();
    expect(onSeen).toHaveBeenCalledOnce();
    expect(
      screen.queryByTestId('templatePromotionDot'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('companyTemplatePromotionDot'),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Learn more' }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('templatePopoverBackdrop'));
    fireEvent.click(templateButton);
    expect(
      screen.queryByTestId('templatePromotionDot'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('companyTemplatePromotionDot'),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Learn more' }),
    ).toBeInTheDocument();
    expect(onSeen).toHaveBeenCalledOnce();
  });

  it('shows the ask-admin promotion variant without Purchase permission', async () => {
    await openTemplates({
      companyTemplates: [],
      showCompanyPromotion: true,
      canPurchaseCompanySmsBooster: false,
    } as Partial<TemplatePopoverProps>);
    switchToCompany();

    expect(
      screen.getByTestId('companyTemplatePromotionTitle'),
    ).toHaveTextContent('Your SMS Company Templates early access has ended.');
    expect(
      screen.getByTestId('companyTemplatePromotionDescription'),
    ).toHaveTextContent(
      'If you’d like to keep using this feature, ask your company admin to buy a license.',
    );
    expect(screen.getByRole('button', { name: 'Learn more' })).toHaveClass(
      'sui-button-outlined',
    );
    expect(
      screen.getByTestId('companyTemplatePromotionDot'),
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId('templatePromotionDot'),
    ).not.toBeInTheDocument();
  });

  it('shows the exact Company empty state without leaking Personal records', async () => {
    await openTemplates({ companyTemplates: [] });
    switchToCompany();
    expect(
      screen.getByText('No company text message templates yet.'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'Please contact your administrator for company text template.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(personal.title)).not.toBeInTheDocument();
    expect(screen.queryByTestId('addTemplateButton')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Personal' }));
    expect(screen.getByText(personal.title)).toBeInTheDocument();
    expect(screen.getByTestId('addTemplateButton')).toBeInTheDocument();
  });

  it('lets an eligible admin create a company template without using the Personal scope', async () => {
    const props = await openTemplates({ canManageCompanyTemplates: true });
    switchToCompany();
    fireEvent.click(screen.getByTestId('addTemplateButton'));
    fillForm();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(props.onAddTemplate).toHaveBeenCalledWith(
        'Reminder',
        'Your appointment is tomorrow.',
        'Company',
      ),
    );
    await waitFor(() =>
      expect(
        screen.queryByPlaceholderText('Enter template name'),
      ).not.toBeInTheDocument(),
    );
  });

  it('retains entered fields after a failed save and does not cross scopes on retry', async () => {
    const onAddTemplate = vi
      .fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(true);
    await openTemplates({ canManageCompanyTemplates: true, onAddTemplate });
    switchToCompany();
    fireEvent.click(screen.getByTestId('addTemplateButton'));
    fillForm();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onAddTemplate).toHaveBeenCalledTimes(1));
    expect(screen.getByPlaceholderText('Enter template name')).toHaveValue(
      'Reminder',
    );
    expect(screen.getByPlaceholderText('Enter template text')).toHaveValue(
      'Your appointment is tomorrow.',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onAddTemplate).toHaveBeenCalledTimes(2));
    expect(
      onAddTemplate.mock.calls.every((call) => call[2] === 'Company'),
    ).toBe(true);
  });

  it('protects unsaved company edits when changing tabs', async () => {
    await openTemplates({ canManageCompanyTemplates: true });
    switchToCompany();
    fireEvent.click(screen.getByTestId('addTemplateButton'));
    fillForm();
    fireEvent.click(screen.getByRole('tab', { name: 'Personal' }));
    const guard = await screen.findByTestId('templateLeaveGuard');
    fireEvent.click(within(guard).getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('tab', { name: 'Company' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getByPlaceholderText('Enter template name')).toHaveValue(
      'Reminder',
    );
    fireEvent.click(screen.getByRole('tab', { name: 'Personal' }));
    fireEvent.click(
      within(await screen.findByTestId('templateLeaveGuard')).getByRole(
        'button',
        { name: 'Discard' },
      ),
    );
    expect(screen.getByRole('tab', { name: 'Personal' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(
      screen.queryByPlaceholderText('Enter template name'),
    ).not.toBeInTheDocument();
  });

  it('routes admin edit, clipboard copy and delete to the selected company library', async () => {
    const props = await openTemplates({ canManageCompanyTemplates: true });
    switchToCompany();
    expandCompany();
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    expect(props.onCopy).toHaveBeenCalledWith(company.content);
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    fireEvent.click(await screen.findByText('Edit'));
    fillForm('Edited reply', 'We will reply shortly.');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(props.onUpdateTemplate).toHaveBeenCalledWith(
        company.id,
        'Edited reply',
        'We will reply shortly.',
        'Company',
      ),
    );
    await waitFor(() =>
      expect(
        screen.queryByPlaceholderText('Enter template name'),
      ).not.toBeInTheDocument(),
    );
    expandCompany();
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    fireEvent.click(await screen.findByText('Delete'));
    expect(props.onDelete).toHaveBeenCalledWith(company.id, 'Company');
  });
});
