import { spawnSync } from 'node:child_process';
import {
  existsSync,
  readFileSync,
  readdirSync,
  mkdtempSync,
  rmSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, expect, it, vi } from 'vitest';

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const { getCIReporters } = createRequire(import.meta.url)(
  '../config/ciReporters.js',
);
afterEach(() => vi.unstubAllEnvs());

it('prevents workspace test scripts from bypassing the CI adapter with raw Vitest commands', () => {
  const { workspaces } = JSON.parse(
    readFileSync(join(root, 'package.json'), 'utf8'),
  );
  const bypasses: string[] = [];
  for (const pattern of workspaces.packages) {
    const folder = join(root, pattern.slice(0, -2));
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const directory = join(folder, entry.name);
      const packageFile = join(directory, 'package.json');
      if (!existsSync(packageFile)) continue;
      const hasConfig = ['ts', 'mts', 'js', 'mjs', 'cjs'].some((extension) =>
        existsSync(join(directory, `vitest.config.${extension}`)),
      );
      if (!hasConfig) continue;
      const { scripts, name } = JSON.parse(readFileSync(packageFile, 'utf8'));
      if (
        scripts?.test &&
        /(?:^|\s)(?:yarn\s+)?vitest(?:\s|$)/.test(scripts.test)
      )
        bypasses.push(name);
    }
  }
  expect(bypasses.sort()).toEqual([]);
});

it('preserves default local reporting for standalone Vitest profiles', () => {
  vi.stubEnv('VITEST_CI', undefined);
  expect(getCIReporters()).toBeUndefined();
});

it('discovers C2D unit and browser files in their own projects without executing them', () => {
  const directory = mkdtempSync(join(tmpdir(), 'c2d-project-list-'));
  const filename = join(directory, 'files.json');
  try {
    const result = spawnSync(
      process.execPath,
      [
        join(root, 'node_modules/vitest/vitest.mjs'),
        'list',
        '--filesOnly',
        `--json=${filename}`,
      ],
      {
        cwd: join(root, 'ringcentral-js-widgets/ringcentral-c2d'),
        encoding: 'utf8',
        timeout: 30000,
      },
    );
    if (result.status !== 0)
      throw new Error(result.stderr || result.error?.message);
    const files: { file: string; projectName: string }[] = JSON.parse(
      readFileSync(filename, 'utf8'),
    );
    expect(files.some(({ projectName }) => projectName === 'unit')).toBe(true);
    expect(files.some(({ projectName }) => projectName === 'browser')).toBe(
      true,
    );
    expect(
      files.filter(({ file, projectName }) =>
        projectName === 'unit'
          ? file.includes('/browser-test/')
          : file.includes('/test/'),
      ),
    ).toEqual([]);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

it('uses the shared legacy CI paths and blob contract for standalone profiles', () => {
  vi.stubEnv('VITEST_CI', '1');
  vi.stubEnv('RUN_TEST_REPORT_DIR', '/tmp/ci attempt');
  vi.stubEnv('RUN_TEST_BLOB_FILE', '/tmp/ci attempt/blob.json');
  const reporters = getCIReporters('legacy-');
  expect(
    reporters.find(([name]: [string]) => name === 'json')[1].outputFile,
  ).toBe('/tmp/ci attempt/legacy-jest-result.json');
  expect(
    reporters.find(([name]: [string]) => name === 'junit')[1].outputFile,
  ).toBe('/tmp/ci attempt/junit-report/legacy-junit.xml');
  expect(
    reporters.find(([name]: [string]) => name === 'blob')[1].outputFile,
  ).toBe('/tmp/ci attempt/blob.json');
});
