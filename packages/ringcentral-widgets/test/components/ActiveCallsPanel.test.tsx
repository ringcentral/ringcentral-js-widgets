import { render, screen } from '@ringcentral-integration/test-utils';
import React from 'react';
import { vi } from 'vitest';

import { ActiveCallsPanel } from '../../components/ActiveCallsPanel';

describe('ActiveCallsPanel', () => {
  const mockProps = {
    activeRingCalls: [],
    activeOnHoldCalls: [],
    activeCurrentCalls: [],
    otherDeviceCalls: [],
    currentLocale: 'en-US',
    areaCode: '123',
    countryCode: '1',
    showMergeCall: true,
    showCallDetail: true,
    allCalls: [],
    onCreateContact: vi.fn(),
    onClickToSms: vi.fn(),
    isLoggedContact: vi.fn(),
    onLogCall: vi.fn(),
    onViewContact: vi.fn(),
    webphoneAnswer: vi.fn(),
    onMergeCall: vi.fn(),
    webphoneReject: vi.fn(),
    webphoneHangup: vi.fn(),
    webphoneResume: vi.fn(),
    webphoneToVoicemail: vi.fn(),
    webphoneSwitchCall: vi.fn(),
    webphoneIgnore: vi.fn(),
    modalConfirm: vi.fn(),
    modalClose: vi.fn(),
    enableContactFallback: true,
    onCallsEmpty: vi.fn(),
    sourceIcons: {},
    phoneTypeRenderer: vi.fn(),
    phoneSourceNameRenderer: vi.fn(),
    isWebRTC: true,
    getAvatarUrl: vi.fn(),
    // currentLog: { call: { telephonyStatus: '', result: {} } },
    renderEditLogSection: vi.fn(),
    renderSaveLogButton: vi.fn(),
    renderExtraButton: vi.fn(),
    onSaveCallLog: vi.fn(),
    onUpdateCallLog: vi.fn(),
    onCloseLogSection: vi.fn(),
    logNotification: {},
    onCloseNotification: vi.fn(),
    onDiscardNotification: vi.fn(),
    onSaveNotification: vi.fn(),
    onExpandNotification: vi.fn(),
    notificationContainerStyles: 'container',
    renderContactName: vi.fn(),
    renderSubContactName: vi.fn(),
    ringoutHangup: vi.fn(),
    ringoutTransfer: vi.fn(),
    ringoutReject: vi.fn(),
    isOnHold: vi.fn(),
    formatPhone: vi.fn(),
  };

  it('renders ActiveCallsPanel component', () => {
    render(<ActiveCallsPanel {...mockProps} />);
    expect(screen.getByTestId('activeCalls')).toBeInTheDocument();
    expect(screen.queryByTestId('spinnerOverlay')).not.toBeInTheDocument();
  });

  it('renders ActiveCallsPanel component Spinner', () => {
    render(<ActiveCallsPanel {...mockProps} showSpinner />);
    expect(screen.getByTestId('activeCalls')).toBeInTheDocument();
    expect(screen.getByTestId('spinnerOverlay')).toBeInTheDocument();
  });
});
