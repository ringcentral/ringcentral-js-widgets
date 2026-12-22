import type { TestUserConfig, ViteUserConfig } from 'vitest/config';

/** Test options merged with the shared transform and setup pipeline. */
export type SharedVitestOptions = TestUserConfig & {
  plugins?: ViteUserConfig['plugins'];
  /** App framework hooks registered after the shared framework hooks. */
  setupAfterEnv?: string[];
};

export function defineBaseVitestConfig(
  config?: SharedVitestOptions,
): ViteUserConfig;

export function defineNextVitestConfig(
  config?: SharedVitestOptions,
): ViteUserConfig;

export function defineLegacyVitestConfig(
  config?: SharedVitestOptions,
): ViteUserConfig;

export function definePlainVitestConfig(
  config?: SharedVitestOptions,
): ViteUserConfig;
