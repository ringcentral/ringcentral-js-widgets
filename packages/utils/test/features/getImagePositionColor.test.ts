import { vi } from 'vitest';

import { getImagePositionColor } from '../../src/utils/getImagePositionColor';
import { loadImage } from '../../src/utils/loadImage';

vi.mock('../../src/utils/loadImage', () => ({
  loadImage: vi.fn().mockResolvedValue({ remove: vi.fn() }),
}));

describe('getImagePositionColor', () => {
  it('should return the color at the specified position', async () => {
    // Mock the necessary functions and objects
    const ctx = {
      getImageData: vi.fn().mockReturnValue({
        // red
        data: [255, 0, 0],
      }),
      drawImage: vi.fn(),
    };

    const canvas = {
      width: 300,
      height: 300,
      remove: vi.fn(),
      getContext: vi.fn().mockReturnValue(ctx),
    };

    vi.spyOn(document, 'createElement').mockReturnValue(canvas as any);

    // Call the function with a mock URL and position
    const color = await getImagePositionColor('mock-url', { x: 10, y: 20 });

    // Assert the expected color value
    expect(color).toBe('#ff0000');

    // Assert that the necessary functions and objects were called with the correct arguments
    expect(loadImage).toHaveBeenCalledWith('mock-url');
    expect(document.createElement).toHaveBeenCalledWith('canvas');
    expect(canvas.getContext).toHaveBeenCalledWith('2d');
    await Promise.resolve();
    expect(ctx.drawImage).toHaveBeenCalledWith(
      expect.anything(),
      0,
      0,
      300,
      300,
    );
    expect(ctx.getImageData).toHaveBeenCalledWith(10, 20, 1, 1);
    expect(canvas.remove).toHaveBeenCalled();
    expect((await loadImage('12')).remove).toHaveBeenCalled();
  });

  it('should return "#FFF" when an error occurs', async () => {
    vi.spyOn(document, 'createElement').mockImplementation(() => {
      throw new Error('mock error');
    });
    // Call the function with a mock URL and position
    const color = await getImagePositionColor('mock-url', { x: 10, y: 20 });

    // Assert the expected color value
    expect(color).toBe('#FFF');
  });
});
