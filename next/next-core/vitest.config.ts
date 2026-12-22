import { defineNextVitestConfig } from '@ringcentral-integration/test-utils/config/vitestHelpers.mjs';

export default defineNextVitestConfig({
  include: ['{test,unit}/**/*.{spec,test}.{js,jsx,ts,tsx}'],
  // jest config: base roots test/ + setupFiles test/jest.setup.ts
  setupFiles: ['./test/jest.setup.ts'],
});
