import { whenStateOrTimerChange } from '@ringcentral-integration/next-core/test';
import type { StepFunction } from '@ringcentral-integration/test-utils';
import { waitForRenderReady } from '@ringcentral-integration/test-utils';
import { fireEvent, screen } from '@testing-library/react';
import { vi } from 'vitest';

export const ClickFromField: StepFunction = async () => {
  await whenStateOrTimerChange(() => {
    expect(screen.queryByTestId('dropdownSelect')).not.toBeNull();
  });
  vi.useFakeTimers();
  try {
    fireEvent.click(screen.getByTestId('selectedItem'));
    await waitForRenderReady();
    vi.runOnlyPendingTimers();
  } finally {
    vi.useRealTimers();
  }
};
