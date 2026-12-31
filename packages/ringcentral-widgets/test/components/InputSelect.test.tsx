import { render, screen } from '@ringcentral-integration/test-utils';
import { fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { vi } from 'vitest';

import InputSelect from '../../components/InputSelect/InputSelect';

describe('InputSelect', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('updates the input value and debounces onChange', () => {
    const onChange = vi.fn().mockResolvedValue(undefined);
    render(<InputSelect subject="" onChange={onChange} label="Subject" />);

    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: 'hello' } });

    expect((input as HTMLInputElement).value).toBe('hello');

    vi.advanceTimersByTime(500);

    expect(onChange).toHaveBeenCalledWith('hello');
  });
});
