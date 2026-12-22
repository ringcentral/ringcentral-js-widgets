import type { StepFunction } from '@ringcentral-integration/test-utils';
import { waitForRenderReady } from '@ringcentral-integration/test-utils';
import { fireEvent, screen } from '@testing-library/react';
import { vi } from 'vitest';

export const SearchContacts: StepFunction<{ content: string }> = async ({
  content,
}) => {
  const searchInput = screen.getByTestId('contactsSearchInput');

  vi.useFakeTimers();

  fireEvent.change(searchInput, { target: { value: content } });
  expect(searchInput).toHaveAttribute('value', content);

  // make debounce completed
  // wait layout ready, then the timer will be trigger
  await waitForRenderReady();
  // skip all timer
  vi.runOnlyPendingTimers();
  // reset timer back to real
  vi.useRealTimers();

  await waitForRenderReady();
};
