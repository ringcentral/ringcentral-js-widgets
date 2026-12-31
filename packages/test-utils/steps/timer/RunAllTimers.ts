import type { StepFunction } from '@ringcentral-integration/crius';

import { getTestRunnerMock } from '../../lib/testRunnerMock';

interface RunAllTimersProps {}

export const RunAllTimers: StepFunction<RunAllTimersProps> = async () => {
  getTestRunnerMock().runAllTimers();
};
