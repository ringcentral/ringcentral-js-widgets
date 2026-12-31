import { defineNextVitestConfig } from '@ringcentral-integration/test-utils/config/vitestHelpers.mjs';

export default defineNextVitestConfig({
  // jest config: setupFiles mock setup; afterEnv local
  // setupAfterEnv.ts + mocks/ui.mock.tsx (no roots restriction beyond the
  // next-jest default {src,test} scan)
  include: ['{src,test,unit}/**/*.{spec,test}.{js,jsx,ts,tsx}'],
  // setupEnv.js sets the mocked server URL and client id before config loads
  setupFiles: ['./setupEnv.js', '@ringcentral-integration/mock/setup.ts'],
  setupAfterEnv: [
    './vitest.setupAfterEnv.ts',
    '@ringcentral-integration/app-demo-test/mocks/ui.vitest.mock.tsx',
  ],
});
