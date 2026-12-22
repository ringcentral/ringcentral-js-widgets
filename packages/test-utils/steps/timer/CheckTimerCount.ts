import type { StepFunction } from '@ringcentral-integration/crius';

import { getTestRunnerMock } from '../../lib/testRunnerMock';

interface CheckTimerCountProps {
  /**
   * number of expect timer count
   */
  count: number;
}

export const CheckTimerCounts: StepFunction<CheckTimerCountProps> = async ({
  count,
}) => {
  expect(getTestRunnerMock().getTimerCount()).toBe(count);
};
