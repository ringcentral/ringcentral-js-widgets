import type { StepFunction } from '@ringcentral-integration/crius';

import { getTestRunnerMock } from '../../lib/testRunnerMock';

interface UseRealTimersProps {}

export const UseRealTimers: StepFunction<UseRealTimersProps> = async () => {
  getTestRunnerMock().useRealTimers();
};
