import { defineNextVitestConfig } from '@ringcentral-integration/test-utils/config/vitestHelpers.mjs';

export default defineNextVitestConfig({
  // jest config: roots src/ + mock setup + app-demo-test afterEnv
  include: ['{src,test}/**/*.{spec,test}.{js,jsx,ts,tsx}'],
  setupFiles: [
    '@ringcentral-integration/mock/setup.ts',
    './test/jest.setup.ts',
  ],
  setupAfterEnv: [
    '@ringcentral-integration/app-demo-test/vitest.setupAfterEnv.ts',
    '@ringcentral-integration/app-demo-test/mocks/ui.vitest.mock.tsx',
  ],
});
