import { fireEvent, screen } from '@testing-library/react';
import { act } from 'react';
import { vi } from 'vitest';

export const ClickDialNumberButton = async (
  char: string,
  useNewDialBtn?: boolean,
) => {
  if (char === '+') {
    const btn = document.querySelectorAll(`[data-sign=dialPadBtn0] path`)[1];
    vi.useFakeTimers();
    fireEvent.mouseDown(btn);
    await act(async () => {
      vi.advanceTimersByTime(1100);
    });
    fireEvent.mouseUp(btn);
    vi.useRealTimers();
  } else {
    const btn = document.querySelector(
      useNewDialBtn
        ? `[data-sign='dialPadBtn${char}']`
        : `[data-sign='dialPadBtn${char}'] circle`,
    )!;
    fireEvent.mouseDown(btn);
    fireEvent.mouseUp(btn);
  }
};
