import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import { CallCtrlButton } from './CallCtrlButton';

describe('CallCtrlButton', () => {
  it('renders button label and handles click', () => {
    const onClick = vi.fn();
    render(
      <CallCtrlButton
        value=""
        label="Test Button"
        data-sign="testBtn"
        menuPlacement={undefined}
        onClick={onClick}
      />,
    );

    expect(screen.getByText('Test Button')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('testBtn'));
    expect(onClick).toHaveBeenCalled();
  });

  it('renders tooltip on hover even when disabled', async () => {
    const tooltip =
      'Automatic Call Recording is ON. Try to press *9 to mute the recording and *9 again to continue the recording.';
    const onClick = vi.fn();

    render(
      <CallCtrlButton
        value=""
        label="Stop Rec"
        data-sign="stopRecord"
        disabled
        menuPlacement={undefined}
        onClick={onClick}
        tooltip={tooltip}
      />,
    );

    const button = screen.getByTestId('stopRecord');
    expect(button).toBeDisabled();

    // The trigger wrapper span wraps the disabled button when triggerWhenDisabled is true
    const host = button.closest('.sui-tooltip-trigger-wrapper') ?? button;
    fireEvent.mouseEnter(host);

    expect(await screen.findByText(tooltip)).toBeInTheDocument();
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });
});
