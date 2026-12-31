import { defineNextVitestConfig } from '@ringcentral-integration/test-utils/config/vitestHelpers.mjs';

export default defineNextVitestConfig({
  // jest config: roots: ['<rootDir>/src'] + base roots test/; setupFiles
  // test/jest.setup.ts
  include: ['{src,test}/**/*.{spec,test}.{js,jsx,ts,tsx}'],
  setupFiles: ['./test/jest.setup.ts'],
});
