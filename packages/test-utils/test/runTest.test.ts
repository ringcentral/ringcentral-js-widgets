import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, expect, it } from 'vitest';

const runner = join(
  dirname(fileURLToPath(import.meta.url)),
  '../bin/run-test.js',
);
let directory: string;
const require = createRequire(import.meta.url);
const flattedPath = require.resolve('flatted');
const vitestVersion = require('vitest/package.json').version;
const vitestExecutable = join(
  dirname(require.resolve('vitest/package.json')),
  'vitest.mjs',
);

beforeEach(() => {
  directory = realpathSync(mkdtempSync(join(tmpdir(), 'vitest-runner-')));
  writeFileSync(
    join(directory, 'package.json'),
    JSON.stringify({ name: 'runner-fixture', testMaxWorkers: 2 }),
  );
  writeFileSync(join(directory, 'vitest.config.ts'), 'export default {};');
  mkdirSync(join(directory, 'test'));
  writeFileSync(join(directory, 'test/first.test.ts'), '');
  writeFileSync(join(directory, 'test/failed.test.ts'), '');
  const executable = join(directory, 'yarn');
  writeFileSync(
    executable,
    `#!${process.execPath}
const fs = require('node:fs');
const argv = process.argv.slice(2);
fs.appendFileSync(process.env.RUNNER_ARGV_FILE, JSON.stringify({ argv, ci: process.env.VITEST_CI }) + '\\n');
if (process.env.RUNNER_NATIVE_VITEST && argv.includes('vitest')) {
  const { spawnSync } = require('node:child_process');
  const result = spawnSync(process.execPath, [${JSON.stringify(vitestExecutable)}, ...argv.slice(argv.indexOf('vitest') + 1)], { stdio: 'inherit' });
  process.exit(result.status ?? 1);
}
if (argv.includes('list')) {
  const output = argv.find((arg) => arg.startsWith('--json='));
  const files = process.env.RUNNER_LARGE_LIST
    ? Array.from({ length: 1500 }, (_, index) => ({ file: 'test/fixture-' + index + '.test.ts' }))
    : [
    { file: 'test/path with spaces.test.ts' },
    { file: 'test/first.test.ts' },
    { file: 'test/first.test.ts' },
  ];
  fs.writeFileSync(output.slice('--json='.length), JSON.stringify(files));
  if (process.env.RUNNER_LIST_LOG) console.log(process.env.RUNNER_LIST_LOG);
}
if (argv.includes('vitest') && !argv.includes('list') && process.env.VITEST_CI === '1' && !process.env.RUNNER_SKIP_REPORT) {
  const path = require('node:path');
  const { parse, stringify } = require(${JSON.stringify(flattedPath)});
  const status = Number(process.env.RUNNER_EXIT_CODE || 0) ? 'failed' : 'passed';
  const filters = argv.filter((arg) => /\\.(test|spec)\\.[tj]sx?$/.test(arg));
  let testResults = process.env.RUNNER_REPORT_RESULTS
    ? JSON.parse(process.env.RUNNER_REPORT_RESULTS)
    : (filters.length ? filters : ['test/first.test.ts']).map((name) => ({
        name: path.resolve(name), status, assertionResults: [],
      }));
  const merge = argv.find((arg) => arg.startsWith('--merge-reports='));
  if (merge) {
    const source = merge.slice('--merge-reports='.length);
    testResults = fs.readdirSync(source).flatMap((filename) => parse(fs.readFileSync(path.join(source, filename), 'utf8'))[1])
      .map((file) => ({ name: file.filepath, status: file.result.state === 'fail' ? 'failed' : 'passed', assertionResults: [] }));
  }
  const outputRoot = process.env.RUN_TEST_REPORT_DIR || process.cwd();
  const prefix = process.env.RUNNER_REPORT_PREFIX || '';
  fs.mkdirSync(outputRoot, { recursive: true });
  fs.writeFileSync(path.join(outputRoot, prefix + 'jest-result.json'), JSON.stringify({
    success: testResults.every((file) => file.status === 'passed'), testResults,
  }));
  for (const filename of ['html-report/index.html', 'html-report/' + prefix + 'jest-report.html', 'junit-report/' + prefix + 'junit.xml']) {
    fs.mkdirSync(path.dirname(path.join(outputRoot, filename)), { recursive: true });
    fs.writeFileSync(path.join(outputRoot, filename), '<report/>');
  }
  if (process.env.RUN_TEST_BLOB_FILE) {
    const files = testResults.map((file) => ({ filepath: file.name, projectName: '', tasks: [], result: { state: file.status === 'failed' ? 'fail' : 'pass' } }));
    fs.writeFileSync(process.env.RUN_TEST_BLOB_FILE, stringify([${JSON.stringify(vitestVersion)}, files, [], undefined, 1, {}]));
  }
}
process.exit(argv.includes('vitest') ? Number(process.env.RUNNER_EXIT_CODE || 0) : Number(process.env.RUNNER_PREPARATION_EXIT_CODE || 0));
`,
  );
  chmodSync(executable, 0o755);
});

afterEach(() => {
  rmSync(directory, { recursive: true, force: true });
});

const run = (
  args: string[],
  extraEnv: Record<string, string> = {},
  cwd = directory,
) =>
  spawnSync(process.execPath, [runner, ...args], {
    cwd,
    env: {
      ...process.env,
      PATH: `${directory}:${dirname(process.execPath)}:${process.env.PATH}`,
      RUNNER_ARGV_FILE: join(directory, 'argv.jsonl'),
      ...extraEnv,
    },
    encoding: 'utf8',
    timeout: 10_000,
  });

const commands = () =>
  readFileSync(join(directory, 'argv.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));

it('passes native filters, option values and output paths as separate arguments', () => {
  const args = [
    'test/first.test.ts',
    'test/path with spaces.test.ts',
    '--maxWorkers',
    '2',
    '--reporter=json',
    '--outputFile.json=reports/results with spaces.json',
    '-t',
    'suite > test name',
  ];
  expect(run(args).status).toBe(0);
  expect(commands()[0].argv).toEqual(['vitest', 'run', ...args]);
});

it('resolves leading repo-relative test files from the owning workspace', () => {
  const workspace = dirname(dirname(runner));
  const filter = 'ringcentral-js-widgets/test-utils/test/runTest.test.ts';
  expect(run([filter, '-t', filter], {}, workspace).status).toBe(0);
  expect(commands()[0].argv).toEqual([
    'vitest',
    'run',
    'test/runTest.test.ts',
    '-t',
    filter,
  ]);
});

it('preserves the child runner failure exit code', () => {
  expect(run([], { RUNNER_EXIT_CODE: '7' }).status).toBe(7);
});

it('lists test files as absolute paths without forwarding discovery logs', () => {
  const result = run(['--listTests', 'test/first'], {
    RUNNER_LIST_LOG: 'Configuration diagnostic',
  });
  expect(result.status).toBe(0);
  expect(result.stdout.trim().split('\n')).toEqual([
    join(directory, 'test/first.test.ts'),
    join(directory, 'test/path with spaces.test.ts'),
  ]);
  expect(result.stderr).toContain('Configuration diagnostic');
  const [command] = commands();
  expect(command.argv.slice(0, 4)).toEqual([
    '--silent',
    'vitest',
    'list',
    '--filesOnly',
  ]);
  expect(command.argv).toContain('test/first');
  expect(command.argv).not.toContain('--listTests');
});

it('lists JSON paths with the historical Jest list shape', () => {
  const result = run(['--listTests', '--json']);
  expect(result.status).toBe(0);
  expect(JSON.parse(result.stdout)).toEqual([
    join(directory, 'test/first.test.ts'),
    join(directory, 'test/path with spaces.test.ts'),
  ]);
  expect(commands()[0].argv).not.toContain('--reporter=json');
});

it('writes the full test list when stdout is a pipe', () => {
  const result = run(['--listTests', '--json'], { RUNNER_LARGE_LIST: '1' });
  expect(result.status).toBe(0);
  expect(JSON.parse(result.stdout)).toHaveLength(1500);
});

it('partitions native discovery at the workspace root and preserves config excludes', () => {
  const unit = [
    'root.spec.ts',
    'src/test/nested.test.ts',
    'test-tools/unit.test.ts',
  ];
  const integration = ['test/failed.test.ts', 'test/first.test.ts'];
  for (const file of [...unit, 'test/optional/excluded.test.ts']) {
    mkdirSync(join(directory, dirname(file)), { recursive: true });
    writeFileSync(join(directory, file), '');
  }
  writeFileSync(
    join(directory, 'vitest.config.ts'),
    "export default { test: { exclude: ['test/optional/**'] } };",
  );

  const discover = (...args: string[]) => {
    const result = run([...args, '--listTests', '--json'], {
      RUNNER_NATIVE_VITEST: '1',
    });
    expect(result.status, result.stderr).toBe(0);
    return JSON.parse(result.stdout);
  };
  const absolute = (files: string[]) =>
    files.map((file) => join(directory, file)).sort();
  expect(discover('--test-scope=ut')).toEqual(absolute(unit));
  expect(discover('--test-scope=it')).toEqual(absolute(integration));
  expect(discover()).toEqual(absolute([...unit, ...integration]));
  expect(discover('--test-scope=it', 'src/test/nested.test.ts')).toEqual([]);
});

it('lets an empty scope write a successful native JSON report', () => {
  const output = join(directory, 'empty result.json');
  const result = run(
    ['--test-scope=ut', '--reporter=json', `--outputFile.json=${output}`],
    { RUNNER_NATIVE_VITEST: '1' },
  );
  expect(result.status, result.stderr).toBe(0);
  expect(JSON.parse(readFileSync(output, 'utf8'))).toMatchObject({
    success: true,
    testResults: [],
  });
});

it('consumes the scope option before normalizing repo-relative file filters', () => {
  const workspace = dirname(dirname(runner));
  const filter = 'ringcentral-js-widgets/test-utils/test/runTest.test.ts';
  expect(run(['--test-scope=it', filter], {}, workspace).status).toBe(0);
  expect(commands()[0].argv).toContain('test/runTest.test.ts');
  expect(commands()[0].argv).not.toContain('--test-scope=it');
});

it('rejects invalid scope selections before executing commands', () => {
  expect(run(['--test-scope=unknown']).stderr).toContain(
    'Specify one test scope',
  );
  expect(run(['--test-scope=it', '--test-scope=ut']).stderr).toContain(
    'Specify one test scope',
  );
  expect(existsSync(join(directory, 'argv.jsonl'))).toBe(false);
});

it('skips CI preparation when only listing tests', () => {
  writeFileSync(
    join(directory, 'package.json'),
    JSON.stringify({ name: 'runner-fixture', scripts: { 'tsc-check': 'tsc' } }),
  );
  expect(run(['--ci', '--listTests']).status).toBe(0);
  expect(commands()).toHaveLength(1);
  expect(commands()[0].argv).toContain('list');
  expect(commands()[0].argv).not.toContain('run');
});

it('preserves discovery failure instead of publishing an empty list', () => {
  const result = run(['--listTests'], { RUNNER_EXIT_CODE: '7' });
  expect(result.status).toBe(7);
  expect(result.stdout).toBe('');
});

it('runs watch mode without forcing run mode', () => {
  expect(run(['--watch', '.snapshot.', '-u']).status).toBe(0);
  expect(commands()[0].argv).toEqual(['vitest', '--watch', '.snapshot.', '-u']);
});

it('enforces serial execution and removes competing worker values', () => {
  expect(run(['--runInBand', '--maxWorkers=8']).status).toBe(0);
  expect(commands()[0].argv).toEqual([
    'vitest',
    'run',
    '--no-file-parallelism',
    '--maxWorkers=1',
  ]);
});

it('keeps CI worker limits, coverage settings and empty shard handling', () => {
  const result = run([
    '--ci',
    '--maxWorkers',
    '8',
    '--coverage',
    '--coverageDirectory=coverage-1',
    '--collectCoverageFrom=src/**/*.ts',
    '--shard=2/3',
  ]);
  expect(result.stderr).toBe('');
  expect(result.status).toBe(0);
  const command = commands().find(({ argv }) => argv[0] === 'vitest');
  expect(command.ci).toBe('1');
  expect(command.argv).toEqual([
    'vitest',
    'run',
    '--coverage',
    '--coverage.include=src/**/*.ts',
    '--shard=2/3',
    '--maxWorkers=2',
    '--passWithNoTests',
    `--coverage.reportsDirectory=${join(directory, '.vitest/ci-run/attempt-1/coverage')}`,
    '--coverage.reportOnFailure',
  ]);
});

it.each([
  ['--workerIdleMemoryLimit=800M'],
  ['--workerIdleMemoryLimit', '800M'],
])(
  'consumes Jest memory arguments for the existing thread pool: %s',
  (...memoryArgs) => {
    const result = run([
      '--ci',
      'test/first.test.ts',
      '--coverage',
      ...memoryArgs,
    ]);
    expect(result.status).toBe(0);
    expect(result.stderr).toContain('not applied');
    const command = commands().find(({ argv }) => argv[0] === 'vitest');
    expect(command.argv).toEqual([
      'vitest',
      'run',
      'test/first.test.ts',
      '--coverage',
      '--maxWorkers=2',
      `--coverage.reportsDirectory=${join(directory, '.vitest/ci-run/attempt-1/coverage')}`,
      '--coverage.reportOnFailure',
    ]);
  },
);

it.each(['vmThreads', 'vmForks'])(
  'maps the memory limit for an explicit %s pool',
  (pool) => {
    const result = run(['--pool', pool, '--workerIdleMemoryLimit', '800M']);
    expect(result.status).toBe(0);
    expect(result.stderr).toBe('');
    expect(commands()[0].argv).toEqual([
      'vitest',
      'run',
      '--pool',
      pool,
      '--vmMemoryLimit=800M',
    ]);
  },
);

it('rejects a memory option without a value before running CI preparation', () => {
  const result = run(['--ci', '--workerIdleMemoryLimit', '--coverage']);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('requires a value');
});

it('keeps memory options unchanged for packages retaining Jest', () => {
  rmSync(join(directory, 'vitest.config.ts'));
  expect(run(['--workerIdleMemoryLimit=800M']).status).toBe(0);
  expect(commands()[0].argv).toContain('jest');
  expect(commands()[0].argv).toContain('--workerIdleMemoryLimit=800M');
});

it('selects failed files from the prior CI report', () => {
  writeFileSync(
    join(directory, 'jest-result.json'),
    JSON.stringify({
      success: false,
      testResults: [
        { name: 'test/passed.test.ts', status: 'passed' },
        { name: 'test/failed.test.ts', status: 'failed' },
      ],
    }),
  );
  expect(run(['--only-failures']).status).toBe(0);
  expect(commands()[0].argv).toEqual([
    'vitest',
    'run',
    join(directory, 'test/failed.test.ts'),
  ]);
});

it('selects a legacy-prefixed report from the same CI build', () => {
  const env = { RUNNER_REPORT_PREFIX: 'legacy-', RUN_TEST_BUILD_ID: 'build-1' };
  expect(run(['--ci'], { ...env, RUNNER_EXIT_CODE: '1' }).status).toBe(1);
  expect(run(['--ci', '--only-failures'], env).status).toBe(0);
  const command = commands()
    .filter(({ argv }) => argv[0] === 'vitest')
    .at(-1);
  expect(command.argv).toContain(join(directory, 'test/first.test.ts'));
});

it('retries one reported file after a runner error without losing the shard report', () => {
  const initial = run(['--ci'], {
    RUNNER_EXIT_CODE: '1',
    RUNNER_REPORT_RESULTS: JSON.stringify([
      { name: join(directory, 'test/first.test.ts'), status: 'passed' },
      { name: join(directory, 'test/failed.test.ts'), status: 'passed' },
    ]),
  });
  expect(initial.status).toBe(1);

  const retry = run(['--ci', '--retry-file=test/first.test.ts']);
  expect(retry.status).toBe(0);
  const runnerCommands = commands().filter(({ argv }) => argv[0] === 'vitest');
  expect(runnerCommands[1].argv).toContain(
    join(directory, 'test/first.test.ts'),
  );
  expect(runnerCommands[1].argv).not.toContain(
    '--retry-file=test/first.test.ts',
  );
  expect(
    JSON.parse(readFileSync(join(directory, 'jest-result.json'), 'utf8'))
      .testResults,
  ).toHaveLength(2);
  expect(
    JSON.parse(readFileSync(join(directory, '.vitest/ci-run.json'), 'utf8'))
      .attempt,
  ).toBe(2);
});

it('rejects a targeted retry outside the previous CI report', () => {
  expect(run(['--ci'], { RUNNER_EXIT_CODE: '1' }).status).toBe(1);
  const retry = run(['--ci', '--retry-file=test/failed.test.ts']);
  expect(retry.status).toBe(1);
  expect(retry.stderr).toContain('not in the previous CI result');
});

it('does not reuse a stale report after a new CI startup failure', () => {
  expect(run(['--ci']).status).toBe(0);
  expect(
    run(['--ci'], { RUNNER_SKIP_REPORT: '1', RUNNER_EXIT_CODE: '1' }).status,
  ).toBe(1);
  const result = run(['--ci', '--only-failures']);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('completed CI');
});

it('rejects a failure rerun from a different CI build', () => {
  expect(run(['--ci'], { RUN_TEST_BUILD_ID: 'build-1' }).status).toBe(0);
  const result = run(['--ci', '--only-failures'], {
    RUN_TEST_BUILD_ID: 'build-2',
  });
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('different CI build');
});

it('rejects modified CI results before choosing failed files', () => {
  expect(run(['--ci']).status).toBe(0);
  writeFileSync(join(directory, 'jest-result.json'), '{}');
  const result = run(['--ci', '--only-failures']);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('modified');
});

it('preserves a CI runner failure exit code', () => {
  expect(run(['--ci'], { RUNNER_EXIT_CODE: '7' }).status).toBe(7);
});

it('releases the workspace lock after CI preparation fails', () => {
  expect(run(['--ci'], { RUNNER_PREPARATION_EXIT_CODE: '1' }).status).toBe(1);
  expect(existsSync(join(directory, '.vitest/ci-run.lock'))).toBe(false);
  expect(run(['--ci']).status).toBe(0);
});

it('translates existing Jest file paths without forwarding default directory filters', () => {
  writeFileSync(
    join(directory, 'package.json'),
    JSON.stringify({ name: 'runner-fixture', testPaths: ['test'] }),
  );
  expect(
    run(['--runTestsByPath', 'test/first.test.ts', 'test/failed.test.ts'])
      .status,
  ).toBe(0);
  expect(commands()[0].argv).toEqual([
    'vitest',
    'run',
    join(directory, 'test/first.test.ts'),
    join(directory, 'test/failed.test.ts'),
  ]);
});

it('fails before launching Vitest if a Jest file path is missing', () => {
  const result = run([
    '--runTestsByPath',
    'test/first.test.ts',
    'test/missing.test.ts',
  ]);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('requires an existing workspace file');
  expect(existsSync(join(directory, 'argv.jsonl'))).toBe(false);
});

it('rejects an unsupported Jest selector instead of widening the run', () => {
  const result = run(['--testMatch=**/*.snapshot.test.ts']);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('is a Jest selector');
});


it.each(['ut', 'it'])('keeps %s scope through CI reports and failure retries', (scope) => {
  const scopeArg = `--test-scope=${scope}`;
  expect(run([scopeArg, '--ci'], { RUNNER_EXIT_CODE: '1' }).status).toBe(1);
  expect(existsSync(join(directory, 'junit-report/junit.xml'))).toBe(true);
  expect(existsSync(join(directory, 'html-report/index.html'))).toBe(true);
  expect(run([scopeArg, '--ci', '--only-failures']).status).toBe(0);
  const runs = commands().filter(({ argv }) => argv[0] === 'vitest');
  const selector = scope === 'ut' ? '--exclude=test/**' : '--exclude=!(test)/**';
  expect(runs.length).toBe(3); // initial, retry, report replay
  for (const command of runs) expect(command.argv).toContain(selector);
  const state = JSON.parse(readFileSync(join(directory, '.vitest/ci-run.json'), 'utf8'));
  expect(state).toMatchObject({ status: 'complete', attempt: 2 });
});

it('keeps scope on targeted retries after an unhandled runner error', () => {
  expect(run(['--test-scope=it', '--ci'], { RUNNER_EXIT_CODE: '1' }).status).toBe(1);
  expect(run(['--test-scope=it', '--ci', '--retry-file=test/first.test.ts']).status).toBe(0);
  const runs = commands().filter(({ argv }) => argv[0] === 'vitest');
  for (const command of runs) expect(command.argv).toContain('--exclude=!(test)/**');
});

it('does not read unscoped local reports for scoped failure retries', () => {
  const result = run(['--test-scope=ut', '--only-failures']);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('Scoped failure reruns require --ci');
});
