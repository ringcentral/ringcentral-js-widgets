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
 * RCI-2603: Verify the app should recover normal from offline mode when connected network
 * https://test_it_domain/test-cases/RCI-2603
 * Preconditions:
 * User login CTI app
 * The user has entered the offline mode
 * Note(/s):OpenBackground > Network >  Network conditions > 'Network throttling > 'Select 'Offline'
 * Account type(/s):
 * RC US/CA/UK/EU/AU
 * Extension type(/s):
 * Entry point(/s):
 *
 */
import { type MockInstance, vi } from 'vitest';

import {
  CheckCallControlPage,
  MakeOutboundCall,
} from '../../../../../steps/Call';
import { CommonLogin } from '../../../../../steps/CommonLogin';
import { CreateInstance } from '../../../../../steps/CreateInstance';
import { CheckCallButtonActive } from '../../../../../steps/Dialer';
import {
  CheckConnectivityBadge,
  MockNetworkOffline,
  MockNetworkOnline,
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
@title(
  'Verify the app should recover normal from offline mode when connected network',
)
export class RCI2603 extends Step {
  CreateMock: StepFunction<any, any> = CommonCreateMock;
  Login: StepFunction<any, any> = (props) => (
    <CommonLogin {...props} CreateInstance={CreateInstance} />
  );
  run() {
    const { CreateMock, Login } = this;
    let checkConnectionFuncSpy: MockInstance;
    return (
      <Scenario
        desc="Verify the app should recover normal from offline mode when connected network"
        action={() => [CreateMock, MockMessageSync, Login, MockNetworkOffline]}
      >
        <When
          desc="Connect the network
										Note(/s):OpenBackground > Network >  Network conditions > 'Network throttling > 'Select 'No throttling'"
          action={[
            ((_, { app }) => {
              const connectivityMonitor =
                app.container.got(ConnectivityMonitor)!;
              // spy on request GET https://apps.ringcentral.com/integration/ping
              checkConnectionFuncSpy = vi
                .spyOn(connectivityMonitor, '_checkConnectionFunc')
                .mockImplementation(vi.fn());
            }) as StepFunction,
            <UseFakeTimers />,
            <MockNetworkOnline />,
          ]}
        />
        <Then
          desc="The badge'Offline' disappear
										All buttons are enabled
										Charles can not capture the request'https://apps.ringcentral.com/integration/ping'
										User can make the call"
          action={() => [
            <CheckConnectivityBadge exists={false} />,
            <NavigateTo path="/dialer" />,
            <CheckCallButtonActive />,
            () => {
              checkConnectionFuncSpy.mockReset();
              vi.advanceTimersByTime(5000 + 1000);
              vi.useRealTimers();
              expect(checkConnectionFuncSpy).not.toHaveBeenCalled();
            },
            <MakeOutboundCall phoneNumber={'+18882556247'} />,
            <CheckCallControlPage parsedNumber={'(888) 255-6247'} />,
          ]}
        />
      </Scenario>
    );
  }
}
