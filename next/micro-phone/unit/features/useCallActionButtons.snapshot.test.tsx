import { useLocale } from '@ringcentral-integration/micro-core/src/app/hooks';
import { fireEvent, render, renderHook, screen } from '@testing-library/react';
import React, { act } from 'react';
import { vi } from 'vitest';

import {
  ICallAction,
  useCallActionButtons,
} from '../../src/app/hooks/useCallActionButtons';
import { CallCtrlButton } from '../../src/app/views/CallView/routes/CallControlViewSpring/CallControlPanel/CallCtrlButton';

vi.mock('@ringcentral-integration/micro-core/src/app/hooks', () => ({
  useLocale: vi.fn(),
}));

describe('useCallActionButtons', () => {
  const t = vi.fn((key) => key);
  const onEffect = vi.fn();

  beforeEach(() => {
    t.mockReset();
    t.mockImplementation((key) => key);
    onEffect.mockClear();
    (useLocale as import('vitest').Mock).mockReturnValue({ t });
  });

  it('should return correct action buttons', () => {
    const actions: ICallAction[] = [
      { type: 'mute' },
      { type: 'unmute' },
      { type: 'hold' },
      { type: 'unHold' },
      { type: 'record' },
      { type: 'stopRecord' },
      { type: 'transfer' },
      { type: 'flip' },
      { type: 'park' },
      { type: 'merge' },
      { type: 'add' },
      { type: 'keypad' },
      { type: 'hangUp' },
      { type: 'voicemail' },
      { type: 'endAndAnswer' },
      { type: 'holdAndAnswer' },
      { type: 'ignore' },
      { type: 'answer' },
      { type: 'forward' },
      { type: 'reply' },
    ];

    const { result } = renderHook(() =>
      useCallActionButtons(actions, onEffect),
    );

    expect(result.current).toMatchInlineSnapshot(`
      [
        {
          "actionType": "mute",
          "color": "secondary",
          "disabled": undefined,
          "iconSize": "medium",
          "label": "mute",
          "onClick": [Function],
          "symbol": {
            "$$typeof": Symbol(react.memo),
            "compare": null,
            "type": {
              "$$typeof": Symbol(react.forward_ref),
              "render": [Function],
            },
          },
        },
        {
          "actionType": "unmute",
          "color": "primary",
          "disabled": undefined,
          "iconSize": "medium",
          "label": "unmute",
          "onClick": [Function],
          "symbol": {
            "$$typeof": Symbol(react.memo),
            "compare": null,
            "type": {
              "$$typeof": Symbol(react.forward_ref),
              "render": [Function],
            },
          },
          "variant": "inverted",
        },
        {
          "actionType": "hold",
          "color": "secondary",
          "disabled": undefined,
          "iconSize": "medium",
          "label": "hold",
          "onClick": [Function],
          "symbol": {
            "$$typeof": Symbol(react.memo),
            "compare": null,
            "type": {
              "$$typeof": Symbol(react.forward_ref),
              "render": [Function],
            },
          },
        },
        {
          "actionType": "unHold",
          "color": "primary",
          "disabled": undefined,
          "iconSize": "medium",
          "label": "unHold",
          "onClick": [Function],
          "symbol": {
            "$$typeof": Symbol(react.memo),
            "compare": null,
            "type": {
              "$$typeof": Symbol(react.forward_ref),
              "render": [Function],
            },
          },
          "variant": "inverted",
        },
        {
          "actionType": "record",
          "color": "secondary",
          "disabled": undefined,
          "iconSize": "medium",
          "label": "record",
          "onClick": [Function],
          "symbol": {
            "$$typeof": Symbol(react.memo),
            "compare": null,
            "type": {
              "$$typeof": Symbol(react.forward_ref),
              "render": [Function],
            },
          },
        },
        {
          "actionType": "stopRecord",
          "color": "danger",
          "disabled": undefined,
          "iconSize": "medium",
          "label": "stopRecord",
          "onClick": [Function],
          "symbol": {
            "$$typeof": Symbol(react.memo),
            "compare": null,
            "type": {
              "$$typeof": Symbol(react.forward_ref),
              "render": [Function],
            },
          },
          "variant": "inverted",
        },
        {
          "actionType": "transfer",
          "color": "secondary",
          "disabled": undefined,
          "iconSize": "medium",
          "label": "transfer",
          "onClick": [Function],
          "symbol": {
            "$$typeof": Symbol(react.memo),
            "compare": null,
            "type": {
              "$$typeof": Symbol(react.forward_ref),
              "render": [Function],
            },
          },
        },
        {
          "actionType": "flip",
          "color": "secondary",
          "disabled": undefined,
          "iconSize": "medium",
          "label": "flip",
          "onClick": [Function],
          "symbol": {
            "$$typeof": Symbol(react.memo),
            "compare": null,
            "type": {
              "$$typeof": Symbol(react.forward_ref),
              "render": [Function],
            },
          },
        },
        {
          "actionType": "park",
          "color": "secondary",
          "disabled": undefined,
          "iconSize": "medium",
          "label": "park",
          "onClick": [Function],
          "symbol": {
            "$$typeof": Symbol(react.memo),
            "compare": null,
            "type": {
              "$$typeof": Symbol(react.forward_ref),
              "render": [Function],
            },
          },
        },
        {
          "actionType": "merge",
          "color": "secondary",
          "disabled": undefined,
          "iconSize": "medium",
          "label": "mergeToConference",
          "onClick": [Function],
          "symbol": {
            "$$typeof": Symbol(react.memo),
            "compare": null,
            "type": {
              "$$typeof": Symbol(react.forward_ref),
              "render": [Function],
            },
          },
          "tooltip": "mergeTooltip",
        },
        {
          "actionType": "add",
          "color": "secondary",
          "disabled": undefined,
          "iconSize": "medium",
          "label": "add",
          "onClick": [Function],
          "symbol": {
            "$$typeof": Symbol(react.memo),
            "compare": null,
            "type": {
              "$$typeof": Symbol(react.forward_ref),
              "render": [Function],
            },
          },
        },
        {
          "actionType": "keypad",
          "color": "secondary",
          "disabled": undefined,
          "iconSize": "medium",
          "label": "keypad",
          "onClick": [Function],
          "symbol": {
            "$$typeof": Symbol(react.memo),
            "compare": null,
            "type": {
              "$$typeof": Symbol(react.forward_ref),
              "render": [Function],
            },
          },
        },
        {
          "actionType": "hangUp",
          "className": "sui-call-button-end",
          "color": "danger",
          "disabled": undefined,
          "iconSize": "medium",
          "label": "end",
          "onClick": [Function],
          "symbol": {
            "$$typeof": Symbol(react.memo),
            "compare": null,
            "type": {
              "$$typeof": Symbol(react.forward_ref),
              "render": [Function],
            },
          },
          "tooltip": "endCall",
          "variant": "contained",
        },
        {
          "actionType": "voicemail",
          "color": "danger",
          "disabled": undefined,
          "iconSize": "medium",
          "label": "voicemail",
          "onClick": [Function],
          "symbol": {
            "$$typeof": Symbol(react.memo),
            "compare": null,
            "type": {
              "$$typeof": Symbol(react.forward_ref),
              "render": [Function],
            },
          },
          "variant": "contained",
        },
        {
          "Component": [Function],
          "actionType": "endAndAnswer",
          "color": "secondary",
          "disabled": undefined,
          "iconSize": "medium",
          "label": "endAndAnswer",
          "onClick": [Function],
          "symbol": {
            "$$typeof": Symbol(react.memo),
            "compare": null,
            "type": {
              "$$typeof": Symbol(react.forward_ref),
              "render": [Function],
            },
          },
        },
        {
          "Component": [Function],
          "actionType": "holdAndAnswer",
          "color": "secondary",
          "disabled": undefined,
          "iconSize": "medium",
          "label": "holdAndAnswer",
          "onClick": [Function],
          "symbol": {
            "$$typeof": Symbol(react.memo),
            "compare": null,
            "type": {
              "$$typeof": Symbol(react.forward_ref),
              "render": [Function],
            },
          },
        },
        {
          "actionType": "ignore",
          "color": "secondary",
          "disabled": undefined,
          "iconSize": "medium",
          "label": "ignore",
          "onClick": [Function],
          "symbol": {
            "$$typeof": Symbol(react.memo),
            "compare": null,
            "type": {
              "$$typeof": Symbol(react.forward_ref),
              "render": [Function],
            },
          },
        },
        {
          "actionType": "answer",
          "color": "success",
          "disabled": undefined,
          "iconSize": "medium",
          "label": "answer",
          "onClick": [Function],
          "symbol": {
            "$$typeof": Symbol(react.memo),
            "compare": null,
            "type": {
              "$$typeof": Symbol(react.forward_ref),
              "render": [Function],
            },
          },
          "variant": "contained",
        },
        {
          "actionType": "forward",
          "color": "secondary",
          "disabled": undefined,
          "iconSize": "medium",
          "label": "forward",
          "onClick": [Function],
          "symbol": {
            "$$typeof": Symbol(react.memo),
            "compare": null,
            "type": {
              "$$typeof": Symbol(react.forward_ref),
              "render": [Function],
            },
          },
        },
        {
          "actionType": "reply",
          "color": "secondary",
          "disabled": undefined,
          "iconSize": "medium",
          "label": "reply",
          "onClick": [Function],
          "symbol": {
            "$$typeof": Symbol(react.memo),
            "compare": null,
            "type": {
              "$$typeof": Symbol(react.forward_ref),
              "render": [Function],
            },
          },
        },
      ]
    `);
  });

  it('should call onEffect when button is clicked', () => {
    const actions: ICallAction[] = [{ type: 'mute' }];
    const { result } = renderHook(() =>
      useCallActionButtons(actions, onEffect),
    );

    act(() => {
      result.current[0].onClick!({ stopPropagation: vi.fn() } as any);
    });

    expect(onEffect).toHaveBeenCalledWith('mute');
  });

  it('should handle disabled and href properties', () => {
    const actions: ICallAction[] = [{ type: 'mute', disabled: true }];
    const { result } = renderHook(() =>
      useCallActionButtons(actions, onEffect),
    );

    expect(result.current).toMatchInlineSnapshot(`
      [
        {
          "actionType": "mute",
          "color": "secondary",
          "disabled": true,
          "iconSize": "medium",
          "label": "mute",
          "onClick": [Function],
          "symbol": {
            "$$typeof": Symbol(react.memo),
            "compare": null,
            "type": {
              "$$typeof": Symbol(react.forward_ref),
              "render": [Function],
            },
          },
        },
      ]
    `);
  });

  it('preserves the custom tooltip for a disabled action', () => {
    const actions: ICallAction[] = [
      {
        type: 'stopRecord',
        disabled: true,
        tooltip: 'callRecordingManagedByAdmin',
      },
    ];
    const { result } = renderHook(() =>
      useCallActionButtons(actions, onEffect),
    );

    expect(result.current[0].tooltip).toBe('callRecordingManagedByAdmin');
    expect(result.current[0].disabled).toBe(true);
  });

  it('should support custom action tooltip if provided', () => {
    const actions: ICallAction[] = [
      { type: 'record', disabled: true, tooltip: 'customTooltip' },
    ];
    const { result } = renderHook(() =>
      useCallActionButtons(actions, onEffect),
    );

    expect(result.current[0].tooltip).toBe('customTooltip');
  });

  it('shows the automatic recording hint and blocks the disabled stop action', async () => {
    const tooltip =
      'Automatic Call Recording is ON. Try to press *9 to mute the recording and *9 again to continue the recording.';
    t.mockImplementation((key) =>
      key === 'autoCallRecordingTooltip' ? tooltip : key,
    );

    const actions: ICallAction[] = [
      { type: 'stopRecord', disabled: true, tooltip },
    ];
    const { result } = renderHook(() =>
      useCallActionButtons(actions, onEffect),
    );
    const action = result.current[0];

    render(
      <CallCtrlButton
        value=""
        label={action.label}
        data-sign="stopRecord"
        disabled={action.disabled}
        menuPlacement={undefined}
        onClick={action.onClick}
        tooltip={action.tooltip}
      />,
    );

    const button = screen.getByTestId('stopRecord');
    expect(button).toBeDisabled();

    const host = button.closest('.sui-tooltip-trigger-wrapper') ?? button;
    fireEvent.mouseEnter(host);

    expect(await screen.findByText(tooltip)).toBeInTheDocument();
    fireEvent.click(button);
    expect(onEffect).not.toHaveBeenCalled();
  });
});
