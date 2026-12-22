import { defineBaseVitestConfig } from '@ringcentral-integration/test-utils/config/vitestHelpers.mjs';

export default defineBaseVitestConfig({
  // jest config: roots: ['<rootDir>/lib'] merged (appended) with the base
  // config's roots ['<rootDir>/test']
  include: ['{lib,test}/**/*.{spec,test}.{js,jsx,ts,tsx}'],
  setupFiles: ['./test/jest.setup.ts'],
});
