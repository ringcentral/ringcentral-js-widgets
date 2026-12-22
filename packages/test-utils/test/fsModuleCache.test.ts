import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

import { createBabelTransformPlugin } from '../config/vitestPlugins';

const packageDirectory = dirname(dirname(fileURLToPath(import.meta.url)));
const root = join(packageDirectory, '../..');

it('reuses transforms across processes and invalidates changed compiler inputs, profiles, environment and sources', () => {
  const project = realpathSync(mkdtempSync(join(tmpdir(), 'vitest-fs-cache-')));
  const subject = join(project, 'subject.ts');
  const uncovered = join(project, 'uncovered.ts');
  const compiler = join(project, 'compiler.json');
  const transforms = join(project, 'transforms.log');
  const executions = join(project, 'executions.log');
  const report = join(project, 'result.json');
  try {
    symlinkSync(join(root, 'node_modules'), join(project, 'node_modules'));
    writeFileSync(join(project, 'package.json'), '{"private":true}');
    writeFileSync(compiler, JSON.stringify({ value: 'first' }));
    writeFileSync(subject, "export const value: string = '__VALUE__';\n");
    writeFileSync(uncovered, 'export const value: number = 0;\n');
    writeFileSync(
      join(project, 'subject.test.ts'),
      `import { appendFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { value } from './subject';
it('executes assertions even when transforms are cached', () => {
  appendFileSync(${JSON.stringify(executions)}, 'executed\\n');
  expect(value).toBe(process.env.EXPECTED_VALUE);
});`,
    );
    writeFileSync(
      join(project, 'vitest.config.mjs'),
      `import { appendFileSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { defineBaseVitestConfig, defineNextVitestConfig } from ${JSON.stringify(join(packageDirectory, 'config/vitestHelpers.mjs'))};
const { createVitestTransformCachePlugin } = createRequire(import.meta.url)(${JSON.stringify(join(packageDirectory, 'config/vitestTransformCache.js'))});
const defineConfig = process.env.CACHE_PROFILE === 'base' ? defineBaseVitestConfig : defineNextVitestConfig;
const config = defineConfig({
  environment: 'node', include: ['subject.test.ts'], maxWorkers: 1,
  reporters: ['json'], outputFile: ${JSON.stringify(report)},
  fsModuleCachePath: ${JSON.stringify(join(project, 'module-cache'))},
  coverage: { include: ['subject.ts', 'uncovered.ts'], reporter: ['json'] },
});
config.cacheDir = ${JSON.stringify(join(project, '.vite'))};
config.test.setupFiles = [];
config.test.globalSetup = [];
config.test.deps = { optimizer: { ssr: { enabled: false }, client: { enabled: false } } };
config.plugins.push(
  createVitestTransformCachePlugin({ inputs: [${JSON.stringify(compiler)}] }),
  {
    name: 'fixture:compiler',
    enforce: 'pre',
    transform(code, id) {
      if (id !== ${JSON.stringify(subject)}) return null;
      appendFileSync(${JSON.stringify(transforms)}, 'transformed\\n');
      const { value } = JSON.parse(readFileSync(${JSON.stringify(compiler)}, 'utf8'));
      return code.replace('__VALUE__', value);
    },
  },
);
export default config;`,
    );

    const run = (
      expected: string,
      env: Record<string, string> = {},
      args: string[] = [],
    ) => {
      const result = spawnSync(
        process.execPath,
        [join(root, 'node_modules/vitest/vitest.mjs'), 'run', ...args],
        {
          cwd: project,
          encoding: 'utf8',
          timeout: 30000,
          env: {
            ...process.env,
            VITEST_CI: '',
            TESTING_MCP: '',
            MOCK_MCP: '',
            PREVIEW: '',
            L10N_CAPTURE: '',
            BABEL_ENV: 'test',
            CACHE_PROFILE: 'next',
            EXPECTED_VALUE: expected,
            ...env,
          },
        },
      );
      if (result.status !== 0)
        throw new Error(
          result.error?.message || `${result.stdout}\n${result.stderr}`,
        );
      const results = JSON.parse(readFileSync(report, 'utf8'));
      expect(results.success).toBe(true);
      expect(results.numPassedTests).toBe(1);
    };
    const transformCount = () =>
      readFileSync(transforms, 'utf8').trim().split('\n').length;

    run('first');
    expect(transformCount()).toBe(1);
    run('first');
    expect(transformCount()).toBe(1);
    expect(readFileSync(executions, 'utf8').trim().split('\n')).toHaveLength(2);

    writeFileSync(compiler, JSON.stringify({ value: 'second' }));
    const beforeCompilerChange = transformCount();
    run('second');
    expect(transformCount()).toBe(beforeCompilerChange + 1);

    const beforeProfileChange = transformCount();
    run('second', { CACHE_PROFILE: 'base' });
    expect(transformCount()).toBe(beforeProfileChange + 1);

    const beforeEnvironmentChange = transformCount();
    run('second', { CACHE_PROFILE: 'base', BABEL_ENV: 'cache-regression' });
    expect(transformCount()).toBe(beforeEnvironmentChange + 1);

    writeFileSync(
      subject,
      "export const value: string = '__VALUE__-updated';\n",
    );
    const beforeSourceChange = transformCount();
    const finalEnv = { CACHE_PROFILE: 'base', BABEL_ENV: 'cache-regression' };
    run('second-updated', finalEnv);
    expect(transformCount()).toBe(beforeSourceChange + 1);
    expect(existsSync(join(project, 'module-cache/_metadata.json'))).toBe(true);

    // A warm coverage run must map cached output and report uncovered sources.
    run('second-updated', finalEnv, ['--coverage']);
    const coverage = JSON.parse(
      readFileSync(join(project, 'coverage/coverage-final.json'), 'utf8'),
    );
    expect(coverage[subject]).toBeDefined();
    expect(
      Object.values(coverage[subject].s).some((hits) => Number(hits) > 0),
    ).toBe(true);
    expect(Object.values(coverage[uncovered].s)).toEqual([0]);

    const beforeOptOut = transformCount();
    run('second-updated', finalEnv, ['--fsModuleCache=false']);
    expect(transformCount()).toBe(beforeOptOut + 1);
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
}, 120000);

it('does not persist generated locale globs and distinguishes Babel profiles', () => {
  const generator = (useNextConfig: boolean) => {
    const plugin = createBabelTransformPlugin({ useNextConfig });
    type Context = {
      id: string;
      environment: { config: { plugins: unknown[] } };
    };
    let generate = (_context: Context): string | false | undefined => '';
    plugin.configureVitest({
      defineCacheKeyGenerator: (callback: typeof generate) => {
        generate = callback;
      },
    });
    return (id: string, plugins = [plugin]) =>
      generate({ id, environment: { config: { plugins } } });
  };
  const base = generator(false);
  const next = generator(true);
  expect(base('/subject.ts')).not.toBe(next('/subject.ts'));
  expect(base('/subject.ts', [])).toBeUndefined();
  expect(next('/subject.ts', [])).toBeUndefined();
});
