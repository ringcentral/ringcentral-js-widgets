import { getTestRunnerMock } from './testRunnerMock';

export function mockAllLogs() {
  ['debug', 'info', 'warn', 'log', 'error', 'time', 'timeEnd'].forEach(
    (key) => {
      getTestRunnerMock().spyOn(console, key as never);
    },
  );
}
