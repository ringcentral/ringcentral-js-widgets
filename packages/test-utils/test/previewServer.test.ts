import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { randomInt } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  watch,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { createConnection, createServer as createSocketServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, expect, it } from 'vitest';

const packageDirectory = dirname(dirname(fileURLToPath(import.meta.url)));
const root = join(packageDirectory, '../..');
const runner = join(packageDirectory, 'bin/run-test.js');
const directories: string[] = [];
const children: ChildProcess[] = [];

afterEach(async () => {
  for (const child of children.splice(0)) {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGTERM');
      await new Promise((resolve) => child.once('exit', resolve));
    }
  }
  for (const directory of directories.splice(0))
    rmSync(directory, { recursive: true, force: true });
});

async function freePort() {
  // Stay below the OS's outgoing-connection port range and check both sockets.
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const port = randomInt(10000, 30000);
    const servers = [createSocketServer(), createSocketServer()];
    try {
      for (const [index, server] of servers.entries())
        await new Promise<void>((resolve, reject) => {
          server.once('error', reject);
          server.listen(port + index, resolve);
        });
      return port;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw error;
    } finally {
      for (const server of servers)
        if (server.listening)
          await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  }
  throw new Error('No free preview port pair');
}

function fixture(port: number, mode = 'PREVIEW') {
  const directory = realpathSync(mkdtempSync(join(tmpdir(), 'vitest-viewer-')));
  directories.push(directory);
  const modules = join(directory, 'node_modules');
  mkdirSync(modules);
  for (const name of readdirSync(join(root, 'node_modules')))
    if (!name.startsWith('.'))
      symlinkSync(join(root, 'node_modules', name), join(modules, name));
  writeFileSync(join(directory, 'package.json'), '{"private":true}');
  writeFileSync(
    join(directory, 'vitest.config.mjs'),
    `export default { test: {
    environment: 'node', include: ['viewer.test.js'], maxWorkers: 1,
    reporters: ['json'], outputFile: 'result.json',
  } };`,
  );
  writeFileSync(
    join(directory, 'viewer.test.js'),
    `import { expect, it } from 'vitest';
import { writeFileSync } from 'node:fs';
it('captures only after the actual viewer is ready', async () => {
  const initial = await fetch(process.env.VIEWER_URL);
  expect(initial.status).toBe(200);
  expect(await initial.text()).toContain('Jest Preview Dashboard');
  expect(process.env.PREVIEW).toBe('true');
  expect(process.env.L10N_PREVIEW_URL).toBe(process.env.VIEWER_URL);
  writeFileSync('node_modules/.cache/jest-preview/index.html', '<html><head></head><body>native capture</body></html>');
  expect(await (await fetch(process.env.VIEWER_URL)).text()).toContain('native capture');
  expect(process.env.VIEWER_FAIL).not.toBe('1');
  writeFileSync('case-ran', 'ready');
});`,
  );
  const yarn = join(directory, 'yarn');
  writeFileSync(
    yarn,
    `#!${process.execPath}
const { spawnSync } = require('node:child_process');
const args = process.argv.slice(2);
if (args[0] === '--silent') args.shift();
const result = spawnSync(process.execPath, [${JSON.stringify(join(root, 'node_modules/vitest/vitest.mjs'))}, ...args.slice(1)], { stdio: 'inherit', env: process.env });
process.exit(Number.isInteger(result.status) ? result.status : 1);
`,
  );
  chmodSync(yarn, 0o755);
  return {
    directory,
    env: {
      ...process.env,
      PATH: `${directory}:${process.env.PATH}`,
      PREVIEW: mode === 'PREVIEW' ? 'true' : '',
      DEBUG: mode === 'DEBUG' ? 'preview' : '',
      L10N_CAPTURE: mode === 'L10N_CAPTURE' ? '1' : '',
      L10N_PREVIEW_URL:
        mode === 'L10N_CAPTURE' ? `http://localhost:${port}` : '',
      PORT: String(port),
      BROWSER: 'none',
      VIEWER_URL: `http://127.0.0.1:${port}/`,
    },
  };
}

async function expectClosed(port: number) {
  await new Promise<void>((resolve, reject) => {
    const socket = createConnection({ host: '127.0.0.1', port });
    socket.once('connect', () => {
      socket.destroy();
      reject(new Error(`Owned preview port ${port} is still open`));
    });
    socket.once('error', (error: NodeJS.ErrnoException) => {
      if (error.code === 'ECONNREFUSED') resolve();
      else reject(error);
    });
  });
}

it.each(['PREVIEW', 'DEBUG', 'L10N_CAPTURE'])(
  'starts a real viewer before native tests and cleans it up in %s mode',
  async (mode) => {
    const port = await freePort();
    const { directory, env } = fixture(port, mode);
    const result = spawnSync(process.execPath, [runner, '--runInBand'], {
      cwd: directory,
      env,
      encoding: 'utf8',
      timeout: 20000,
    });
    if (result.status !== 0)
      throw new Error(`${result.stdout}\n${result.stderr}`);
    expect(
      JSON.parse(readFileSync(join(directory, 'result.json'), 'utf8')).success,
    ).toBe(true);
    expect(existsSync(join(directory, 'case-ran'))).toBe(true);
    await expectClosed(port);
    await expectClosed(port + 1);
  },
  30000,
);

it('preserves a native test failure while releasing both owned viewer ports', async () => {
  const port = await freePort();
  const { directory, env } = fixture(port);
  const result = spawnSync(process.execPath, [runner], {
    cwd: directory,
    env: { ...env, VIEWER_FAIL: '1' },
    encoding: 'utf8',
    timeout: 20000,
  });
  expect(result.status).toBe(1);
  expect(
    JSON.parse(readFileSync(join(directory, 'result.json'), 'utf8'))
      .numFailedTests,
  ).toBe(1);
  await expectClosed(port);
  await expectClosed(port + 1);
}, 30000);

it('cleans up the owned viewer and watch runner on interruption', async () => {
  const port = await freePort();
  const { directory, env } = fixture(port);
  let stopWaiting = () => {};
  const ready = new Promise<void>((resolve, reject) => {
    const watcher = watch(directory, () => {
      if (existsSync(join(directory, 'case-ran'))) {
        clearTimeout(timeout);
        watcher.close();
        resolve();
      }
    });
    const timeout = setTimeout(() => {
      watcher.close();
      reject(new Error('Watch runner did not execute its initial case'));
    }, 20000);
    stopWaiting = () => {
      clearTimeout(timeout);
      watcher.close();
    };
  });
  const child = spawn(process.execPath, [runner, '--watch', '--runInBand'], {
    cwd: directory,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  children.push(child);
  let output = '';
  child.stdout?.on('data', (chunk) => {
    output += chunk;
  });
  child.stderr?.on('data', (chunk) => {
    output += chunk;
  });
  const closed = new Promise((resolve) => child.once('exit', resolve));
  try {
    await Promise.race([
      ready,
      closed.then((code) => {
        throw new Error(`Watch runner exited early (${code}): ${output}`);
      }),
    ]);
  } finally {
    stopWaiting();
  }
  child.kill('SIGINT');
  expect(await closed).toBe(130);
  await expectClosed(port);
  await expectClosed(port + 1);
}, 30000);

it.each([0, 1])(
  'rejects a busy viewer port (offset %i) without killing its owner, but keeps discovery and successful reruns as no-ops',
  async (offset) => {
    const port = await freePort();
    const server = createServer((_, response) =>
      response.end('unrelated owner'),
    );
    await new Promise<void>((resolve) => server.listen(port + offset, resolve));
    const address = server.address();
    if (!address || typeof address === 'string')
      throw new Error('Missing test port');
    const { directory, env } = fixture(port);
    const invoke = (args: string[]) =>
      spawnSync(process.execPath, [runner, ...args], {
        cwd: directory,
        env,
        encoding: 'utf8',
        timeout: 20000,
      });
    try {
      const busy = invoke([]);
      expect(busy.status).toBe(1);
      expect(busy.stderr).toContain(
        `Preview port ${address.port} is unavailable`,
      );
      const ownerUrl = `http://127.0.0.1:${address.port}/`;
      expect(await (await fetch(ownerUrl)).text()).toBe('unrelated owner');
      expect(invoke(['--listTests']).status).toBe(0);
      writeFileSync(
        join(directory, 'jest-result.json'),
        JSON.stringify({ success: true, testResults: [] }),
      );
      const rerun = invoke(['--only-failures']);
      expect(rerun.status).toBe(0);
      expect(rerun.stdout).toContain('No failed Vitest files');
      expect(await (await fetch(ownerUrl)).text()).toBe('unrelated owner');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  },
  30000,
);

it.each([false, true])(
  'readiness-checks an explicitly configured custom viewer without owning it (failure %s)',
  async (fail) => {
    const port = await freePort();
    const { directory, env } = fixture(port);
    const cache = join(directory, 'node_modules/.cache/jest-preview');
    mkdirSync(cache, { recursive: true });
    const requests: string[] = [];
    const server = createServer((request, response) => {
      requests.push(request.url || '');
      const capture = join(cache, 'index.html');
      response.end(
        existsSync(capture)
          ? readFileSync(capture)
          : '<html><title>Jest Preview Dashboard</title></html>',
      );
    });
    await new Promise<void>((resolve) => server.listen(port, resolve));
    const url = `http://127.0.0.1:${port}/capture?mode=custom`;
    try {
      const child = spawn(process.execPath, [runner], {
        cwd: directory,
        env: {
          ...env,
          L10N_PREVIEW_URL: url,
          VIEWER_URL: url,
          VIEWER_FAIL: fail ? '1' : '',
        },
        stdio: 'ignore',
      });
      children.push(child);
      const code = await new Promise((resolve) => child.once('exit', resolve));
      expect(code).toBe(fail ? 1 : 0);
      expect(requests).toEqual([
        '/capture?mode=custom',
        '/capture?mode=custom',
        '/capture?mode=custom',
      ]);
      expect(await (await fetch(url)).text()).toContain('native capture');
      await expectClosed(port + 1);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  },
  30000,
);
