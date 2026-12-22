import { spawnSync } from 'node:child_process';
import {
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, expect, it } from 'vitest';

const project = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const forwarder = join(project, 'scripts/run-react18-test.js');
const directories: string[] = [];

afterEach(() => {
  directories.splice(0).forEach((directory) => {
    rmSync(directory, { recursive: true, force: true });
  });
});

function run({
  status = 0,
  signal = '',
  nodeOptions = '',
  missingYarn = false,
} = {}) {
  const directory = realpathSync(
    mkdtempSync(join(tmpdir(), 'react18-test-forwarder-')),
  );
  directories.push(directory);
  const output = join(directory, 'child.json');
  if (!missingYarn) {
    writeFileSync(
      join(directory, 'yarn'),
      `#!${process.execPath}
const fs = require('node:fs');
fs.writeFileSync(process.env.FIXTURE_OUTPUT, JSON.stringify({
  args: process.argv.slice(2),
  common: process.env.COMMON,
  nodeOptions: process.env.NODE_OPTIONS,
}));
if (process.env.FIXTURE_SIGNAL) process.kill(process.pid, process.env.FIXTURE_SIGNAL);
else process.exit(Number(process.env.FIXTURE_STATUS));
`,
      { mode: 0o755 },
    );
  }
  const result = spawnSync(
    process.execPath,
    [forwarder, 'test/file with spaces.test.ts', '--coverage'],
    {
      cwd: directory,
      encoding: 'utf8',
      timeout: 10000,
      env: {
        ...process.env,
        PATH: missingYarn
          ? directory
          : `${directory}${delimiter}${process.env.PATH}`,
        COMMON: '',
        NODE_OPTIONS: nodeOptions,
        FIXTURE_OUTPUT: output,
        FIXTURE_STATUS: String(status),
        FIXTURE_SIGNAL: signal,
      },
    },
  );
  return { result, readChild: () => JSON.parse(readFileSync(output, 'utf8')) };
}

it('forwards argument boundaries and prepares COMMON with the default heap', () => {
  const { result, readChild } = run();
  expect(result.status).toBe(0);
  expect(readChild()).toEqual({
    args: ['run-test', 'test/file with spaces.test.ts', '--coverage'],
    common: 'true',
    nodeOptions: '--max-old-space-size=12288',
  });
});

it('preserves an explicitly configured caller heap limit', () => {
  const { result, readChild } = run({
    nodeOptions: '--max-old-space-size=1024 --trace-warnings',
  });
  expect(result.status).toBe(0);
  expect(readChild().nodeOptions).toBe(
    '--max-old-space-size=1024 --trace-warnings',
  );
});

it.each([0, 7])('preserves a natural child exit code of %s', (status) => {
  expect(run({ status }).result.status).toBe(status);
});

it.each(['SIGTERM', 'SIGINT'])(
  'fails when the owned Yarn child terminates with %s',
  (signal) => {
    const { result, readChild } = run({ signal });
    expect(readChild().args[0]).toBe('run-test');
    expect(result.status).toBe(1);
  },
);

it('fails if the owning Yarn child cannot start', () => {
  const { result } = run({ missingYarn: true });
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('ENOENT');
});
