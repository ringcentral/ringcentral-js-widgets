/**
 * get enabled state of using `vi.useFakeTimers()`
 *
 * Vitest counterpart of `jestFakeTimersAreEnabled`.
 */
export function vitestFakeTimersAreEnabled() {
  try {
    // This helper is re-exported by test-utils, which the excluded Jest
    // projects also import. Keep Vitest out of that shared module graph.
    const { vi } = globalThis as {
      vi?: Pick<(typeof import('vitest'))['vi'], 'isFakeTimers'>;
    };
    return vi?.isFakeTimers() ?? false;
  } catch (e) {
    return false;
  }
}
