import { type Mock, vi } from 'vitest';

import { AudioSettings } from './AudioSettings';

describe('AudioSettings.getInputDeviceOptions', () => {
  const createSettings = () => {
    const settings = Object.create(AudioSettings.prototype) as AudioSettings & {
      _getUserMedia: Mock;
      checkDevices: Mock;
    };
    let inputDeviceId = 'old-device';

    Object.defineProperty(settings, 'inputDeviceId', {
      get: () => inputDeviceId,
    });
    settings.checkDevices = vi.fn(async () => {
      inputDeviceId = 'new-device';
    });
    settings._getUserMedia = vi.fn().mockResolvedValue({});
    (settings as any).logger = { info: vi.fn() };

    return { settings, getInputDevice: settings._getUserMedia };
  };

  it('resolves the current device after refreshing devices', async () => {
    const { settings, getInputDevice } = createSettings();

    await settings.getInputDeviceOptions();

    expect(getInputDevice).toHaveBeenCalledWith({
      deviceId: { exact: 'new-device' },
    });
  });

  it('honors an explicit temporary device override', async () => {
    const { settings, getInputDevice } = createSettings();

    await settings.getInputDeviceOptions('temporary-device');

    expect(getInputDevice).toHaveBeenCalledWith({
      deviceId: { exact: 'temporary-device' },
    });
  });

  it('stops the temporary stream after disabling automatic gain control', async () => {
    const settings = Object.create(AudioSettings.prototype) as AudioSettings;
    const stop = vi.fn();
    const getUserMedia = vi
      .spyOn(navigator.mediaDevices, 'getUserMedia')
      .mockResolvedValue({
        getTracks: () => [{ stop }],
      } as unknown as MediaStream);
    try {
      await settings.setAutoGainControl(false);

      expect(getUserMedia).toHaveBeenCalledExactlyOnceWith({
        audio: {
          autoGainControl: false,
          googAutoGainControl: false,
          googAutoGainControl2: false,
        },
      });
      expect(stop).toHaveBeenCalledOnce();
    } finally {
      getUserMedia.mockRestore();
    }
  });

  it('logs a capture failure and allows the next gain-control request', async () => {
    const settings = Object.create(AudioSettings.prototype) as AudioSettings;
    const error = new Error('Microphone unavailable');
    const stop = vi.fn();
    const getUserMedia = vi
      .spyOn(navigator.mediaDevices, 'getUserMedia')
      .mockRejectedValueOnce(error)
      .mockResolvedValueOnce({
        getTracks: () => [{ stop }],
      } as unknown as MediaStream);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      await expect(settings.setAutoGainControl(true)).resolves.toBeUndefined();
      expect(warn).toHaveBeenCalledWith('setAutoGainControl error:', error);

      await settings.setAutoGainControl(true);
      expect(getUserMedia).toHaveBeenLastCalledWith({
        audio: { autoGainControl: true },
      });
      expect(stop).toHaveBeenCalledOnce();
    } finally {
      warn.mockRestore();
      getUserMedia.mockRestore();
    }
  });
});
