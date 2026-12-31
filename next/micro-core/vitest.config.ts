import { defineNextVitestConfig } from '@ringcentral-integration/test-utils/config/vitestHelpers.mjs';

export default defineNextVitestConfig({
  include: ['{src,test,unit}/**/*.{spec,test}.{js,jsx,ts,tsx}'],
  setupFiles: [
    '@ringcentral-integration/mock/setup.ts',
    './test/vitest.setup.ts',
  ],
  setupAfterEnv: [
    '@ringcentral-integration/app-demo-test/vitest.setupAfterEnv.ts',
    '@ringcentral-integration/app-demo-test/mocks/ui.vitest.mock.tsx',
  ],
});
