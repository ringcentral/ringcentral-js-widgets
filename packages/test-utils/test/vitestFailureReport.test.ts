import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';

const { beginCiRun, finishCiRun, readFailures, acquireCiRunLock } =
  createRequire(import.meta.url)('../bin/vitestFailureReport.js');
let directory: string;

beforeEach(() => {
  directory = realpathSync(mkdtempSync(join(tmpdir(), 'vitest-results-')));
  writeFileSync(join(directory, 'first.test.ts'), '');
});

afterEach(() => rmSync(directory, { recursive: true, force: true }));

const writeReport = (report: unknown, prefix = '') =>
  writeFileSync(
    join(directory, `${prefix}jest-result.json`),
    JSON.stringify(report),
  );

it('requires a result when the previous run did not produce one', () => {
  expect(() => readFailures({ currentDir: directory })).toThrow(
    'completed CI result report',
  );
});

it.each([
  {},
  {
    success: false,
    testResults: [{ name: 'first.test.ts', status: 'unknown' }],
  },
  { success: false, testResults: [null] },
])('rejects malformed result structures: %j', (report) => {
  writeReport(report);
  expect(() => readFailures({ currentDir: directory })).toThrow(
    'valid Vitest result report',
  );
});

it('rejects invalid JSON rather than widening the test selection', () => {
  writeFileSync(join(directory, 'jest-result.json'), '{');
  expect(() => readFailures({ currentDir: directory })).toThrow(
    'valid Vitest result report',
  );
});

it('normalizes and deduplicates legacy failed files', () => {
  writeReport(
    {
      success: false,
      testResults: [
        { name: 'first.test.ts', status: 'failed' },
        { name: join(directory, 'first.test.ts'), status: 'failed' },
      ],
    },
    'legacy-',
  );
  expect(readFailures({ currentDir: directory }).files).toEqual([
    join(directory, 'first.test.ts'),
  ]);
});

it('rejects failure results for files that no longer exist', () => {
  writeReport({
    success: false,
    testResults: [{ name: 'removed.test.ts', status: 'failed' }],
  });
  expect(() => readFailures({ currentDir: directory })).toThrow(
    'no longer exists',
  );
});

it('does not turn infrastructure failures into successful empty reruns', () => {
  writeReport({ success: false, testResults: [] });
  expect(() => readFailures({ currentDir: directory })).toThrow(
    'failed without failed test files',
  );
});

it('checks the runner status even if the JSON reporter says success', () => {
  const state = beginCiRun({ currentDir: directory });
  writeReport({ success: true, testResults: [] });
  finishCiRun({ currentDir: directory, state, exitCode: 1 });
  expect(() => readFailures({ currentDir: directory, ci: true })).toThrow(
    'failed without failed test files',
  );
});

it('allows an empty successful shard to remain a no-op', () => {
  const state = beginCiRun({ currentDir: directory });
  writeReport({ success: true, testResults: [] });
  finishCiRun({ currentDir: directory, state, exitCode: 0 });
  expect(readFailures({ currentDir: directory, ci: true }).files).toEqual([]);
});

it('rejects ambiguous standard and legacy report outputs', () => {
  const state = beginCiRun({ currentDir: directory });
  writeReport({ success: true, testResults: [] });
  writeReport({ success: true, testResults: [] }, 'legacy-');
  expect(() =>
    finishCiRun({ currentDir: directory, state, exitCode: 0 }),
  ).toThrow('Expected one completed');
});

it('rejects concurrent CI writers and releases ownership for the next run', () => {
  const release = acquireCiRunLock(directory);
  expect(() => acquireCiRunLock(directory)).toThrow('isolated workspaces');
  release();
  expect(() => acquireCiRunLock(directory)()).not.toThrow();
});
