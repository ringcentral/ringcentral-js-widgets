import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const fs = require('fs-extra');
const { buildIdentity } = require('../bin/vitestFailureReport.js');
const {
  getCoverageFiles,
  moveCoverageFiles,
} = require('../../../scripts/coverage-report/moveCoverageFiles.js');
let directory: string;

beforeEach(() => {
  directory = fs.realpathSync(
    fs.mkdtempSync(join(tmpdir(), 'coverage-collection-')),
  );
  fs.writeJsonSync(join(directory, 'package.json'), { workspaces: ['apps/*'] });
});
afterEach(() => fs.removeSync(directory));

const write = (filename: string, content = '{}') =>
  fs.outputFileSync(join(directory, filename), content);
const state = (overrides = {}) => {
  write('apps/app/jest-result.json');
  fs.outputJsonSync(join(directory, 'apps/app/.vitest/ci-run.json'), {
    version: 1,
    status: 'complete',
    exitCode: 0,
    identity: buildIdentity(),
    reportFile: 'jest-result.json',
    reportHash: createHash('sha256').update('{}').digest('hex'),
    coverageDirectory: join(directory, 'apps/app/coverage-1'),
    ...overrides,
  });
};

it('collects finalized coverage without duplicating raw Vitest attempts', () => {
  state();
  write('apps/app/vitest.config.ts');
  write('apps/app/coverage-1/coverage-final.json');
  write('apps/app/coverage-1/lcov.info', 'final');
  write('apps/app/coverage/coverage-final.json', 'old');
  write(
    'apps/app/.vitest/ci-run/attempt-1/coverage/coverage-final.json',
    'raw',
  );
  expect(getCoverageFiles(directory).map(({ filename }) => filename)).toEqual([
    join(directory, 'apps/app/coverage-1/coverage-final.json'),
    join(directory, 'apps/app/coverage-1/lcov.info'),
  ]);
});

it.each(['ts', 'mts', 'js', 'mjs', 'cjs'])(
  'ignores stale Vitest coverage without CI state for a %s config',
  (extension) => {
    write(`apps/app/vitest.config.${extension}`);
    write('apps/app/coverage/coverage-final.json', 'old');
    write('apps/app/coverage/lcov.info', 'old');
    write('apps/app/coverage-1/coverage-final.json', 'local');
    write(
      'apps/app/.vitest/ci-run/attempt-1/coverage/coverage-final.json',
      'raw',
    );
    expect(getCoverageFiles(directory)).toEqual([]);
  },
);

it.each([
  { status: 'running' },
  { identity: 'old-build' },
  { exitCode: 1 },
  { coverageDirectory: null },
])('ignores incomplete or unrelated build coverage: %j', (overrides) => {
  state(overrides);
  write('apps/app/coverage-1/coverage-final.json');
  expect(getCoverageFiles(directory)).toEqual([]);
});

it('rejects tampered final results before collecting coverage', () => {
  state();
  write('apps/app/jest-result.json', '{"changed":true}');
  expect(() => getCoverageFiles(directory)).toThrow('Modified CI report');
});

it('keeps retained Jest retry maps and excludes dependency artifacts', () => {
  write('apps/jest/jest.config.js');
  write('apps/jest/coverage/coverage-final.json');
  write('apps/jest/coverage-1/coverage-final.json');
  write('apps/jest/node_modules/library/coverage/coverage-final.json');
  expect(getCoverageFiles(directory)).toHaveLength(2);
});

it('replaces previous aggregate outputs and copies filenames containing spaces', () => {
  write('apps/app with spaces/coverage/coverage-final.json', 'new');
  write('coverages/previous.coverage-final.json', 'old');
  moveCoverageFiles({ rootDir: directory });
  const files = fs.readdirSync(join(directory, 'coverages'));
  expect(files).toEqual(['app with spaces-0.coverage-final.json']);
  expect(fs.readFileSync(join(directory, 'coverages', files[0]), 'utf8')).toBe(
    'new',
  );
});
