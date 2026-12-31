import { definePlainVitestConfig } from '@ringcentral-integration/test-utils/config/vitestHelpers.mjs';
import { coverageConfigDefaults } from 'vitest/config';

const config = definePlainVitestConfig();

export default {
  ...config,
  server: {
    ...config.server,
    watch: { ignored: ['**/localization/**', '**/testData/**'] },
  },
  test: {
    ...config.test,
    coverage: {
      ...config.test?.coverage,
      exclude: [
        ...coverageConfigDefaults.exclude,
        '**/node_modules/**',
        '**/testData/**',
      ],
    },
  },
};
