import { fireEvent, userEvent } from '@ringcentral-integration/test-utils';
import { vi } from 'vitest';

const fallbackOnPointerEventsError = (error: unknown, fallback: () => void) => {
  if (
    !(error instanceof Error) ||
    !error.message.includes('pointer-events set to "none"')
  ) {
    throw error;
  }
  fallback();
};

/**
 * hover host element using fakeTimer, pass animation
 */
export const hoverTooltipHost = (element: HTMLElement) => {
  vi.useFakeTimers();
  try {
    userEvent.hover(element);
  } catch (error) {
    fallbackOnPointerEventsError(error, () => {
      fireEvent.mouseOver(element);
    });
  }
  fireEvent.mouseEnter(element);
  vi.advanceTimersByTime(200);
  vi.useRealTimers();
};

/**
 * click host element using fakeTimer, pass animation
 */
export const clickTooltipHost = (element: HTMLElement) => {
  vi.useFakeTimers();
  try {
    userEvent.click(element);
  } catch (error) {
    fallbackOnPointerEventsError(error, () => {
      fireEvent.click(element);
    });
  }
  vi.advanceTimersByTime(200);
  vi.useRealTimers();
};

/**
 * leave host element using fakeTimer, pass animation
 */
export const leaveTooltipHost = (element: HTMLElement) => {
  vi.useFakeTimers();
  fireEvent.focus(element);
  fireEvent.blur(element);
  fireEvent.mouseLeave(element);
  vi.advanceTimersByTime(200);
  vi.useRealTimers();
};
