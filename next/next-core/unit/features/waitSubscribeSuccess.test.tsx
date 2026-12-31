import { NEVER, filter, interval, of } from 'rxjs';
import { vi } from 'vitest';

import { waitSubscribeSuccess } from '../../test/lib/whenStateChange';

describe('waitSubscribeSuccess', () => {
  it('waitSubscribeSuccess should throw correct error when never emit', async () => {
    let assertionError: unknown;
    const result = await waitSubscribeSuccess(
      NEVER,
      (val) => {
        try {
          expect(val).toBe('example');
        } catch (error) {
          assertionError = error;
          throw error;
        }
      },
      { timeout: 0 },
    ).catch((error) => error);

    expect(assertionError).toBeInstanceOf(Error);
    expect(result).toBe(assertionError);
  });

  it('waitSubscribeSuccess should not throw error when never emit, but inner be pass', async () => {
    const result = await waitSubscribeSuccess(
      NEVER,
      (val) => {
        expect(true).toBeTruthy();
      },
      { timeout: 0 },
    );

    expect(result).toBeUndefined();
  });
});

describe('timer check', () => {
  test('real', async () => {
    const obs$ = interval(1000).pipe(filter((x) => x > 2));

    await waitSubscribeSuccess(obs$, (e) => {
      expect(e).toBe(3);
    });
  });
  test('fake', async () => {
    const obs$ = interval(1000).pipe(filter((x) => x > 2));

    vi.useFakeTimers();

    await waitSubscribeSuccess(obs$, (e) => {
      expect(e).toBe(3);
    });

    vi.useRealTimers();
  });
});

describe('async check', () => {
  test('async callback', async () => {
    const obs$ = of(3);

    const result = await waitSubscribeSuccess(obs$, async (e) => {
      expect(e).toBe(3);
      return 'test';
    });

    expect(result).toBe('test');
  });
});
