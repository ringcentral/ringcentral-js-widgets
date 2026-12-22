import { defineNextVitestConfig } from '@ringcentral-integration/test-utils/config/vitestHelpers.mjs';

export default defineNextVitestConfig({
  include: ['{src,test}/**/*.{spec,test}.{js,jsx,ts,tsx}'],
  setupFiles: [
    '@ringcentral-integration/mock/setup.ts',
    './test/vitest.setup.ts',
  ],
});
