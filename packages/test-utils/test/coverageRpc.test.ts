import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);

function coverageHook(onAfterSuiteRun: (...args: any[]) => Promise<void>) {
  // Exercise the installed hook that patches/vitest+5.0.1.patch changes.
  const source = readFileSync(
    join(
      dirname(require.resolve('vitest/package.json')),
      'dist/chunks/index.DNv8WNGe.js',
    ),
    'utf8',
  );
  const hook = source.match(
    /testRunner\.onAfterRunFiles = (async \(files\) => \{[\s\S]*?\n\t\});/,
  )?.[1];
  if (!hook) throw new Error('Review the pinned Vitest coverage RPC patch.');
  const afterRun = vi.fn();
  const run = runInNewContext(`(${hook})`, {
    config: { coverage: {} },
    moduleRunner: {},
    getWorkerState: () => ({
      environment: { name: 'jsdom' },
      ctx: { projectName: 'widget' },
    }),
    takeCoverageInsideWorker: async () => ({ result: [] }),
    rpc: () => ({ onAfterSuiteRun }),
    originalOnAfterRun: afterRun,
    testRunner: {},
  }) as (files: { name: string }[]) => Promise<void>;
  return { run, afterRun };
}

it('waits for coverage delivery before completing the worker suite', async () => {
  let deliver!: () => void;
  let sent!: () => void;
  const delivered = new Promise<void>((resolve) => {
    deliver = resolve;
  });
  const requestSent = new Promise<void>((resolve) => {
    sent = resolve;
  });
  const onAfterSuiteRun = vi.fn(() => {
    sent();
    return delivered;
  });
  const { run, afterRun } = coverageHook(onAfterSuiteRun);
  const files = [{ name: 'Connect.test.tsx' }];
  const completion = run(files);
  await requestSent;
  try {
    expect(afterRun).not.toHaveBeenCalled();
  } finally {
    deliver();
    await completion;
  }
  expect(afterRun).toHaveBeenCalledWith(files);
});

it('propagates coverage delivery errors before running suite completion', async () => {
  const error = new Error('Coverage transport failed');
  const { run, afterRun } = coverageHook(vi.fn().mockRejectedValue(error));
  await expect(run([{ name: 'Connect.test.tsx' }])).rejects.toBe(error);
  expect(afterRun).not.toHaveBeenCalled();
});
