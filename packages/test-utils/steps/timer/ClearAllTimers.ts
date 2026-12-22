import type { StepFunction } from '@ringcentral-integration/crius';

import { getTestRunnerMock } from '../../lib/testRunnerMock';

interface ClearAllTimersProps {}

export const ClearAllTimers: StepFunction<ClearAllTimersProps> = async () => {
  getTestRunnerMock().clearAllTimers();
};
