import { defineBaseVitestConfig } from '@ringcentral-integration/test-utils/config/vitestHelpers.mjs';

export default defineBaseVitestConfig({
  // jest config: setupFiles: ['<rootDir>/setup.ts']
  setupFiles: ['./setup.ts'],
});
