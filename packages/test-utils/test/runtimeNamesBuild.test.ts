import { spawnSync } from 'node:child_process';
import {
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const packageDirectory = dirname(dirname(fileURLToPath(import.meta.url)));
const root = join(packageDirectory, '../..');

it('leaves production bundles and source maps identical with the test plugin present', () => {
  const project = realpathSync(
    mkdtempSync(join(tmpdir(), 'vite-production-names-')),
  );
  try {
    symlinkSync(join(root, 'node_modules'), join(project, 'node_modules'));
    writeFileSync(join(project, 'package.json'), '{"private":true}');
    writeFileSync(
      join(project, 'entry.js'),
      `const NamedModule = function NamedModule() {};
export const runtimeName = NamedModule.name;
export const nodeEnv = process.env.NODE_ENV;`,
    );
    writeFileSync(
      join(project, 'build.mjs'),
      `import assert from 'node:assert/strict';
import { build } from 'vite';
import { createPreserveRuntimeNamesPlugin } from ${JSON.stringify(join(packageDirectory, 'config/preserveRuntimeNamesPlugin.js'))};

const config = {
  root: ${JSON.stringify(project)},
  configFile: false,
  logLevel: 'silent',
  // Exercise the setting that previously activated the global Vite patch.
  esbuild: false,
  test: {},
  build: {
    write: false,
    minify: false,
    sourcemap: true,
    rollupOptions: {
      input: ${JSON.stringify(join(project, 'entry.js'))},
      preserveEntrySignatures: 'strict',
      output: { entryFileNames: 'entry.js' },
    },
  },
};
const baseline = await build(config);
const candidate = await build({ ...config, plugins: [createPreserveRuntimeNamesPlugin()] });
const artifacts = (result) => result.output.map((file) => ({
  name: file.fileName,
  source: file.type === 'chunk' ? file.code : file.source,
}));
assert.deepEqual(artifacts(candidate), artifacts(baseline));
const load = (result) => import('data:text/javascript;base64,' + Buffer.from(
  result.output.find((file) => file.type === 'chunk').code,
).toString('base64'));
const original = await load(baseline);
const actual = await load(candidate);
assert.equal(actual.runtimeName, original.runtimeName);
assert.equal(actual.nodeEnv, 'production');
console.log('Production bundles, maps and runtime exports are identical.');`,
    );
    const result = spawnSync(process.execPath, [join(project, 'build.mjs')], {
      cwd: project,
      encoding: 'utf8',
      timeout: 30000,
      env: {
        ...process.env,
        NODE_ENV: 'production',
        // Production builds must be excluded even inside a Vitest process.
        VITEST: 'true',
      },
    });
    if (result.status !== 0)
      throw new Error(
        result.error?.message || `${result.stdout}\n${result.stderr}`,
      );
    expect(result.stdout).toContain(
      'Production bundles, maps and runtime exports are identical.',
    );
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
}, 60000);
