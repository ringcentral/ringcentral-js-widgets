import { createMockAction, StepFunction } from '../lib';
import { getTestRunnerMock } from '../lib/testRunnerMock';

interface MockWindowEventListenerProps {}
export const windowListenerSpy = createMockAction();

export const MockWindowEventListener: StepFunction<
  MockWindowEventListenerProps
> = async (props, context) => {
  getTestRunnerMock()
    .spyOn(global.window, 'addEventListener')
    .mockImplementation(windowListenerSpy.addListener);

  getTestRunnerMock()
    .spyOn(global.window, 'removeEventListener')
    .mockImplementation(windowListenerSpy.removeListener);
};
