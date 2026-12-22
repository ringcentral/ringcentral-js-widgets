import { render, screen } from '@ringcentral-integration/test-utils';
import { fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { vi } from 'vitest';

import { SelectLineItem } from '../../components/SettingsPanel/SelectLineItem';

const getProps = () => ({
  show: true,
  name: 'testSetting',
  currentLocale: 'en-US',
  dataSign: 'testSetting',
  value: 'a',
  options: [
    { value: 'a', label: 'optionA' },
    { value: 'b', label: 'optionB' },
  ],
  onChange: vi.fn(),
});

describe('SelectLineItem', () => {
  it('emits the selected value when the selection changes', () => {
    const props = getProps();
    render(<SelectLineItem {...props} />);

    fireEvent.mouseDown(screen.getByRole('button', { name: 'optionA' }));
    fireEvent.click(screen.getByText('optionB'));

    expect(props.onChange).toHaveBeenCalledWith('b');
  });
});
