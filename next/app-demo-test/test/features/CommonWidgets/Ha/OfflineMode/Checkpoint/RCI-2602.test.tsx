import { ConnectivityMonitor } from '@ringcentral-integration/micro-auth/src/app/services';
import {
  autorun,
  common,
  it,
  p2,
  Scenario,
  Step,
  StepFunction,
  Then,
  title,
  UseFakeTimers,
  When,
} from '@ringcentral-integration/test-utils';
/**
 * RCI-2602: Verify the app enter offline mode when disconnect network
 * https://test_it_domain/test-cases/RCI-2602
 * Preconditions:
 * User login CTI app
 * Account type(/s):
 * RC US/CA/UK/EU/AU
 * Extension type(/s):
 * Entry point(/s):
 * Entry point(/s):
 * The user is making an inbound /outbound call
 */
import { type MockInstance, vi } from 'vitest';

import { CheckContainsAlertMessage } from '../../../../../steps/Alert';
import { CommonLogin } from '../../../../../steps/CommonLogin';
import { CreateInstance } from '../../../../../steps/CreateInstance';
import { CheckCallButtonDisabled } from '../../../../../steps/Dialer';
import {
  CheckConnectivityBadge,
  MockNetworkOffline,
} from '../../../../../steps/Ha';
import {
  CreateMock as CommonCreateMock,
  MockMessageSync,
} from '../../../../../steps/Mock';
import { NavigateTo } from '../../../../../steps/Router';

@autorun(test)
@common
@it
@p2
@title('Verify the app enter offline mode when disconnect network')
export class RCI2602 extends Step {
  CreateMock: StepFunction<any, any> = CommonCreateMock;
  Login: StepFunction<any, any> = (props) => (
    <CommonLogin {...props} CreateInstance={CreateInstance} />
  );
  run() {
    const { CreateMock, Login } = this;
    let checkConnectionFuncSpy: MockInstance;
    return (
      <Scenario
        desc="The user is making an inbound /outbound call"
        action={() => [CreateMock, MockMessageSync, Login]}
      >
        <When
          desc="Disconnect the network
										Note(/s): OpenBackground > Network >  Network conditions > 'Network throttling > 'Select 'Offline'"
          action={[
            ((_, { app }) => {
              const connectivityMonitor =
                app.container.got(ConnectivityMonitor)!;
              // spy on request GET https://apps.ringcentral.com/integration/ping
              checkConnectionFuncSpy = vi
                .spyOn(connectivityMonitor, '_checkConnectionFunc')
                .mockImplementation(() => {
                  throw new Error();
                });
            }) as StepFunction,
            <UseFakeTimers />,
            <MockNetworkOffline />,
          ]}
        />
        <Then
          desc="The badge 'Offline' prompt
										Alert message: 'Sorry, something went wrong, check your network connection and try again. '
										All buttons are disabled
										Can capture the request 'https://apps.ringcentral.com/integration/ping'every 5 seconds in the background network
										Note(/s): This request may be not necessarily accurate 5s request because of network etc."
          action={() => [
            <CheckConnectivityBadge exists={true} textContent={'Offline'} />,
            <CheckContainsAlertMessage
              message={
                'Sorry, something went wrong, check your network connection and try again.'
              }
            />,
            <NavigateTo path="/dialer" />,
            <CheckCallButtonDisabled />,
            () => {
              checkConnectionFuncSpy.mockReset().mockImplementation(vi.fn());
              vi.advanceTimersByTime(5000 + 1000);
              vi.useRealTimers();
              expect(checkConnectionFuncSpy).toHaveBeenCalledTimes(1);
            },
          ]}
        />
      </Scenario>
    );
  }
}
