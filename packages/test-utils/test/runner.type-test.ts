import {
  createMockAction,
  createNonKeyMockAction,
} from '../lib/createMockAction';
import { jestFakeTimersAreEnabled } from '../lib/jestFakeTimersAreEnabled';
import { getTestRunnerMock } from '../lib/testRunnerMock';

const legacyTimerState: boolean = jestFakeTimersAreEnabled();
const runner = getTestRunnerMock();
const mock = runner.fn((value: string) => value.length);
const result: number = mock('test');
// @ts-expect-error The original function's parameter type remains enforced.
mock(1);
mock.mockReturnValue(1);
// @ts-expect-error The shared runner preserves the mocked function's return type.
mock.mockReturnValue('one');

const target = { method: (value: string) => value.length };
runner.spyOn(target, 'method').mockReturnValue(1);
// @ts-expect-error The original method's return type remains enforced.
runner.spyOn(target, 'method').mockReturnValue('one');
// @ts-expect-error Spies reject methods absent from the target.
runner.spyOn(target, 'missing');

const keyedAction = createMockAction();
keyedAction.addListener('event', (value: unknown) => void value);
const unkeyedAction = createNonKeyMockAction();
unkeyedAction.addListener((value: unknown) => void value);

runner.useFakeTimers();
runner.advanceTimersByTime(100);
const asyncAdvance: Promise<void | import('vitest').VitestUtils> =
  runner.advanceTimersByTimeAsync(100);
const timerCount: number = runner.getTimerCount();
runner.useRealTimers();

// @ts-expect-error A runner-specific loader requires narrowing first.
runner.requireActual('legacy-module');
if ('requireActual' in runner) {
  const actual: { value: number } = runner.requireActual<{ value: number }>(
    'legacy-module',
  );
  void actual;
} else {
  const actual: Promise<{ value: number }> = runner.importActual<{
    value: number;
  }>('native-module');
  void actual;
}

void [legacyTimerState, result, asyncAdvance, timerCount];
