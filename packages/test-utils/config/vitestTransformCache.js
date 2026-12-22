const fs = require('fs');
const path = require('path');

function collectInputs(input, files) {
  if (!fs.existsSync(input)) return;
  if (fs.statSync(input).isDirectory()) {
    for (const entry of fs.readdirSync(input, { withFileTypes: true })) {
      if (['node_modules', 'test', 'tests', '__tests__'].includes(entry.name))
        continue;
      collectInputs(path.join(input, entry.name), files);
    }
  } else if (/\.[cm]?[jt]sx?$|\.json$/.test(input)) {
    files.add(input);
  }
}

/** Track local compiler inputs that Vite cannot discover through CJS imports. */
function createVitestTransformCachePlugin({ inputs = [] } = {}) {
  return {
    name: 'test-utils:transform-cache',
    configResolved(config) {
      const files = new Set(config.configFileDependencies);
      for (const input of [__filename, ...inputs]) {
        collectInputs(path.resolve(input), files);
      }
      // preset-env can discover Browserslist settings above the package cwd.
      let directory = process.cwd();
      while (true) {
        for (const name of [
          '.browserslistrc',
          'browserslist',
          'package.json',
        ]) {
          const filename = path.join(directory, name);
          if (fs.existsSync(filename)) files.add(filename);
        }
        const parent = path.dirname(directory);
        if (parent === directory) break;
        directory = parent;
      }
      if (process.env.BROWSERSLIST_CONFIG) {
        files.add(path.resolve(process.env.BROWSERSLIST_CONFIG));
      }
      // Include external compiler sources in Vitest's persistent file hash.
      config.configFileDependencies.push(
        ...[...files].filter(
          (filename) => !config.configFileDependencies.includes(filename),
        ),
      );
    },
    configureVitest({ defineCacheKeyGenerator }) {
      const key = JSON.stringify({
        node: process.versions.node,
        BABEL_ENV: process.env.BABEL_ENV,
        BROWSERSLIST: process.env.BROWSERSLIST,
        BROWSERSLIST_ENV: process.env.BROWSERSLIST_ENV,
        BROWSERSLIST_CONFIG: process.env.BROWSERSLIST_CONFIG,
      });
      defineCacheKeyGenerator(({ id }) => {
        // Styles can depend on other files and preprocessor configuration.
        if (/\.(css|less|s[ac]ss)(?:\?|$)/.test(id)) return false;
        return key;
      });
    },
  };
}

exports.createVitestTransformCachePlugin = createVitestTransformCachePlugin;
