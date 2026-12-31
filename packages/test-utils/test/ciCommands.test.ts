import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
  mkdirSync,
  existsSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, expect, it } from 'vitest';

const packageDirectory = dirname(dirname(fileURLToPath(import.meta.url)));
const root = dirname(dirname(packageDirectory));
const runner = join(packageDirectory, 'bin/run-test.js');
const directories: string[] = [];
const quote = (value: string) => `'${value.replace(/'/g, "'\\''")}'`;

afterEach(() =>
  directories
    .splice(0)
    .forEach((directory) =>
      rmSync(directory, { recursive: true, force: true }),
    ),
);

function fixture({
  prefix = '',
  jest = false,
  standalone = false,
  projects = false,
} = {}) {
  const directory = realpathSync(
    mkdtempSync(
      join(tmpdir(), jest ? 'ci-command-contract-' : 'ci command contract '),
    ),
  );
  directories.push(directory);
  for (const name of ['bin', 'test', 'src', 'other'])
    mkdirSync(join(directory, name));
  symlinkSync(
    join(root, 'node_modules'),
    join(directory, 'node_modules'),
    'dir',
  );
  const yarnCli = process.env.npm_execpath;
  if (!yarnCli)
    throw new Error(
      'Run CI command contracts through the package Yarn script.',
    );
  writeFileSync(
    join(directory, 'package.json'),
    JSON.stringify({
      name: 'ci-command-fixture',
      private: true,
      testMaxWorkers: 1,
      scripts: {
        test: `COMMON=true PATH=${quote(join(directory, 'bin'))}:"$PATH" ${quote(process.execPath)} ${quote(runner)}`,
        'tsc-check': 'fixture-type-check',
      },
    }),
  );
  const relay = join(directory, 'bin/yarn');
  writeFileSync(
    relay,
    `#!${process.execPath}
const { appendFileSync } = require('node:fs');
const { spawnSync } = require('node:child_process');
const args = process.argv.slice(2);
if (args[0] === 'tsc-check' || (args[0] === 'nx' && args[2] === '@ringcentral-integration/mock:buildIDB')) {
  appendFileSync(${JSON.stringify(join(directory, 'preparation.log'))}, args[0] + '\\n');
  process.exit(0);
}
const result = spawnSync(${JSON.stringify(process.execPath)}, [${JSON.stringify(yarnCli)}, ...args], { stdio: 'inherit', env: process.env });
process.exit(Number.isInteger(result.status) ? result.status : 1);
`,
  );
  chmodSync(relay, 0o755);

  if (jest) {
    writeFileSync(
      join(directory, 'jest.config.cjs'),
      `module.exports = {
      rootDir: __dirname, testEnvironment: 'node', testMatch: ['<rootDir>/test/*.test.js'],
      cacheDirectory: ${JSON.stringify(join(directory, '.jest-cache'))},
      coverageDirectory: ${JSON.stringify(join(directory, 'coverage'))},
    };`,
    );
  } else {
    writeFileSync(
      join(directory, 'vitest.config.mjs'),
      `
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { getReporters, getCIReporters } = require(${JSON.stringify(join(packageDirectory, 'config/ciReporters.js'))});
const base = ${standalone ? "{ globals: true, coverage: { provider: 'v8' } }" : `require(${JSON.stringify(join(packageDirectory, 'config/getBaseVitestConfig.js'))}).getBaseVitestConfig().test`};
export default { test: {
  fsModuleCachePath: ${JSON.stringify(join(directory, 'module-cache'))},
  ...base, environment: 'node', include: ${projects ? '[]' : "['test/*.test.ts']"}, setupFiles: [], globalSetup: [],
  deps: { optimizer: { ssr: { enabled: false }, client: { enabled: false } } },
  reporters: ${standalone ? 'getCIReporters' : 'getReporters'}(${JSON.stringify(prefix)}),
  coverage: { ...base.coverage, include: ['src/*.ts'], reporter: ['json', 'lcov'] },
  ${projects ? "projects: [{ test: { name: 'unit', environment: 'node', globals: true, include: ['test/passed.test.ts'] } }, { test: { name: 'browser', environment: 'node', globals: true, include: ['test/RCI-1234.test.ts'] } }]," : ''}
} };
`,
    );
  }
  const extension = jest ? 'js' : 'ts';
  const imports = jest ? '' : "import { expect, it } from 'vitest';\n";
  const fsImport = jest
    ? "const { appendFileSync } = require('node:fs');\n"
    : "import { appendFileSync } from 'node:fs';\n";
  writeFileSync(
    join(directory, `src/passed.${extension}`),
    jest
      ? 'exports.firstRound = (value) => value + 1;'
      : 'export const firstRound = (value: number) => value + 1;',
  );
  writeFileSync(
    join(directory, `src/retried.${extension}`),
    jest
      ? 'exports.rerun = (value) => value + 2;'
      : 'export const rerun = (value: number) => value + 2;',
  );
  writeFileSync(
    join(directory, `test/passed.test.${extension}`),
    imports +
      fsImport +
      (jest
        ? "const { firstRound } = require('../src/passed');\n"
        : "import { firstRound } from '../src/passed';\n") +
      `appendFileSync(${JSON.stringify(join(directory, 'executions.log'))}, 'passed\\n');
it('keeps a first-round success', () => { expect(firstRound(1)).toBe(2); });`,
  );
  writeFileSync(
    join(directory, `test/RCI-1234.test.${extension}`),
    imports +
      fsImport +
      (jest
        ? "const { rerun } = require('../src/retried');\n"
        : "import { rerun } from '../src/retried';\n") +
      `appendFileSync(${JSON.stringify(join(directory, 'executions.log'))}, 'retried\\n');
it('preserves the package environment', () => {
  expect(process.env.COMMON).toBe('true');
  ${jest ? '' : "expect(process.env.CI).toBe('true');"}
});
it('passes after the CI retry trigger', () => {
  expect(rerun(1)).toBe(3);
  expect(process.env.CI_CONTRACT_PASS).toBe('1');
});`,
  );
  writeFileSync(
    join(directory, `other/never.test.${extension}`),
    "throw new Error('Out-of-scope test must not run');",
  );

  const parentReportDirectory = join(directory, 'parent-report');
  const invoke = (args: string[], pass = false) =>
    spawnSync(process.execPath, [yarnCli, ...args], {
      cwd: directory,
      encoding: 'utf8',
      timeout: 45_000,
      env: {
        ...process.env,
        PATH: `${join(directory, 'bin')}:${dirname(process.execPath)}:${process.env.PATH}`,
        RUN_TEST_BUILD_ID: directory,
        RUN_TEST_REPORT_DIR: parentReportDirectory,
        RUN_TEST_BLOB_FILE: join(parentReportDirectory, 'blob.json'),
        CI_CONTRACT_PASS: pass ? '1' : '',
      },
    });
  return { directory, extension, invoke, parentReportDirectory, prefix };
}

const readJson = (filename: string) =>
  JSON.parse(readFileSync(filename, 'utf8'));
const output = (result: ReturnType<typeof spawnSync>) =>
  `${result.stdout}\n${result.stderr}\n${result.error?.message || ''}`.slice(
    -8000,
  );

const expectStatus = (result: ReturnType<typeof spawnSync>, status: number) => {
  if (result.status !== status) throw new Error(output(result));
  expect(result.status).toBe(status);
};

it.each([
  { label: 'standard', prefix: '' },
  { label: 'legacy', prefix: 'legacy-' },
  { label: 'standalone', prefix: '', standalone: true },
  { label: 'multiple projects', prefix: '', projects: true },
])(
  'runs the original CI commands with native Vitest ($label)',
  (options) => {
    const { prefix } = options;
    const { directory, invoke, parentReportDirectory } = fixture(options);
    const listed = invoke(['run-test', '--listTests']);
    expectStatus(listed, 0);
    const paths = listed.stdout
      .split('\n')
      .filter((line) => line.startsWith('/') && line.endsWith('.test.ts'));
    expect(paths.sort()).toEqual(
      [
        join(directory, 'test/RCI-1234.test.ts'),
        join(directory, 'test/passed.test.ts'),
      ].sort(),
    );
    expect(existsSync(join(directory, 'executions.log'))).toBe(false);
    expect(existsSync(join(directory, 'preparation.log'))).toBe(false);

    const first = invoke([
      'test',
      'test/',
      '--ci',
      '--coverage',
      '--workerIdleMemoryLimit=800M',
    ]);
    expectStatus(first, 1);
    const reportName = `${prefix}jest-result.json`;
    if (!existsSync(join(directory, reportName)))
      throw new Error(output(first));
    expect(readJson(join(directory, reportName)).numTotalTests).toBe(3);
    const firstCoverage = readJson(
      join(directory, 'coverage/coverage-final.json'),
    );
    expect(Object.keys(firstCoverage)).toContain(
      join(directory, 'src/passed.ts'),
    );

    const retryArgs = [
      'test',
      '--ci',
      '--coverage',
      '--only-failures',
      '--workerIdleMemoryLimit=800M',
    ];
    const retried = invoke(retryArgs, true);
    expectStatus(retried, 0);
    expect(existsSync(parentReportDirectory)).toBe(false);
    const final = readJson(join(directory, reportName));
    expect(final.numTotalTests).toBe(3);
    expect(final.numPassedTests).toBe(3);
    expect(final.numFailedTests).toBe(0);
    expect(final.testResults).toHaveLength(2);
    expect(
      final.testResults.every(
        ({ status }: { status: string }) => status === 'passed',
      ),
    ).toBe(true);
    expect(
      readFileSync(join(directory, 'executions.log'), 'utf8')
        .trim()
        .split('\n')
        .sort(),
    ).toEqual(['passed', 'retried', 'retried']);
    expect(
      readFileSync(join(directory, 'preparation.log'), 'utf8')
        .trim()
        .split('\n'),
    ).toEqual(['tsc-check', 'nx', 'nx']);

    const coverage = readJson(join(directory, 'coverage/coverage-final.json'));
    for (const filename of ['passed.ts', 'retried.ts']) {
      expect(
        Object.values(coverage[join(directory, 'src', filename)].s).some(
          (count) => Number(count) > 0,
        ),
      ).toBe(true);
    }
    expect(
      readFileSync(join(directory, 'coverage/lcov.info'), 'utf8'),
    ).toContain('passed.ts');
    const junit = readFileSync(
      join(directory, 'junit-report', `${prefix}junit.xml`),
      'utf8',
    );
    expect(junit).toContain('tests="3"');
    expect(junit).toContain('classname="RCI-1234"');
    expect(junit).not.toContain('<failure');
    const html = readFileSync(
      join(directory, 'html-report', `${prefix}jest-report.html`),
    );
    expect(html.length).toBeGreaterThan(1000);
    expect(html.toString()).toContain('jest-html-reporters-attach');
    expect(
      readFileSync(join(directory, 'html-report/index.html')).length,
    ).toBeGreaterThan(1000);
    expect(final.numRuntimeErrorTestSuites).toBe(0);
    const legacyPayload = readFileSync(
      join(
        directory,
        'html-report',
        'jest-html-reporters-attach',
        `${prefix}jest-report`,
        'result.js',
      ),
      'utf8',
    );
    const legacy = JSON.parse(
      legacyPayload
        .replace('window.jest_html_reporters_callback__(', '')
        .slice(0, -1),
    );
    expect(legacy.numPassedTests).toBe(3);
    expect(legacy.numFailedTests).toBe(0);
    expect(legacy.numRuntimeErrorTestSuites).toBe(0);
    expect(legacy.testResults).toHaveLength(2);
    const state = readJson(join(directory, '.vitest/ci-run.json'));
    expect(state.attempt).toBe(2);
    expect(state.blobHashes).toHaveLength(2);
    expect(state.coverageDirectory).toBe(join(directory, 'coverage'));

    const noFailures = invoke(retryArgs, true);
    expectStatus(noFailures, 0);
    expect(noFailures.stdout).toContain('No failed Vitest files');
    expect(readJson(join(directory, '.vitest/ci-run.json')).attempt).toBe(2);
  },
  60_000,
);

it('keeps the original CI commands working for a native Jest project', () => {
  const { directory, invoke } = fixture({ jest: true });
  const listed = invoke(['run-test', '--listTests']);
  expectStatus(listed, 0);
  expect(listed.stdout).toContain(join(directory, 'test/passed.test.js'));
  expect(existsSync(join(directory, 'executions.log'))).toBe(false);
  const first = invoke([
    'test',
    'test/',
    '--ci',
    '--coverage',
    '--workerIdleMemoryLimit=800M',
  ]);
  expectStatus(first, 1);
  expect(readJson(join(directory, 'jest-result.json')).numFailedTests).toBe(1);
  const retry = invoke(
    [
      'test',
      '--ci',
      '--coverage',
      '--only-failures',
      '--workerIdleMemoryLimit=800M',
    ],
    true,
  );
  expectStatus(retry, 0);
  expect(readJson(join(directory, 'jest-result.json')).numFailedTests).toBe(0);
  expect(
    readFileSync(join(directory, 'executions.log'), 'utf8')
      .trim()
      .split('\n')
      .sort(),
  ).toEqual(['passed', 'retried', 'retried']);
}, 60_000);


it('runs UT-only CI with native coverage, same-scope retries and empty shards', () => {
  const { directory, invoke } = fixture({ standalone: true });
  const config = join(directory, 'vitest.config.mjs');
  writeFileSync(config, readFileSync(config, 'utf8').replace("['test/*.test.ts']", "['{src,test}/*.test.ts']"));
  for (const name of ['passed', 'RCI-1234']) {
    writeFileSync(join(directory, `src/${name}.test.ts`), readFileSync(join(directory, `test/${name}.test.ts`), 'utf8'));
  }
  // IT must never be evaluated, including during report merging and retries.
  writeFileSync(join(directory, 'test/RCI-1234.test.ts'), "throw new Error('IT must not run in UT CI');");
  const packageFile = join(directory, 'package.json');
  const pkg = readJson(packageFile);
  pkg.scripts.ut = 'yarn test --test-scope=ut';
  writeFileSync(packageFile, JSON.stringify(pkg));
  const args = ['ut', '--ci', '--coverage'];
  expectStatus(invoke(args), 1);
  expectStatus(invoke([...args, '--only-failures'], true), 0);
  const report = readJson(join(directory, 'jest-result.json'));
  expect(report.success).toBe(true);
  expect(report.numTotalTests).toBe(3);
  expect(report.testResults.map(({ name }: { name: string }) => name).sort()).toEqual([
    join(directory, 'src/RCI-1234.test.ts'), join(directory, 'src/passed.test.ts'),
  ]);
  for (const filename of ['junit-report/junit.xml', 'html-report/index.html', 'coverage/lcov.info']) {
    expect(existsSync(join(directory, filename))).toBe(true);
  }
  expect(readFileSync(join(directory, 'executions.log'), 'utf8').trim().split('\n').sort()).toEqual(['passed', 'retried', 'retried']);
  expect(readFileSync(join(directory, 'coverage/lcov.info'), 'utf8')).toContain('SF:src/passed.ts');
  expectStatus(invoke([...args, '--shard=5/5'], true), 0);
  expect(readJson(join(directory, 'jest-result.json'))).toMatchObject({ success: true, testResults: [] });
}, 120_000);
