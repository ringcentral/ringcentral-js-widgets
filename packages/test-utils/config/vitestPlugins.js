/**
 * Shared Vite plugins for the Vitest test runner.
 *
 * These plugins mirror the Jest `transform` / `moduleNameMapper` behaviors from
 * `@ringcentral-integration/babel-settings/lib/jestTransform.js` and
 * `@ringcentral-integration/test-utils/config/getBaseJestConfig.js`, so the
 * module graph semantics stay equivalent after the Jest -> Vitest migration.
 */
const fs = require('fs');
const path = require('path');

const babel = require('@babel/core');

// node_modules packages that must be transformed (mirror of jest
// transformIgnorePatterns allowlist)
const INLINE_DEPS_RE = /node_modules\/(@rjsf|culori|@ringcentral\/spring)\//;

const JS_TS_RE = /\.(js|jsx|ts|tsx)$/;

let cachedBaseConfig = null;
let cachedNextConfig = null;

/**
 * Build the babel options used to transform all JS/TS sources.
 *
 * This mirrors `jestTransform.js` / `nextTransform.js`:
 * - base mode uses the repo root `babel.config.js` (provided by
 *   `@ringcentral-integration/babel-settings`);
 * - next mode uses `reactant-babel.config.js`.
 *
 * `modules: false` keeps ESM output because Vitest consumes ESM modules,
 * everything else stays identical to the Jest transform.
 */
// workspace roots whose sources are reactant (next-core) style modules and
// need the reactant babel config (the only one that strips TS parameter
// decorators like `@optional(...)` in ESM output); all other (legacy) sources
// keep the base babel.config.js with its design:type metadata
const REPO_ROOT = path.resolve(__dirname, '../../../');
const REACTANT_SOURCE_DIRS = ['next/next-', 'next/micro-'];

function isReactantSource(filename) {
  const rel = filename.replace(/\\/g, '/').replace(`${REPO_ROOT}/`, '');
  return REACTANT_SOURCE_DIRS.some((dir) => rel.startsWith(dir));
}

const reactantFactory = require('@ringcentral-integration/babel-settings/reactant-babel.config');
const baseFactory = require('@ringcentral-integration/babel-settings');

const apiMock = {
  // use the `babel-jest` caller name: @babel/preset-env only keeps ESM
  // output for callers it knows support ESM (an unknown caller name would
  // force CommonJS output, which the Vitest runner cannot execute)
  caller: (fn) =>
    fn({
      name: 'babel-jest',
      supportsStaticESM: true,
      supportsDynamicImport: true,
      supportsTopLevelAwait: true,
      supportsExportNamespaceFrom: true,
    }),
  cache: () => {},
};

function getBabelOptions(useNextConfig) {
  const factory = useNextConfig ? reactantFactory : baseFactory;
  // modules:false keeps ESM output for the Vitest runner (CJS output would
  // require('vitest') which vitest forbids). NOTE: do NOT add
  // targets: { node } here — with node targets preset-env keeps class
  // properties native, and the legacy-decorators + native-class-fields emit
  // hits a babel scope bug on classes declared in nested scopes
  // ("Duplicate declaration"). Without targets the class-properties
  // transform runs and the emit is correct (this is how jest ran it).
  return factory(apiMock, {
    sourceType: 'module',
    presetEnvOptions: {
      modules: false,
      // Node has native Symbol support. Babel's compatibility helper can
      // otherwise be counted as uncovered code on the first source import.
      ...(useNextConfig && { exclude: ['transform-typeof-symbol'] }),
    },
  });
}

function getBabelOptionsCached(useNextConfig, filename) {
  // reactant-style sources (next-core etc.) always use the reactant config so
  // TS parameter decorators are stripped even in ESM output
  const useReactant =
    useNextConfig || (filename ? isReactantSource(filename) : false);
  if (useReactant) {
    if (!cachedNextConfig) {
      cachedNextConfig = getBabelOptions(true);
    }
    return cachedNextConfig;
  }
  if (!cachedBaseConfig) {
    cachedBaseConfig = getBabelOptions(false);
  }
  return cachedBaseConfig;
}

/** Keep native locale requires inside Vite's TypeScript graph. */
function localeRequiresTransform(glob) {
  return {
    visitor: {
      Program(programPath) {
        programPath.unshiftContainer(
          'body',
          babel.template.statement.ast(
            `const __vitestLocaleModules = Object.fromEntries(
              Object.entries(import.meta.glob('${glob}', { eager: true }))
                .map(([filename, locale]) => [path.resolve(__dirname, filename), locale])
            );`,
          ),
        );
      },
      CallExpression(callPath) {
        const { callee, arguments: args } = callPath.node;
        if (!babel.types.isIdentifier(callee, { name: 'require' })) return;
        callPath.replaceWith(
          babel.types.memberExpression(
            babel.types.identifier('__vitestLocaleModules'),
            args[0],
            true,
          ),
        );
      },
    },
  };
}

// Files whose locale `require.context` calls are expanded from a glob:
// [absolute file path, glob relative to that file]
/** @type {Map<string, string>} */
const localeRequireGlobs = new Map();

/**
 * Transform all JS/TS sources with the same babel pipeline Jest used,
 * keeping decorator / class-properties / const-enum semantics identical.
 */
function createBabelTransformPlugin({ useNextConfig = false } = {}) {
  const plugin = {
    name: 'test-utils:babel-transform',
    enforce: 'pre',
    configureVitest({ defineCacheKeyGenerator }) {
      defineCacheKeyGenerator(({ environment, id }) => {
        // Generators are shared by all projects; only key this plugin's output.
        if (!environment.config.plugins.includes(plugin)) return undefined;
        // These transforms generate eager globs from directory contents.
        if (localeRequireGlobs.has(id)) return false;
        return `test-utils:babel-transform:${useNextConfig}`;
      });
    },
    transform(code, id) {
      if (
        process.env.DEBUG_BABEL_PLUGIN === '1' &&
        id.includes('vitest.setup')
      ) {
        // eslint-disable-next-line no-console
        console.error('[babel-transform] hit', id.slice(-40));
      }
      // Vitest adds a cache-busting query when instrumenting uncovered files.
      const filename = /[?&]vitest-uncovered-coverage=true(?:&|$)/.test(id)
        ? id.split('?')[0]
        : id;
      if (!JS_TS_RE.test(filename) || filename.startsWith('\0')) {
        return null;
      }
      if (
        filename.includes('/node_modules/') &&
        !INLINE_DEPS_RE.test(filename)
      ) {
        // mirror jestTransform `ignore`: skip node_modules except allowlist
        return null;
      }
      const options = getBabelOptionsCached(useNextConfig, filename);
      const localeGlob = localeRequireGlobs.get(filename);
      const result = babel.transformSync(code, {
        ...options,
        // Native require() bypasses Vite and reads `as const` locale sources
        // untransformed on Node 22. Eager imports preserve the synchronous
        // Translations constructor and share the runner's module identities.
        plugins: [
          ...(options.plugins || []),
          ...(localeGlob ? [() => localeRequiresTransform(localeGlob)] : []),
        ],
        filename,
        babelrc: false,
        configFile: false,
        // V8 coverage must map Babel's transformed code back to source lines,
        // including CI runs. Disabling maps reports generated helper branches.
        sourceMaps: true,
      });
      if (!result) {
        return null;
      }
      return {
        code: result.code,
        map: result.map ?? null,
      };
    },
  };
  return plugin;
}

/**
 * Replace every `loadLocale.(js|jsx|ts|tsx)` module with a mock loader,
 * mirroring `@ringcentral-integration/test-utils/mock/loadLocale.js`.
 *
 * The mock must resolve `./${currentLocale}` relative to the original module
 * directory, so the loader code is generated per file.
 */
function createLoadLocalePlugin() {
  const LOAD_LOCALE_RE = /loadLocale\.(js|jsx|ts|tsx)$/;
  const TEST_UTILS_MOCK_RE =
    /node_modules\/@ringcentral-integration\/test-utils\//;
  return {
    name: 'test-utils:load-locale-mock',
    enforce: 'pre',
    load(id) {
      if (!id || !LOAD_LOCALE_RE.test(id.split('?')[0])) {
        return null;
      }
      if (TEST_UTILS_MOCK_RE.test(id)) {
        return null;
      }
      const dir = path.dirname(id).split(path.sep).join('/');
      return `
const CANDIDATE_EXTENSIONS = ['.js', '.jsx', '.ts', '.tsx', '/index.js', '/index.jsx', '/index.ts', '/index.tsx'];

export default async function loadLocale(currentLocale = 'en-US') {
  const base = \`${dir}/\${currentLocale}\`;
  let lastError;
  for (const ext of CANDIDATE_EXTENSIONS) {
    try {
      const mod = await import(/* @vite-ignore */ \`\${base}\${ext}\`);
      return mod.default;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
};
`;
    },
  };
}

/**
 * Resolve workspace packages whose package.json `main` points to a TypeScript
 * source file (incl. subpath specifiers). Vitest would try to load them
 * natively via node (failing on directory/extension-less imports), so resolve
 * them from the repo root to force them through the vite pipeline.
 */
const WORKSPACE_TS_PACKAGES = [
  'crius',
  'i18n',
  'locale-loader',
  'locale-settings',
  'mock',
  'next-builder',
  'next-core',
  'next-integration',
  'utils',
];

function createWorkspaceTsResolverPlugin() {
  const RE = new RegExp(
    '^@ringcentral-integration/(' +
      WORKSPACE_TS_PACKAGES.join('|') +
      ')(/.*)?$',
  );
  return {
    name: 'test-utils:workspace-ts-source',
    enforce: 'pre',
    resolveId(source) {
      const match = RE.exec(source);
      if (!match) {
        return null;
      }
      // if the package resolves natively (hoisted node_modules with a working
      // entry point), leave it to normal resolution
      try {
        require.resolve(source, { paths: [REPO_ROOT] });
        return null;
      } catch (e) {
        // fall through to workspace-source resolution
      }
      const [, pkg, subpath] = match;
      const pkgPath =
        pkg === 'crius'
          ? 'crius/packages/crius'
          : `ringcentral-js-widgets/${pkg}`;
      const target = `${path.join(REPO_ROOT, pkgPath)}${subpath ?? ''}`;
      const candidates = [
        target,
        ...['.ts', '.tsx', '.js', '.jsx'].map((ext) => `${target}${ext}`),
        ...['/index.ts', '/index.tsx', '/index.js'].map(
          (ext) => `${target}${ext}`,
        ),
      ];
      for (const candidate of candidates) {
        try {
          return require.resolve(candidate, { paths: [REPO_ROOT] });
        } catch (e) {
          // try next candidate
        }
      }
      return null;
    },
  };
}

/**
 * Resolve lodash bare subpath specifiers (`lodash/isPlainObject`) to the real
 * file: node cannot import extension-less CJS subpaths natively, and deps
 * that re-export them (e.g. @ringcentral/spring-base) fail without this.
 *
 * Implemented as `transform`-independent `resolveId` AND as a catch-all for
 * native ESM imports by aliasing common subpaths at the config level.
 */
function createLodashResolverPlugin() {
  return {
    name: 'test-utils:lodash-subpath',
    enforce: 'pre',
    resolveId(source, importer) {
      const match = /^lodash\/([\w./-]+)$/.exec(source);
      if (!match) {
        return null;
      }
      try {
        return this.resolve(require.resolve(`lodash/${match[1]}`), importer, {
          skipSelf: true,
        });
      } catch (e) {
        return null;
      }
    },
  };
}

const VIRTUAL_SVG = '\0ringcentral-test-utils-mock:svgMock.js';
const VIRTUAL_FILE = '\0ringcentral-test-utils-mock:fileMock.js';
const VIRTUAL_STYLE = '\0ringcentral-test-utils-mock:styleMock.js';

/**
 * Mock svg / image / font / media / css imports the same way the Jest
 * `moduleNameMapper` did:
 * - `.svg` -> a mock React svg component
 * - binary assets -> the `'test-file-stub'` string
 * - css/less/scss -> identity-obj-proxy (class name -> key)
 */
function createAssetMockPlugin({ isPreviewMode = false } = {}) {
  return {
    name: 'test-utils:asset-mock',
    enforce: 'pre',
    resolveId(source, importer) {
      // Vite must resolve stylesheet imports and CSS url() assets itself so
      // localization screenshots contain the compiled styles and asset URLs.
      if (
        isPreviewMode &&
        (/\.(css|less|s[ac]ss)(\?|$)/.test(source) ||
          /\.(css|less|s[ac]ss)(\?|$)/.test(importer || ''))
      ) {
        return null;
      }
      if (/\.svg$/.test(source)) {
        return VIRTUAL_SVG;
      }
      if (
        /\.(jpg|jpeg|png|gif|eot|otf|webp|ttf|woff|woff2|mp4|webm|wav|mp3|m4a|aac|oga|ogg)$/.test(
          source,
        )
      ) {
        return VIRTUAL_FILE;
      }
      if (/\?(url|raw|inline)$/.test(source)) {
        return VIRTUAL_FILE;
      }
      if (/\.(css|less|scss)$/.test(source)) {
        return VIRTUAL_STYLE;
      }
      return null;
    },
    load(id) {
      if (id === VIRTUAL_SVG) {
        return `import React from 'react';

export default function SvgMock(props) {
  return React.createElement(
    'svg',
    { 'data-sign': 'mock-svg', ...props },
    React.createElement('path', { d: 'M13.498 15.148h1.805v-6.123c0-0.184 ' }),
  );
};
`;
      }
      if (id === VIRTUAL_FILE) {
        return `export default 'test-file-stub';\n`;
      }
      if (id === VIRTUAL_STYLE) {
        return `import idObj from 'identity-obj-proxy';

export default idObj;
`;
      }
      return null;
    },
  };
}

const PREVIEW_ASSET_TYPES = {
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.eot': 'application/vnd.ms-fontobject',
};

/** Capture CSS assets without depending on Vite's dev server in the viewer. */
function inlinePreviewAssets(css, config) {
  return css.replace(/\burl\(\s*(['"]?)([^'")]+)\1\s*\)/g, (match, _, url) => {
    if (/^(?:[a-z]+:|\/\/|#)/i.test(url)) return match;
    const pathname = decodeURIComponent(url.split(/[?#]/)[0]);
    const filename = pathname.startsWith('/@fs/')
      ? path.resolve(path.sep, pathname.slice('/@fs/'.length))
      : path.resolve(config.root, pathname.replace(/^\//, ''));
    const publicFile = path.resolve(
      config.publicDir || config.root,
      pathname.replace(/^\//, ''),
    );
    const source = fs.existsSync(filename) ? filename : publicFile;
    if (!fs.existsSync(source) || !fs.statSync(source).isFile()) return match;
    const type =
      PREVIEW_ASSET_TYPES[path.extname(source).toLowerCase()] ||
      'application/octet-stream';
    const fragment = url.includes('#') ? url.slice(url.indexOf('#')) : '';
    return `url("data:${type};base64,${fs.readFileSync(source).toString('base64')}${fragment}")`;
  });
}

/** Keep preview styles and their exports usable outside the Vite dev server. */
function createPreviewStylePlugin() {
  let config;
  return {
    name: 'test-utils:preview-style-exports',
    enforce: 'post',
    configResolved(resolved) {
      config = resolved;
    },
    transform(code, id) {
      if (!/\.(css|less|s[ac]ss)$/.test(id)) return null;
      // Vite emits the injected CSS as a JSON string in its stylesheet module.
      // The separate jest-preview viewer cannot serve /@fs/ asset URLs.
      const transformed = code.replace(
        /(\bconst\s+__vite__css\s*=\s*)("(?:[^"\\]|\\.)*")/,
        (_, declaration, css) =>
          declaration +
          JSON.stringify(inlinePreviewAssets(JSON.parse(css), config)),
      );
      const hasDefaultExport = /(?:^|\n)\s*export\s+default\b/.test(
        transformed,
      );
      return {
        code: hasDefaultExport
          ? transformed
          : `${transformed}\nexport default {};`,
        map: null,
      };
    },
  };
}

module.exports = {
  createBabelTransformPlugin,
  createLoadLocalePlugin,
  createAssetMockPlugin,
  createPreviewStylePlugin,
  createLodashResolverPlugin,
  createWorkspaceTsResolverPlugin,
};
