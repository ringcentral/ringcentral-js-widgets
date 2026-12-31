import type { StepFunction } from '@ringcentral-integration/test-utils';
import { waitForRenderReady } from '@ringcentral-integration/test-utils';
import { screen } from '@testing-library/react';
import { vi } from 'vitest';

export const ClickChangePMIAlert: StepFunction = async () => {
  screen.getByTestId('setPmiConfirm').click();
};

export const ClickRCMScheduleButton: StepFunction = async () => {
  vi.useFakeTimers();

  const scheduleButton = screen.getByTestId('meetingScheduleButton');
  scheduleButton.click();

  vi.advanceTimersByTime(5e3);
  await waitForRenderReady();
  vi.useRealTimers();
};
