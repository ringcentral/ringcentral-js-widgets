import { vi } from 'vitest';

import { AudioSettings } from '../../src/app/services/AudioSettings/AudioSettings';

describe('AudioSettings browser permission request', () => {
  const getUserMedia = vi.fn();
  let hasFocus: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    getUserMedia.mockResolvedValue({
      getTracks: () => [],
    });
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia },
    });
    hasFocus = vi.spyOn(document, 'hasFocus');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    getUserMedia.mockReset();
  });

  function createAudioSettings() {
    const audioSettings = Object.create(
      AudioSettings.prototype,
    ) as AudioSettings & {
      _onGetUserMediaSuccess: ReturnType<typeof vi.fn>;
      checkDevices: ReturnType<typeof vi.fn>;
      logger: {
        log: ReturnType<typeof vi.fn>;
        error: ReturnType<typeof vi.fn>;
      };
    };
    audioSettings._onGetUserMediaSuccess = vi.fn().mockResolvedValue(undefined);
    audioSettings.checkDevices = vi.fn().mockResolvedValue(undefined);
    audioSettings.logger = {
      log: vi.fn(),
      error: vi.fn(),
    };
    return audioSettings;
  }

  test('does not request permission from clients that are not focused', async () => {
    hasFocus.mockReturnValue(false);
    const audioSettings = createAudioSettings();
    const ensureGetUserMediaPermission = vi.spyOn(
      audioSettings,
      'ensureGetUserMediaPermission',
    );

    await (audioSettings as any).requestUserMediaPermission();

    expect(ensureGetUserMediaPermission).not.toHaveBeenCalled();
    expect(audioSettings.logger.log).toHaveBeenCalledWith(
      'auto prompt requires document focus, not focus tab, skip prompt to avoid prompt promise blocking',
    );
  });

  test('requests permission from the focused client', async () => {
    hasFocus.mockReturnValue(true);
    const audioSettings = createAudioSettings();
    vi.spyOn(audioSettings, 'markAutoPrompted').mockResolvedValue(undefined);
    const ensureGetUserMediaPermission = vi
      .spyOn(audioSettings, 'ensureGetUserMediaPermission')
      .mockResolvedValue(undefined);

    await (audioSettings as any).requestUserMediaPermission();

    expect(ensureGetUserMediaPermission).toHaveBeenCalledOnce();
  });

  test('does not request browser permission when the tab is not focused', async () => {
    hasFocus.mockReturnValue(false);
    const audioSettings = createAudioSettings();

    await audioSettings.ensureGetUserMediaPermission();

    expect(getUserMedia).not.toHaveBeenCalled();
    expect(audioSettings._onGetUserMediaSuccess).not.toHaveBeenCalled();
    expect(audioSettings.checkDevices).not.toHaveBeenCalled();
  });

  test('requests browser permission from the focused tab', async () => {
    hasFocus.mockReturnValue(true);
    const audioSettings = createAudioSettings();

    await audioSettings.ensureGetUserMediaPermission();

    expect(getUserMedia).toHaveBeenCalledWith({ audio: true });
    expect(audioSettings._onGetUserMediaSuccess).toHaveBeenCalledOnce();
    expect(audioSettings.checkDevices).toHaveBeenCalledOnce();
  });
});
