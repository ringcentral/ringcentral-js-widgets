'use strict';

/**
 * TypeScript 7.0 ships a native `tsc` but no JavaScript compiler API.
 * Tools such as typescript-eslint, ts-node, tsquery, and ts-jest still import
 * `typescript` for that API. Re-export `@typescript/typescript6` from the
 * `typescript` package entry while leaving the 7.0.2 `tsc` binary in place.
 */
const fs = require('fs');
const path = require('path');

function resolvePackageRoot(packageName) {
  const packageJsonPath = require.resolve(`${packageName}/package.json`);
  return path.dirname(packageJsonPath);
}

function main() {
  let typescriptRoot;
  let typescript6Root;
  try {
    typescriptRoot = resolvePackageRoot('typescript');
    typescript6Root = resolvePackageRoot('@typescript/typescript6');
  } catch (error) {
    console.warn(
      '[shim-typescript-compiler-api] skipped:',
      error && error.message,
    );
    return;
  }

  const typescriptPkgPath = path.join(typescriptRoot, 'package.json');
  const typescriptPkg = JSON.parse(fs.readFileSync(typescriptPkgPath, 'utf8'));

  if (!String(typescriptPkg.version).startsWith('7.')) {
    return;
  }

  const shimFileName = 'compat-api.cjs';
  const shimDtsFileName = 'compat-api.d.ts';
  const shimPath = path.join(typescriptRoot, 'lib', shimFileName);
  const shimDtsPath = path.join(typescriptRoot, 'lib', shimDtsFileName);
  const relativeTypescript6 = path
    .relative(path.join(typescriptRoot, 'lib'), typescript6Root)
    .split(path.sep)
    .join('/');

  fs.mkdirSync(path.dirname(shimPath), { recursive: true });
  fs.writeFileSync(
    shimPath,
    `'use strict';\nmodule.exports = require('${relativeTypescript6}');\n`,
  );
  fs.writeFileSync(
    shimDtsPath,
    `export * from '${relativeTypescript6}';\nexport { default } from '${relativeTypescript6}';\n`,
  );

  typescriptPkg.main = `./lib/${shimFileName}`;
  typescriptPkg.types = `./lib/${shimDtsFileName}`;
  typescriptPkg.exports = typescriptPkg.exports || {};
  typescriptPkg.exports['.'] = {
    types: `./lib/${shimDtsFileName}`,
    default: `./lib/${shimFileName}`,
  };

  fs.writeFileSync(
    typescriptPkgPath,
    `${JSON.stringify(typescriptPkg, null, 2)}\n`,
  );
}

main();
