import { defineNextVitestConfig } from '@ringcentral-integration/test-utils/config/vitestHelpers.mjs';

export default defineNextVitestConfig({
  include: ['{test,unit}/**/*.{spec,test}.{js,jsx,ts,tsx}'],
});
