import { render, screen } from '@ringcentral-integration/test-utils';
import { fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { vi } from 'vitest';

import { VolumeSlider } from '../../components/AudioSettingsPanel/VolumeSlider';
import { VolumeSlider as VolumeSliderV2 } from '../../components/AudioSettingsPanelV2/components/VolumeSlider';

describe('VolumeSlider', () => {
  it('converts the slider percent value back to a volume value', () => {
    const onChange = vi.fn();
    render(<VolumeSlider volume={0.5} onChange={onChange} />);

    fireEvent.keyDown(screen.getByRole('slider'), { key: 'ArrowRight' });

    expect(onChange).toHaveBeenCalledWith(0.6);
  });
});

describe('VolumeSliderV2', () => {
  it('converts the slider percent value back to a volume value', () => {
    const onChange = vi.fn();
    render(
      <VolumeSliderV2 dataSign="volume" volume={0.5} onChange={onChange} />,
    );

    fireEvent.keyDown(screen.getByRole('slider'), { key: 'ArrowRight' });

    expect(onChange).toHaveBeenCalledWith(0.6);
  });
});
