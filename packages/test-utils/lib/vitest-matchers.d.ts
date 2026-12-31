import type { TestingLibraryMatchers } from '@testing-library/jest-dom/matchers';
import type { InspectionFilter, InspectionOptions } from 'fetch-mock-v9';
import type { expect } from 'vitest';

// jest-dom 6.1 augments @vitest/expect; Vitest 5 exports its matchers directly.
declare module 'vitest' {
  interface Matchers<
    R extends void | Promise<void> = void | Promise<void>,
    T = unknown,
  > extends TestingLibraryMatchers<
    ReturnType<typeof expect.stringContaining>,
    R
  > {
    /** Matchers registered by fetch-mock-jest's runner-independent adapter. */
    toHaveFetched(filter?: InspectionFilter, options?: InspectionOptions): R;
    toHaveLastFetched(
      filter?: InspectionFilter,
      options?: InspectionOptions,
    ): R;
    toHaveNthFetched(
      n: number,
      filter?: InspectionFilter,
      options?: InspectionOptions,
    ): R;
    toHaveFetchedTimes(
      times: number,
      filter?: InspectionFilter,
      options?: InspectionOptions,
    ): R;
    toBeDone(filter?: InspectionFilter): R;
  }
}
