import * as UTIF from 'utif';
// Adjust the import path
import { vi } from 'vitest';

import {
  getTiffInfo,
  getTiffInfoWithCache,
  tiffInfoCache,
} from '../../src/utils/getTiffInfo';

vi.mock('utif', () => ({
  decode: vi.fn(),
  decodeImage: vi.fn(),
  toRGBA8: vi.fn(),
}));

describe('TIFF Image Processing', () => {
  const mockFetch = vi.fn();
  const mockUrl = 'http://example.com/image.tiff';
  const mockBuffer = new ArrayBuffer(8); // Mock buffer for testing
  const mockIFD = { width: 2, height: 2 }; // Mock IFD data
  const mockRGBA = new Uint8Array([
    255, 0, 0, 255, 0, 255, 0, 255, 0, 255, 0, 255, 0, 255, 0, 255,
  ]); // Mock RGBA data

  beforeAll(() => {
    mockFetch.mockResolvedValue({
      arrayBuffer: vi.fn().mockResolvedValueOnce(mockBuffer),
    });
    global.fetch = mockFetch;
    vi.mocked(UTIF.decode).mockReturnValue([mockIFD] as any); // Mock decode to return our IFD
    vi.mocked(UTIF.toRGBA8).mockReturnValue(mockRGBA); // Mock RGBA conversion
  });

  afterEach(() => {
    vi.clearAllMocks();
    tiffInfoCache.cache.clear?.();
  });

  test('getTiffInfo should fetch and decode TIFF image successfully', async () => {
    const result = await getTiffInfo(mockUrl);

    expect(mockFetch).toHaveBeenCalledWith(mockUrl);
    expect(result).toEqual({
      width: mockIFD.width,
      height: mockIFD.height,
      rgba: mockRGBA,
    });
    expect(UTIF.decode).toHaveBeenCalledWith(mockBuffer);
    expect(UTIF.decodeImage).toHaveBeenCalledWith(mockBuffer, mockIFD);
    expect(UTIF.toRGBA8).toHaveBeenCalledWith(mockIFD);
  });

  test('getTiffInfo should throw an error for invalid RGBA length', async () => {
    vi.mocked(UTIF.toRGBA8).mockReturnValue(new Uint8Array([255])); // Mock invalid RGBA length

    await expect(getTiffInfo(mockUrl)).rejects.toThrow(
      'Invalid RGBA data length: expected 16, got 1',
    );
  });

  test('getTiffInfoWithCache should call getTiffInfo and handle errors', async () => {
    const consoleErrorSpy = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);

    mockFetch.mockRejectedValueOnce(new Error('Network error'));

    await getTiffInfoWithCache(mockUrl);

    expect(consoleErrorSpy).toHaveBeenCalledWith(
      'Error loading or rendering TIFF:',
      expect.any(Error),
    );

    consoleErrorSpy.mockRestore();
  });

  test('getTiffInfoWithCache should cache results', async () => {
    const result = await getTiffInfoWithCache(mockUrl);

    // Call again to check if it uses cache
    const cachedResult = await getTiffInfoWithCache(mockUrl);

    expect(result).toEqual(cachedResult);
    expect(mockFetch).toHaveBeenCalledTimes(1); // Should only call fetch once
  });
});
