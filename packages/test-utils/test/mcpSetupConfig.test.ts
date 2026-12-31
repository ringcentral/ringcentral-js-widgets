import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, expect, it, vi } from 'vitest';

import { getBaseVitestConfig } from '../config/getBaseVitestConfig';

afterEach(() => {
  vi.unstubAllEnvs();
});

const getSetupFiles = () =>
  getBaseVitestConfig().test.setupFiles.map((file: string) => basename(file));

it('adds optional MCP hooks after environment setup and before framework setup', () => {
  vi.stubEnv('TESTING_MCP', '1');
  vi.stubEnv('MOCK_MCP', '1');
  expect(getSetupFiles()).toEqual([
    'vitest.setup.ts',
    'testing-mcp.vitest.setupAfterEnv.ts',
    'mock-mcp.vitest.setupAfterEnv.ts',
    'vitest.setupAfterEnv.js',
  ]);
});

it('keeps optional MCP hooks disabled in normal runs', () => {
  vi.stubEnv('TESTING_MCP', undefined);
  vi.stubEnv('MOCK_MCP', undefined);
  expect(getSetupFiles()).toEqual([
    'vitest.setup.ts',
    'vitest.setupAfterEnv.js',
  ]);
});

it('preserves the legacy CI timeout for both tests and hooks after shared setup', () => {
  const packageDirectory = dirname(dirname(fileURLToPath(import.meta.url)));
  const root = join(packageDirectory, '../..');
  const project = realpathSync(
    mkdtempSync(join(tmpdir(), 'vitest-legacy-timeouts-')),
  );
  try {
    symlinkSync(join(root, 'node_modules'), join(project, 'node_modules'));
    mkdirSync(join(project, '__test__'));
    writeFileSync(join(project, 'package.json'), '{"private":true}');
    writeFileSync(
      join(project, 'vitest.config.mjs'),
      `import { defineLegacyVitestConfig } from ${JSON.stringify(join(packageDirectory, 'config/vitestHelpers.mjs'))};
export default {
  ...defineLegacyVitestConfig({
    include: [${JSON.stringify(join(project, '__test__/*.test.ts'))}],
    reporters: ['json'],
    outputFile: ${JSON.stringify(join(project, 'result.json'))},
    maxWorkers: 1,
    fsModuleCachePath: ${JSON.stringify(join(project, 'module-cache'))},
  }),
  root: ${JSON.stringify(packageDirectory)},
  cacheDir: ${JSON.stringify(join(project, '.vite'))},
};`,
    );
    writeFileSync(
      join(project, '__test__/timeout.test.ts'),
      `import { expect, it } from 'vitest';
it('applies the final legacy timeout configuration', () => {
  expect(globalThis.__CI__).toBe(true);
  // Vitest 5 exposes setConfig but no public runtime config getter.
  const config = globalThis.__vitest_worker__.config;
  expect(config.testTimeout).toBe(30000);
  expect(config.hookTimeout).toBe(30000);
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
          VITEST_CI: '1',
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
    expect(report.numPassedTests).toBe(1);
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
}, 90000);
