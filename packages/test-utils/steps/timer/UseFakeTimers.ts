import type { StepFunction } from '@ringcentral-integration/crius';

import { getTestRunnerMock } from '../../lib/testRunnerMock';

interface UseFakeTimersProps {}

export const UseFakeTimers: StepFunction<UseFakeTimersProps> = async () => {
  getTestRunnerMock().useFakeTimers();
};
