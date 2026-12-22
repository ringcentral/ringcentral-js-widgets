import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';

const {
  isolateCoverageArgs,
  selectLatestBlobFiles,
  createCiArtifactRun,
  completeCiArtifacts,
} = createRequire(import.meta.url)('../bin/vitestCiArtifacts.js');
let directory: string;
beforeEach(() => {
  directory = realpathSync(mkdtempSync(join(tmpdir(), 'vitest-artifacts-')));
});
afterEach(() => rmSync(directory, { recursive: true, force: true }));

it('replaces retried files and keeps first-round passes and coverage', () => {
  const passed = {
    filepath: 'passed.test.ts',
    projectName: 'app',
    result: { state: 'pass' },
  };
  const failed = {
    filepath: 'retry.test.ts',
    projectName: 'app',
    result: { state: 'fail' },
  };
  const retried = { ...failed, result: { state: 'pass' } };
  const coverage = { 'passed.ts': { s: { 0: 1 } } };
  const errors = [{ message: 'Unhandled error must remain visible' }];
  const result = selectLatestBlobFiles([
    ['5.0.1', [passed, failed], errors, coverage, 1, {}],
    ['5.0.1', [retried], [], {}, 1, {}],
  ]);
  expect(result[0][1]).toEqual([passed]);
  expect(result[1][1]).toEqual([retried]);
  expect(result[0][2]).toBe(errors);
  expect(result[0][3]).toBe(coverage);
});

it('keeps results for separate projects that use the same file', () => {
  const first = { filepath: 'same.test.ts', projectName: 'first' };
  const second = { filepath: 'same.test.ts', projectName: 'second' };
  expect(
    selectLatestBlobFiles([
      ['5.0.1', [first], [], {}, 1, {}],
      ['5.0.1', [second], [], {}, 1, {}],
    ]).flatMap((blob) => blob[1]),
  ).toEqual([first, second]);
});

it.each([
  ['--coverage.reportsDirectory=coverage with spaces'],
  ['--coverage.reportsDirectory', 'coverage with spaces'],
])(
  'isolates coverage while preserving the final output directory: %s',
  (...args) => {
    const isolated = isolateCoverageArgs({
      currentDir: directory,
      args: ['vitest', 'run', '--coverage', ...args],
      attempt: 2,
    });
    expect(isolated.finalDirectory).toBe(
      join(directory, 'coverage with spaces'),
    );
    expect(isolated.args).toEqual([
      'vitest',
      'run',
      '--coverage',
      `--coverage.reportsDirectory=${join(directory, '.vitest/ci-run/attempt-2/coverage')}`,
      '--coverage.reportOnFailure',
    ]);
  },
);

it.each(['.', '..', '.vitest', '.vitest/ci-run', '.vitest/ci-run/nested'])(
  'protects source and CI state from coverage cleanup: %s',
  (output) => {
    expect(() =>
      isolateCoverageArgs({
        currentDir: directory,
        args: [`--coverage.reportsDirectory=${output}`],
        attempt: 1,
      }),
    ).toThrow('must not contain');
  },
);

it('requires a blob before publishing completed CI results', () => {
  const state = { attempt: 1, blobHashes: [] };
  const run = createCiArtifactRun({
    currentDir: directory,
    state,
    args: ['vitest', 'run'],
    env: {},
  });
  writeFileSync(
    join(run.directory, 'jest-result.json'),
    JSON.stringify({ success: true, testResults: [] }),
  );
  expect(() =>
    completeCiArtifacts({
      currentDir: directory,
      state,
      run,
      runnerArgs: [],
      exitCode: 0,
    }),
  ).toThrow('Missing CI blob report');
});
