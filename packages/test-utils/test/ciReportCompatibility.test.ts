import { spawnSync } from 'node:child_process';
import {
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
import { runInNewContext } from 'node:vm';
import { afterEach, expect, it } from 'vitest';

const packageDirectory = dirname(dirname(fileURLToPath(import.meta.url)));
const root = dirname(dirname(packageDirectory));
const directories: string[] = [];

afterEach(() => {
  directories.splice(0).forEach((directory) => {
    rmSync(directory, { recursive: true, force: true });
  });
});

it.each(['', 'legacy-'])(
  'publishes native results and a Jenkins-compatible %s HTML payload',
  (prefix) => {
    const directory = realpathSync(mkdtempSync(join(tmpdir(), 'ci-report-')));
    directories.push(directory);
    symlinkSync(
      join(root, 'node_modules'),
      join(directory, 'node_modules'),
      'dir',
    );
    writeFileSync(
      join(directory, 'vitest.config.mjs'),
      `import { createRequire } from 'node:module';
      const require = createRequire(import.meta.url);
      const { getReporters } = require(${JSON.stringify(join(packageDirectory, 'config/ciReporters.js'))});
      export default { test: {
        environment: 'node', include: ['*.test.js'], maxWorkers: 1,
        reporters: getReporters(${JSON.stringify(prefix)}),
      }};`,
    );
    writeFileSync(
      join(directory, 'passed.test.js'),
      `import { it, expect } from 'vitest';
      it('passes', () => expect(true).toBe(true));
      it.skip('skips', () => {});
      it.todo('todo');`,
    );
    writeFileSync(
      join(directory, 'failed.test.js'),
      `import { it, expect } from 'vitest';
      it('fails an assertion', () => expect(true).toBe(false));`,
    );
    writeFileSync(
      join(directory, 'broken.test.js'),
      "throw new Error('broken module import');",
    );
    const result = spawnSync(
      process.execPath,
      [join(root, 'node_modules/vitest/vitest.mjs'), 'run'],
      {
        cwd: directory,
        encoding: 'utf8',
        timeout: 30_000,
        env: {
          ...process.env,
          VITEST_CI: '1',
          RUN_TEST_REPORT_DIR: directory,
          RUN_TEST_BLOB_FILE: '',
        },
      },
    );
    if (result.status !== 1) {
      throw new Error(`${result.stdout}\n${result.stderr}\n${result.error}`);
    }
    const native = JSON.parse(
      readFileSync(join(directory, `${prefix}jest-result.json`), 'utf8'),
    );
    expect(native.numRuntimeErrorTestSuites).toBe(1);
    expect(native.numPassedTests).toBe(1);
    expect(native.numFailedTests).toBe(1);
    expect(native.success).toBe(false);

    let legacy: any;
    runInNewContext(
      readFileSync(
        join(
          directory,
          'html-report',
          'jest-html-reporters-attach',
          `${prefix}jest-report`,
          'result.js',
        ),
        'utf8',
      ),
      {
        window: {
          jest_html_reporters_callback__: (data: unknown) => {
            legacy = data;
          },
        },
      },
    );
    expect(legacy.numRuntimeErrorTestSuites).toBe(1);
    expect(legacy.numTotalTestSuites).toBe(3);
    expect(legacy.numFailedTests).toBe(1);
    expect(legacy.config.nonFlagArgs).toEqual([]);
    expect(
      legacy.testResults.find((file: any) =>
        file.testFilePath.endsWith('/broken.test.js'),
      ).failureMessage,
    ).toBe('broken module import');
    expect(
      legacy.testResults
        .find((file: any) => file.testFilePath.endsWith('/passed.test.js'))
        .testResults.map((test: any) => test.status),
    ).toEqual(['passed', 'pending', 'todo']);
    expect(
      readFileSync(join(directory, 'html-report', 'index.html'), 'utf8').length,
    ).toBeGreaterThan(1000);
    expect(
      readFileSync(
        join(directory, 'html-report', `${prefix}jest-report.html`),
        'utf8',
      ),
    ).toContain('jest-html-reporters-attach');
  },
);
