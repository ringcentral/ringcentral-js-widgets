/**
 * Base Vitest config provide for next and legacy tests.
 *
 * This is the Vitest counterpart of `getBaseJestConfig.js`. It intentionally
 * keeps the Jest semantics (per the Jest 30 -> Vitest 5 migration guide):
 * - jsdom environment;
 * - globals enabled (describe/test/expect available without imports);
 * - mocks NOT auto cleared/reset between tests (Vitest 5 defaults would clear);
 * - Jest-like fake timers defaults (fake nextTick/queueMicrotask, 100k loop
 *   limit);
 * - the same babel transform pipeline, module mocks and setup scripts.
 */
const fs = require('fs');
const path = require('path');
const { getReporters } = require('./ciReporters');
const {
  createPreserveRuntimeNamesPlugin,
} = require('./preserveRuntimeNamesPlugin');
const { createVitestTransformCachePlugin } = require('./vitestTransformCache');

// workspace packages whose package.json `main` points to a TypeScript
// source file; vitest would try to load them natively via node (failing on
// directory/extension-less imports), so alias the bare specifier to the
// resolved file to force them through the vite pipeline
const TS_MAIN_PACKAGES = [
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

const {
  createBabelTransformPlugin,
  createLoadLocalePlugin,
  createAssetMockPlugin,
  createPreviewStylePlugin,
  createLodashResolverPlugin,
  createWorkspaceTsResolverPlugin,
} = require('./vitestPlugins');

const __CI__ = process.argv.includes('--ci') || process.env.VITEST_CI === '1';
const isPreviewMode =
  process.env.L10N_CAPTURE === '1' || process.env.PREVIEW === 'true';

const scriptsDir = path.resolve(__dirname, '../scripts');

function getPreviewStyleConfig({
  projectRoot = process.cwd(),
  workspaceRoot = path.resolve(__dirname, '../../..'),
} = {}) {
  // The localization CLI prepares its Sass cache at the repository root;
  // manual package previews can provide a package-local cache instead.
  const sassConfig = [
    path.join(
      projectRoot,
      'node_modules/.cache/jest-preview/cache-sass-load-paths.config',
    ),
    path.resolve(
      workspaceRoot,
      'node_modules/.cache/jest-preview/cache-sass-load-paths.config',
    ),
  ].find((filename) => fs.existsSync(filename));
  const loadPaths = [
    path.join(projectRoot, 'node_modules'),
    path.join(workspaceRoot, 'node_modules'),
    ...(sassConfig ? JSON.parse(fs.readFileSync(sassConfig, 'utf8')) : []),
  ];
  return {
    preprocessorOptions: {
      scss: { api: 'modern', loadPaths },
      sass: { api: 'modern', loadPaths },
    },
  };
}

// NOTE: @ringcentral/sdk / @rc-ex/* are intentionally NOT inlined: bundling
// them (and their node-fetch dependency) in the jsdom client environment
// externalizes node builtins (stream/buffer/http) and breaks their module
// initialization; jest loaded them natively, which works fine here too.
const OPTIMIZER_INCLUDE = [
  '@rc-ex/ws',
  '@rjsf/**',
  'culori',
  // bundled ESM deps re-require these at runtime (vite-node throws
  // "Dynamic require of X is not supported" and native ESM cannot resolve
  // extension-less CJS subpaths like lodash/isPlainObject unless bundled)
  'react',
  'react-dom',
  'react/jsx-runtime',
  'lodash/**',
  'lodash',
];

/**
 * base vitest config provide for new and legacy tests
 */
const getBaseVitestConfig = ({
  reporterPrefix = '',
  useNextConfig = false,
} = {}) => ({
  // Babel owns syntax transforms to preserve Jest's decorator semantics.
  // The test-only plugin below preserves names through Vite's define pass.
  esbuild: false,
  // disable vite dep scanning/optimization: the client-env scanner would run
  // esbuild directly on workspace sources and fail on decorator syntax
  optimizeDeps: {
    noDiscovery: true,
    include: [],
  },
  ...(isPreviewMode ? { css: getPreviewStyleConfig() } : {}),
  plugins: [
    createVitestTransformCachePlugin({
      inputs: [
        __dirname,
        path.dirname(
          require.resolve('@ringcentral-integration/babel-settings'),
        ),
      ],
    }),
    createWorkspaceTsResolverPlugin(),
    createLodashResolverPlugin(),
    createAssetMockPlugin({ isPreviewMode }),
    createLoadLocalePlugin(),
    createBabelTransformPlugin({ useNextConfig }),
    createPreserveRuntimeNamesPlugin(),
    ...(isPreviewMode ? [createPreviewStylePlugin()] : []),
  ],
  resolve: {
    noExternal: ['@ringcentral/spring-ui'],
    // mirror jest testEnvironmentOptions.customExportConditions
    // ['node', 'require', 'default']: resolve deps through their CommonJS
    // entries the same way jest did; packages that only resolve ESM entries
    // via the `module` condition (or have broken ESM builds) are aliased to
    // their CJS entry below
    conditions: ['module'],
    alias: [
      ...(isPreviewMode ? [{ find: /^~/, replacement: '' }] : []),
      {
        find: /^@rc-ex\/ws$/,
        replacement: path.resolve(__dirname, '../mock/webSocketExtension.mjs'),
      },
      // node builtins shadowed by same-named packages in node_modules;
      // jest resolved them as builtins first, mirror that with `node:` URLs
      { find: /^crypto$/, replacement: 'node:crypto' },
      { find: /^util$/, replacement: 'node:util' },
      { find: /^path$/, replacement: 'node:path' },
      { find: /^buffer$/, replacement: 'node:buffer' },
      { find: /^events$/, replacement: 'node:events' },
      { find: /^http$/, replacement: 'node:http' },
      { find: /^url$/, replacement: 'node:url' },
      { find: /^assert$/, replacement: 'node:assert' },
      { find: /^string_decoder$/, replacement: 'node:string_decoder' },
      { find: /^querystring$/, replacement: 'node:querystring' },
      { find: /^child_process$/, replacement: 'node:child_process' },
      { find: /^process$/, replacement: 'node:process' },
      // Package resolutions (same as jest moduleNameMapper)
      { find: /^axios$/, replacement: require.resolve('axios') },
      {
        find: /^serialize-error$/,
        replacement: require.resolve('serialize-error'),
      },
      // resolve CJS entries like jest's customExportConditions did:
      // - yargs: the ESM wrapper double-wraps the default export under vite
      //   interop
      // - @ringcentral/juno: its ESM entry only resolves via the `module`
      //   condition (same effect as jest loading the CJS main)
      // - reactant-share: its ESM build has broken relative imports into
      //   nested node_modules (hoisted away by yarn), jest loaded the CJS main
      { find: /^yargs$/, replacement: require.resolve('yargs') },
      {
        find: /^@ringcentral\/juno$/,
        replacement: require.resolve('@ringcentral/juno'),
      },
      // native ESM loads of deps re-exporting lodash subpaths
      // (e.g. @ringcentral/spring-base) cannot resolve extension-less CJS
      // subpaths; point the common ones at the real files
      ...['isPlainObject', 'omit', 'pick', 'camelCase', 'mapValues'].flatMap(
        (sub) => {
          try {
            return [
              {
                find: new RegExp(`^lodash/${sub}$`),
                replacement: require.resolve(`lodash/${sub}`),
              },
            ];
          } catch (e) {
            return [];
          }
        },
      ),
      // resolve isomorphic-ws to the mock-socket WebSocket used by
      // WebSocketMock (jest-websocket-mock server) so WS subscriptions stay
      // inside the mock registry
      {
        find: /^isomorphic-ws$/,
        replacement: path.join(
          path.dirname(
            require.resolve('@ringcentral-integration/test-utils/package.json'),
          ),
          'mock/isomorphicWsMock.cjs',
        ),
      },
      {
        find: /^reactant-share$/,
        replacement: require.resolve('reactant-share'),
      },
    ],
  },
  test: {
    // Reuse Babel/Vite output across separate package-local test runs.
    fsModuleCache: true,
    // same discovery set as jest testMatch `**/?(*.)+(spec|test).[jt]s?(x)`
    include: ['**/*.{spec,test}.{js,jsx,ts,tsx}'],
    environment: 'jsdom',
    // jest-environment-jsdom defaults to http://localhost/; vitest uses
    // http://localhost:3000 which breaks URL origin assertions
    environmentOptions: {
      jsdom: {
        url: 'http://localhost/',
      },
    },
    globals: true,
    css: isPreviewMode,
    // keep jest semantics: do not auto clear/reset/restore mocks
    clearMocks: false,
    mockReset: false,
    restoreMocks: false,
    unstubEnvs: false,
    unstubGlobals: false,
    testTimeout: __CI__ ? 120 * 1000 : 30 * 1000,
    hookTimeout: __CI__ ? 120 * 1000 : 30 * 1000,
    sequence: {
      hooks: 'list',
      setupFiles: 'list',
    },
    globalSetup: path.join(scriptsDir, 'vitest.global-setup.js'),
    // Threads support faking nextTick to preserve the existing timer behavior.
    // Forks cannot mock process.nextTick.
    pool: 'threads',
    // jest modern fake timers: fake nextTick/queueMicrotask, loopLimit 100000
    fakeTimers: {
      loopLimit: 100000,
      toFake: [
        'setTimeout',
        'clearTimeout',
        'setInterval',
        'clearInterval',
        'setImmediate',
        'clearImmediate',
        'Date',
        'nextTick',
        'queueMicrotask',
        'performance',
        'requestAnimationFrame',
        'cancelAnimationFrame',
        'requestIdleCallback',
        'cancelIdleCallback',
        'hrtime',
      ],
    },
    // Preserve transformed ESM dependencies through the dependency optimizer.
    // JSDOM uses the Vite client environment, so both optimizer profiles share
    // the same include list.
    deps: {
      optimizer: {
        ssr: {
          enabled: true,
          include: OPTIMIZER_INCLUDE,
          exclude: ['react-virtuoso', 'mock-socket', 'hyperid', 'events'],
        },
        client: {
          enabled: true,
          include: OPTIMIZER_INCLUDE,
          exclude: ['react-virtuoso', 'mock-socket', 'hyperid', 'events'],
          esbuildOptions: {
            platform: 'node',
          },
        },
      },
    },
    setupFiles: [
      path.join(scriptsDir, 'vitest.setup.ts'),
      ...(process.env.TESTING_MCP
        ? [path.join(scriptsDir, 'testing-mcp.vitest.setupAfterEnv.ts')]
        : []),
      ...(process.env.MOCK_MCP
        ? [path.join(scriptsDir, 'mock-mcp.vitest.setupAfterEnv.ts')]
        : []),
      path.join(scriptsDir, 'vitest.setupAfterEnv.js'),
    ],
    reporters: getReporters(reporterPrefix),
    coverage: {
      // Jest instruments loaded workspace sources outside the app root.
      allowExternal: true,
      provider: 'istanbul',
      reportOnFailure: __CI__,
      reporter: ['json', 'lcov', 'text', 'clover'],
    },
  },
});

exports.getReporters = getReporters;
exports.getBaseVitestConfig = getBaseVitestConfig;
exports.getPreviewStyleConfig = getPreviewStyleConfig;
exports.__CI__ = __CI__;
exports.isPreviewMode = isPreviewMode;
