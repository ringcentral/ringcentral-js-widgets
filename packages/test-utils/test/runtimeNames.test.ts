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

const packageDirectory = dirname(dirname(fileURLToPath(import.meta.url)));
const root = join(packageDirectory, '../..');

it.each([
  ['defineBaseVitestConfig', 'jsdom'],
  ['defineNextVitestConfig', 'jsdom'],
  ['defineLegacyVitestConfig', 'jsdom'],
  ['definePlainVitestConfig', 'node'],
  ['defineNextVitestConfig', 'node'],
  ['defineCriusVitestConfig', 'node'],
])(
  'preserves runtime names and decorator validation with %s in %s',
  (helper, environment) => {
    const project = realpathSync(
      mkdtempSync(join(tmpdir(), 'vitest-runtime-names-')),
    );
    try {
      const coverageEnabled =
        helper === 'defineNextVitestConfig' && environment === 'jsdom';
      const configModule =
        helper === 'defineCriusVitestConfig'
          ? join(root, 'crius/scripts/vitest/config.mjs')
          : join(packageDirectory, 'config/vitestHelpers.mjs');
      symlinkSync(join(root, 'node_modules'), join(project, 'node_modules'));
      writeFileSync(join(project, 'package.json'), '{"private":true}');
      writeFileSync(
        join(
          project,
          helper === 'defineCriusVitestConfig'
            ? 'vitest.config.ts'
            : 'vitest.config.mjs',
        ),
        `import { ${helper} } from ${JSON.stringify(configModule)};
const config = ${helper}();
export default {
  ...config,
  test: {
    ...config.test,
    include: [${JSON.stringify(join(project, 'names.test.ts'))}],
    environment: ${JSON.stringify(environment)},
    reporters: ['json'],
    outputFile: ${JSON.stringify(join(project, 'result.json'))},
    maxWorkers: 1,
    fsModuleCachePath: ${JSON.stringify(join(project, 'module-cache'))},
    setupFiles: [...(config.test.setupFiles || []), ${JSON.stringify(join(project, 'mocks.setup.ts'))}],
    coverage: {
      ...config.test.coverage,
      enabled: ${coverageEnabled},
      allowExternal: true,
      include: [${JSON.stringify(join(project, 'subject.ts'))}],
      reporter: ['json'],
      reportsDirectory: ${JSON.stringify(join(project, 'coverage'))},
    },
  },
  root: ${JSON.stringify(packageDirectory)},
  cacheDir: ${JSON.stringify(join(project, '.vite'))},
};`,
      );
      writeFileSync(
        join(project, 'subject.ts'),
        `export const readEnv: () => string | undefined = function readEnv() {
  return process.env.NODE_ENV;
};\n`,
      );
      writeFileSync(
        join(project, 'mocked.ts'),
        `export const initializedEnv = 'unmocked';
export function readMockEnv() { return 'unmocked'; }`,
      );
      writeFileSync(
        join(project, 'mocks.setup.ts'),
        `import { vi } from 'vitest';
const state = vi.hoisted(() => ({ env: process.env.NODE_ENV }));
vi.mock('./mocked', ${helper === 'defineCriusVitestConfig' ? '' : 'async '}() => {
  return {
    initializedEnv: state.env,
    readMockEnv: function readMockEnv() { return process.env.NODE_ENV; },
  };
});`,
      );
      writeFileSync(
        join(project, 'names.test.ts'),
        `import { afterEach, expect, it, vi } from 'vitest';
import { injectable } from ${JSON.stringify(join(root, 'libs/next-core/src/lib/decorators/injectable.ts'))};
import { readEnv } from './subject';
import { initializedEnv, readMockEnv } from './mocked';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

it('preserves names before decorators run and keeps NODE_ENV dynamic', () => {
  const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
  // NODE_ENV triggers Vite's define replacement even with esbuild: false.
  @injectable({ name: 'NamedModule' })
  class NamedModule {
    readEnv() { return process.env.NODE_ENV; }
  }
  expect(NamedModule.name).toBe('NamedModule');
  expect(readEnv.name).toBe('readEnv');
  expect(warning).not.toHaveBeenCalled();
  const instance = new NamedModule();
  vi.stubEnv('NODE_ENV', 'development');
  expect(instance.readEnv()).toBe('development');
  expect(readEnv()).toBe('development');
  vi.stubEnv('NODE_ENV', 'test');
  expect(instance.readEnv()).toBe('test');
  expect(readEnv()).toBe('test');
});

it('still warns for a genuinely mismatched decorator name', () => {
  const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
  @injectable({ name: 'WrongModule' })
  class ActualModule {}
  expect(ActualModule.name).toBe('ActualModule');
  expect(warning).toHaveBeenCalledExactlyOnceWith(
    "@injectable(options) module options.name must be 'ActualModule', please use @injectable({ name: 'ActualModule' })",
  );
});

it('still rejects a missing decorator name', () => {
  expect(() => {
    @injectable()
    class UnnamedModule {}
    return UnnamedModule;
  }).toThrow('must have a module name');
});

it('supports hoisted mock factories in setup files', () => {
  expect(initializedEnv).toBe('test');
  expect(readMockEnv.name).toBe('readMockEnv');
  vi.stubEnv('NODE_ENV', 'development');
  expect(readMockEnv()).toBe('development');
});`,
      );
      const result = spawnSync(
        process.execPath,
        [join(root, 'node_modules/vitest/vitest.mjs'), 'run'],
        {
          cwd: project,
          encoding: 'utf8',
          timeout: 60000,
          env: {
            ...process.env,
            NODE_ENV: 'test',
            VITEST_CI: '',
            TESTING_MCP: '',
            MOCK_MCP: '',
            PREVIEW: '',
            L10N_CAPTURE: '',
            RETRY: '',
          },
        },
      );
      const reportFile = join(project, 'result.json');
      if (result.status !== 0)
        throw new Error(
          result.error?.message ||
            `${result.stdout}\n${result.stderr}\n${existsSync(reportFile) ? readFileSync(reportFile, 'utf8') : ''}`,
        );
      const report = JSON.parse(readFileSync(reportFile, 'utf8'));
      expect(report.success).toBe(true);
      expect(report.numPassedTests).toBe(4);
      if (coverageEnabled) {
        const coverage = JSON.parse(
          readFileSync(join(project, 'coverage/coverage-final.json'), 'utf8'),
        )[join(project, 'subject.ts')];
        expect(coverage).toBeDefined();
        // Generated name-preservation helpers must not become source coverage.
        const functions = Object.values<{
          loc: { start: { line: number }; end: { line: number } };
        }>(coverage.fnMap);
        expect(functions).toHaveLength(1);
        expect(functions[0].loc).toMatchObject({
          start: { line: 1 },
          end: { line: 3 },
        });
        expect(Object.values(coverage.f)).toEqual([2]);
      }
    } finally {
      rmSync(project, { recursive: true, force: true });
    }
  },
  90000,
);
