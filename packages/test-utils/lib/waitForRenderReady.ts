import { act } from '@testing-library/react';

/**
 * Wait for React rendering work before an action that needs updated bindings.
 *
 * @example
 *
 * ```ts
 * vi.useFakeTimers();
 *
 * // some action you want to trigger
 *
 * await waitForRenderReady();
 * await vi.runOnlyPendingTimersAsync();
 * vi.useRealTimers();
 * ```
 */
export const waitForRenderReady = () => act(() => Promise.resolve());
