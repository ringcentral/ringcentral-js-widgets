import { whenStateOrTimerChange } from '@ringcentral-integration/next-core/test';
import type { StepFunction } from '@ringcentral-integration/test-utils';
import { fireEvent, queryByTestId, screen } from '@testing-library/react';
import { vi } from 'vitest';

export const CloseAlertMessage: StepFunction<{
  message?: string;
}> = async ({ message }) => {
  const toasts = screen.queryAllByTestId('Toast');
  if (toasts.length === 0) {
    return;
  }

  try {
    if (toasts.length > 1 && message) {
      // handle when there are multiple alert messages
      const alert = screen.getByText(message, { exact: false })?.parentElement
        ?.parentElement as HTMLElement;
      const dismissBtn =
        alert && (queryByTestId(alert, 'dismiss') as HTMLElement);
      if (dismissBtn) {
        fireEvent.click(dismissBtn);
      }
    } else {
      screen.queryAllByTestId('dismiss').forEach((button) => {
        fireEvent.click(button);
      });
    }

    // Keep the current scheduler until exit animations complete. Switching to
    // real timers earlier discards pending fake animation callbacks.
    await whenStateOrTimerChange(() => {
      const alerts = screen.queryAllByTestId('Toast');
      if (message) {
        expect(
          alerts.some((alert) => alert.textContent?.includes(message)),
        ).toBeFalsy();
        return;
      }

      expect(alerts.map((alert) => alert.textContent)).toEqual([]);
    });
  } finally {
    vi.useRealTimers();
  }
};
