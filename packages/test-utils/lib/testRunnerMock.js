/**
 * Get the mock API of the current test runner.
 *
 * Returns the runner-agnostic mock API object:
 * - `jest` when running under Jest (injected as a module global by jest);
 * - `vi` when running under Vitest.
 *
 * This keeps shared test utilities usable by packages that still run on Jest
 * and by packages already migrated to Vitest.
 */
function getTestRunnerMock() {
  // The jest.fn bridge for vendor packages is not the current runner API.
  // Excluded Jest projects can also install an inert vi.mock stub, so only
  // prefer a real Vitest API here.
  // eslint-disable-next-line no-undef
  const vitestRunner = typeof vi === 'undefined' ? globalThis.vi : vi;
  if (typeof vitestRunner?.isFakeTimers === 'function') {
    return vitestRunner;
  }
  // eslint-disable-next-line no-undef
  const jestRunner = typeof jest === 'undefined' ? globalThis.jest : jest;
  if (jestRunner) {
    return jestRunner;
  }
  throw new Error(
    'No test runner mock API (jest / vi) available in the current runtime',
  );
}

exports.getTestRunnerMock = getTestRunnerMock;
