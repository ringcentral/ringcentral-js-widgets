import { render, cleanup } from '@testing-library/react';
import React from 'react';
import { vi } from 'vitest';

import TextareaWidget from './TextareaWidget';

let mockTextareaProps: Record<string, any>;

vi.mock('@ringcentral-integration/react-hooks', () => ({
  useDebouncedFieldState: () => ({
    inputValue: 'draft value',
    setInputValue: vi.fn(),
    focusInput: vi.fn(),
    blurInput: vi.fn(),
  }),
}));

vi.mock('@ringcentral/spring-ui', () => ({
  Textarea: (props: Record<string, any>) => {
    mockTextareaProps = props;
    return null;
  },
}));

describe('TextareaWidget', () => {
  afterEach(() => {
    cleanup();
    mockTextareaProps = undefined as any;
  });

  it('handles blur without an event from Spring Textarea', () => {
    const onBlur = vi.fn();

    render(
      <TextareaWidget
        id="notes"
        name="notes"
        label="Notes"
        value="draft value"
        onChange={vi.fn()}
        onBlur={onBlur}
        onFocus={vi.fn()}
        options={{}}
        schema={{ type: 'string' }}
        registry={{} as any}
      />,
    );

    expect(() => mockTextareaProps.onBlur(undefined)).not.toThrow();
    expect(onBlur).toHaveBeenCalledWith('notes', 'draft value');

    mockTextareaProps.onBlur({
      target: { value: 'updated value' },
    });
    expect(onBlur).toHaveBeenLastCalledWith('notes', 'updated value');
  });

  it('handles focus without an event from Spring Textarea', () => {
    const onFocus = vi.fn();

    render(
      <TextareaWidget
        id="notes"
        name="notes"
        label="Notes"
        value="draft value"
        onChange={vi.fn()}
        onBlur={vi.fn()}
        onFocus={onFocus}
        options={{}}
        schema={{ type: 'string' }}
        registry={{} as any}
      />,
    );

    expect(() => mockTextareaProps.onFocus(undefined)).not.toThrow();
    expect(onFocus).toHaveBeenCalledWith('notes', 'draft value');

    mockTextareaProps.onFocus({
      target: { value: 'updated value' },
    });
    expect(onFocus).toHaveBeenLastCalledWith('notes', 'updated value');
  });
});
