#!/usr/bin/env node
/**
 * Add an `exports` map to lodash's package.json.
 *
 * Vitest's jsdom environment loads some bundled deps through node's native ESM
 * loader, which cannot resolve extension-less CommonJS subpaths like
 * `lodash/isPlainObject`. An exports map (`lodash/isPlainObject` ->
 * `./isPlainObject.js`) makes those loads resolvable. Additive only: CJS
 * require behavior is unchanged.
 */
const fs = require('fs');
const path = require('path');

const lodashPkgPath = require.resolve('lodash/package.json', {
  paths: [__dirname],
});
const pkg = JSON.parse(fs.readFileSync(lodashPkgPath, 'utf8'));
if (!pkg.exports) {
  pkg.exports = {
    '.': './index.js',
    './package.json': './package.json',
    './*.js': './*.js',
    './*': './*.js',
  };
  fs.writeFileSync(lodashPkgPath, JSON.stringify(pkg, null, 2) + '\n');
  // eslint-disable-next-line no-console
  console.log('patched lodash exports map');
}
