/**
 * Vitest counterparts of `config/jest.config.js`, `config/next-jest.config.js`
 * and `config/legacy-jest.config.js`.
 *
 * Per-package `vitest.config.ts` files should use one of the
 * `define*VitestConfig` helpers and pass their additional (merged) test config,
 * mirroring how the per-package `jest.config.js` files merge the shared base.
 */
import { createRequire } from 'module';

const require = createRequire(import.meta.url);

const { getBaseVitestConfig } = require('./getBaseVitestConfig.js');

// Preserve the two Jest setup phases while passing only Vitest options to the
// runner. Package environment setup precedes framework setup; package mocks
// and hooks follow the shared framework hooks, as they did before migration.
function mergeSetupFiles(base, config, frameworkSetupFiles = []) {
  const setupFiles = [
    base.test.setupFiles[0],
    ...(config.setupFiles || []),
    ...base.test.setupFiles.slice(1),
    ...frameworkSetupFiles,
    ...(config.setupAfterEnv || []),
  ];
  delete config.setupFiles;
  delete config.setupAfterEnv;
  return setupFiles;
}

/**
 * base config for packages that used `config/jest.config.js`
 * (jest roots: ['<rootDir>/test'])
 */
export function defineBaseVitestConfig(config = {}) {
  const base = getBaseVitestConfig({});
  const merged = { ...(config || {}) };
  const setupFiles = mergeSetupFiles(base, merged, [
    require.resolve('../scripts/testing-library.vitest.setupAfterEnv.js'),
    require.resolve('../scripts/vitest.teardown.js'),
  ]);
  const extraPlugins = (base.plugins || []).concat(merged.plugins || []);
  delete merged.plugins;
  return {
    ...base,
    plugins: extraPlugins,
    test: {
      ...base.test,
      include: ['test/**/*.{spec,test}.{js,jsx,ts,tsx}'],
      setupFiles,
      ...merged,
      coverage: { ...base.test.coverage, ...merged.coverage },
    },
  };
}

/**
 * modern (next-core) apps: same semantics as `config/next-jest.config.js`
 * (jest roots: ['<rootDir>/test'])
 */
export function defineNextVitestConfig(config = {}) {
  const base = getBaseVitestConfig({ useNextConfig: true });
  const merged = { ...(config || {}) };
  const setupFiles = mergeSetupFiles(base, merged, [
    require.resolve('../scripts/next-vitest.setupAfterEnv.ts'),
    require.resolve('../scripts/testing-library.vitest.setupAfterEnv.js'),
    require.resolve('../scripts/next-vitest.teardown.js'),
  ]);
  const extraPlugins = (base.plugins || []).concat(merged.plugins || []);
  delete merged.plugins;
  return {
    ...base,
    plugins: extraPlugins,
    test: {
      ...base.test,
      include: ['test/**/*.{spec,test}.{js,jsx,ts,tsx}'],
      setupFiles,
      ...merged,
      coverage: { ...base.test.coverage, ...merged.coverage },
    },
  };
}

/**
 * legacy (ringcentral-js-widgets) apps: same semantics as
 * `config/legacy-jest.config.js` (jest roots: ['<rootDir>/__test__'])
 */
export function defineLegacyVitestConfig(config = {}) {
  const base = getBaseVitestConfig({ reporterPrefix: 'legacy-' });
  const merged = { ...(config || {}) };
  const setupFiles = mergeSetupFiles(base, merged, [
    require.resolve('../scripts/legacy-vitest.setupAfterEnv.js'),
  ]);
  const extraPlugins = (base.plugins || []).concat(merged.plugins || []);
  delete merged.plugins;
  return {
    ...base,
    plugins: extraPlugins,
    test: {
      ...base.test,
      include: ['__test__/**/*.{spec,test}.{js,jsx,ts,tsx}'],
      setupFiles,
      ...merged,
      coverage: { ...base.test.coverage, ...merged.coverage },
    },
  };
}

/**
 * plain config for packages that used `getBaseJestConfig()` directly
 * (no jest roots restriction, no testing-library/teardown setup)
 */
export function definePlainVitestConfig(config = {}) {
  const base = getBaseVitestConfig({});
  return {
    ...base,
    test: {
      ...base.test,
      ...(config || {}),
      coverage: { ...base.test.coverage, ...config?.coverage },
    },
  };
}
