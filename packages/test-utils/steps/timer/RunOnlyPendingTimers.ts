import type { StepFunction } from '@ringcentral-integration/crius';

import { getTestRunnerMock } from '../../lib/testRunnerMock';

interface RunOnlyPendingTimersProps {}

export const RunOnlyPendingTimers: StepFunction<
  RunOnlyPendingTimersProps
> = async () => {
  getTestRunnerMock().runOnlyPendingTimers();
};
