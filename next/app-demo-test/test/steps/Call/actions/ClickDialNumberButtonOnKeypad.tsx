import { fireEvent, screen } from '@testing-library/react';
import { act } from 'react';
import { vi } from 'vitest';

export const ClickDialNumberButtonOnKeypad = async (char: string) => {
  if (char === '+') {
    const btn = document.querySelector(`[data-sign=dialPadBtn0] circle`);
    vi.useFakeTimers();
    fireEvent.mouseDown(btn);
    await act(async () => {
      vi.advanceTimersByTime(1100);
    });
    fireEvent.mouseUp(btn);
    vi.useRealTimers();
  } else {
    const btn = screen.getByTestId(`dialPadBtn${char}`)!;
    fireEvent.mouseDown(btn);
    fireEvent.mouseUp(btn);
  }
};
