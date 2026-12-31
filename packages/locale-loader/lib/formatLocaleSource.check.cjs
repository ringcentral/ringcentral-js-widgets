#!/usr/bin/env node
require('@ringcentral-integration/babel-settings/lib/register.js');

const formatLocaleSource =
  require('./formatLocaleSource.ts').default ||
  require('./formatLocaleSource.ts');

(async () => {
  const output = await formatLocaleSource(
    'en-GB.ts',
    'export default { hello: "world" };',
  );

  if (!output.includes("hello: 'world'")) {
    throw new Error(`oxfmt did not format locale source:\n${output}`);
  }

  try {
    await formatLocaleSource('en-GB.ts', 'export default {');
    throw new Error('expected parse failure');
  } catch (error) {
    if (
      !(error instanceof Error) ||
      !error.message.includes('Failed to format en-GB.ts')
    ) {
      throw error;
    }
  }

  console.log('formatLocaleSource in-process oxfmt ok');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
