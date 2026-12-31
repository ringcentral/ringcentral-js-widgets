import { defineNextVitestConfig } from '@ringcentral-integration/test-utils/config/vitestHelpers.mjs';

export default defineNextVitestConfig({
  // jest config: roots ['<rootDir>/components']
  include: ['{components,test,unit}/**/*.{spec,test}.{js,jsx,ts,tsx}'],
});
