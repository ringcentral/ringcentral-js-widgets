import { defineBaseVitestConfig } from '@ringcentral-integration/test-utils/config/vitestHelpers.mjs';

export default defineBaseVitestConfig({
  // jest config: merge(baseConfig, {}) then roots: ['<rootDir>'] (overrides to
  // the whole package)
  include: ['**/*.{spec,test}.{js,jsx,ts,tsx}'],
});
