import { renderViewPanel } from '@ringcentral-integration/app-demo-test/test/steps/renderView';
import { leaveTooltipHost } from '@ringcentral-integration/app-demo-test/test/steps/Tooltip';
import { act, fireEvent, screen } from '@ringcentral-integration/test-utils';
import React from 'react';
import { vi } from 'vitest';

import { CopyIconButton } from './CopyIconButton';

const originalExecCommand = document.execCommand;

beforeEach(() => {
  // Keep react-use's state updates and test the real clipboard call. Its CJS
  // implementation cannot be intercepted with a copy-to-clipboard module mock.
  document.execCommand = vi.fn(() => true);
});

afterEach(() => {
  document.execCommand = originalExecCommand;
});

describe('CopyIconButton render', () => {
  it.each`
    disappearTime
    ${3000}
    ${1000}
    ${500}
  `('Copied will be show {disappearTime}ms', async ({ disappearTime }) => {
    const copyCommand = vi
      .mocked(document.execCommand)
      .mockImplementation(() => {
        expect(document.getSelection()?.toString()).toBe('Example');
        return true;
      });
    await renderViewPanel(
      <CopyIconButton text="Example" disappearTime={disappearTime} />,
    );
    const actionButton = screen.queryByLabelText('Copy');
    expect(actionButton).toBeInTheDocument();

    expect(actionButton!.getAttribute('title')).toContain('Copy');

    vi.useFakeTimers();
    let copyButton: HTMLElement | null = null;
    try {
      // click
      fireEvent.click(actionButton!);

      const copied = screen.queryByRole('button', {
        description: 'Copied',
      });

      expect(copied).toBeInTheDocument();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(disappearTime);
      });

      expect(
        screen.queryByRole('button', {
          description: 'Copied',
        }),
      ).not.toBeInTheDocument();

      copyButton = screen.queryByRole('button', {
        description: 'Copy',
      });

      expect(copyButton).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
    expect(copyCommand).toHaveBeenCalledWith('copy');

    leaveTooltipHost(copyButton!);

    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });
});
