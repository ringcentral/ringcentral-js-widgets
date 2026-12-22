import type { StepFunction } from '@ringcentral-integration/crius';
import { act } from '@testing-library/react';

import { getTestRunnerMock } from '../../lib/testRunnerMock';

interface AdvanceTimersByTimeProps {
  ms: number;
}

export const AdvanceTimersByTime: StepFunction<
  AdvanceTimersByTimeProps
> = async ({ ms }) => {
  await act(async () => {
    await getTestRunnerMock().advanceTimersByTimeAsync(ms);
  });
};
