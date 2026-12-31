import { jsdocTests } from 'jsdoc-tests';
import { vi } from 'vitest';

// jsdoc-tests writes example snapshot files and calls the given loader with
// each file path; the loader must execute the example through the vitest
// pipeline (native require of the generated .ts file fails on workspace
// imports), so collect the vi.importActual promises and await them.
async function runJsdocTests(file: string) {
  const pending: Promise<unknown>[] = [];
  const loader = ((modulePath: string) => {
    pending.push(vi.importActual(modulePath));
    return undefined;
  }) as unknown as NodeRequire;
  jsdocTests(file, __dirname, loader);
  await Promise.all(pending);
}

test('test base PlatformMock', async () => {
  await runJsdocTests('../../src/PlatformMock.ts');
});

test('test base RcMock', async () => {
  await runJsdocTests('../../src/RcMock.ts');
});
