const { spawn } = require('child_process');
const http = require('http');
const https = require('https');
const net = require('net');
const { constants } = require('os');
const path = require('path');

function getPreviewTarget(env) {
  const url = env.L10N_PREVIEW_URL ? new URL(env.L10N_PREVIEW_URL) : undefined;
  if (url && !['http:', 'https:'].includes(url.protocol))
    throw new Error('Preview readiness requires an HTTP or HTTPS URL.');
  if (
    url &&
    (url.protocol !== 'http:' ||
      !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
      url.pathname !== '/' ||
      url.search ||
      url.hash ||
      url.username ||
      url.password)
  ) {
    return { url, owned: false };
  }
  const port = Number(url ? url.port || 80 : env.PORT || 3336);
  if (!Number.isInteger(port) || port < 1 || port > 65534)
    throw new Error('Preview requires an HTTP port between 1 and 65534.');
  return { url: new URL(`http://127.0.0.1:${port}/`), port, owned: true };
}

function checkPort(port) {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', () =>
      reject(
        new Error(
          `Preview port ${port} is unavailable; stop its existing owner or select another port.`,
        ),
      ),
    );
    server.listen(port, () => server.close(resolve));
  });
}

function checkHttp(url, signal) {
  return new Promise((resolve, reject) => {
    const transport = url.protocol === 'https:' ? https : http;
    const request = transport.get(url, (response) => {
      response.resume();
      response.on('end', () => {
        if (response.statusCode >= 200 && response.statusCode < 400) resolve();
        else
          reject(
            new Error(
              `Preview readiness returned HTTP ${response.statusCode}.`,
            ),
          );
      });
    });
    request.once('error', reject);
    const abort = () =>
      request.destroy(new Error('Preview readiness interrupted.'));
    signal.addEventListener('abort', abort, { once: true });
    const timeout = setTimeout(
      () => request.destroy(new Error('Preview HTTP readiness timed out.')),
      3000,
    );
    request.once('close', () => {
      clearTimeout(timeout);
      signal.removeEventListener('abort', abort);
    });
  });
}

/** Start the real viewer and retain ownership of its single Node process. */
async function startPreviewServer({ cwd, env, signal }) {
  const target = getPreviewTarget(env);
  if (!target.owned) {
    signal.throwIfAborted();
    await checkHttp(target.url, signal);
    return { url: target.url, stop: async () => {} };
  }
  const { port } = target;
  await checkPort(port);
  await checkPort(port + 1);
  signal.throwIfAborted();
  const executable = path.join(
    path.dirname(require.resolve('jest-preview/package.json')),
    'dist/cli/previewServer.js',
  );
  const child = spawn(process.execPath, [executable], {
    cwd,
    env: { ...env, PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const closed = new Promise((resolve) => {
    child.once('error', (error) => resolve({ error }));
    child.once('exit', (code, exitSignal) =>
      resolve({ code, signal: exitSignal }),
    );
  });
  const stop = async () => {
    if (child.exitCode === null && child.signalCode === null)
      child.kill('SIGTERM');
    await closed;
  };
  const abort = () => child.kill('SIGTERM');
  signal.addEventListener('abort', abort, { once: true });
  child.stderr.pipe(process.stderr);
  let output = '';
  let ready = false;
  let timer;
  try {
    await Promise.race([
      new Promise((resolve, reject) => {
        timer = setTimeout(
          () => reject(new Error('Preview startup timed out.')),
          10000,
        );
        child.stdout.on('data', (chunk) => {
          process.stdout.write(chunk);
          if (!ready) {
            output += chunk.toString();
            if (
              output.includes(`Jest Preview Server listening on port ${port}`)
            ) {
              ready = true;
              output = '';
              resolve();
            }
          }
        });
      }),
      closed.then(({ error, code, signal: exitSignal }) => {
        throw (
          error ||
          new Error(`Preview exited before readiness (${exitSignal || code}).`)
        );
      }),
    ]);
    signal.throwIfAborted();
    await checkHttp(target.url, signal);
    return { url: target.url, closed, stop };
  } catch (error) {
    await stop();
    throw error;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', abort);
  }
}

function killCommand(command, signal) {
  if (!command?.pid || command.exitCode !== null) return;
  try {
    if (process.platform === 'win32') command.kill(signal);
    else process.kill(-command.pid, signal);
  } catch (error) {
    if (error.code !== 'ESRCH') throw error;
  }
}

/** Keep the owned viewer alive for one runner invocation, including watch. */
async function runWithPreviewServer({ cwd, env, run }) {
  const controller = new AbortController();
  let viewer;
  let command;
  let receivedSignal;
  const onSignal = (signal) => {
    receivedSignal = signal;
    controller.abort();
    killCommand(command, signal);
    viewer?.stop();
  };
  const interrupt = () => onSignal('SIGINT');
  const terminate = () => onSignal('SIGTERM');
  process.on('SIGINT', interrupt);
  process.on('SIGTERM', terminate);
  try {
    viewer = await startPreviewServer({ cwd, env, signal: controller.signal });
    controller.signal.throwIfAborted();
    command = run({
      detached: process.platform !== 'win32',
      env: { ...env, L10N_PREVIEW_URL: viewer.url.href },
    });
    const result = await Promise.race([
      command,
      ...(viewer.closed
        ? [
            viewer.closed.then(() => {
              throw new Error(
                'Preview server exited while tests were running.',
              );
            }),
          ]
        : []),
    ]);
    return receivedSignal
      ? { exitCode: 128 + constants.signals[receivedSignal] }
      : result;
  } catch (error) {
    killCommand(command, 'SIGTERM');
    if (command) await command.catch(() => {});
    if (receivedSignal)
      return { exitCode: 128 + constants.signals[receivedSignal] };
    throw error;
  } finally {
    await viewer?.stop();
    process.removeListener('SIGINT', interrupt);
    process.removeListener('SIGTERM', terminate);
  }
}

exports.runWithPreviewServer = runWithPreviewServer;
