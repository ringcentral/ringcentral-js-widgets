import { defineBaseVitestConfig } from './config/vitestHelpers.mjs';

export default defineBaseVitestConfig({
  include: ['{bin,test}/**/*.{test,spec}.{js,ts,tsx}'],
  setupFiles: ['./test/fixtures/environment.setup.ts'],
  setupAfterEnv: ['./test/fixtures/framework.setup.ts'],
});
