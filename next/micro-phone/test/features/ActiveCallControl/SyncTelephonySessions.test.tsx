import {
  AdvanceTimersByTime,
  Given,
  Scenario,
  Step,
  Then,
  UseFakeTimers,
  When,
  autorun,
  it,
  title,
} from '@ringcentral-integration/test-utils';
import { vi } from 'vitest';

import { ActiveCallControl } from '../../../src/app/services';
import { type Context } from '../../interfaces';
import { LoginWithMock } from '../../steps/Entry';

@autorun(test)
@it
@title('Sync telephony sessions test')
class SyncTelephonySessionsTest extends Step {
  run() {
    let activeCallControl: ActiveCallControl;
    let fetchDataSpy: import('vitest').MockInstance;
    let syncDataSpy: import('vitest').MockInstance;
    return (
      <Scenario desc="Sync telephony sessions test">
        <Given
          desc="App started with user logged in"
          action={[
            <LoginWithMock />,
            <UseFakeTimers />,
            (_: unknown, context: Context) => {
              activeCallControl = context.app.container.got(ActiveCallControl)!;
              expect(activeCallControl).toBeDefined();
              fetchDataSpy = vi.spyOn(activeCallControl, 'fetchData');
              syncDataSpy = vi.spyOn(activeCallControl, '_syncData');
            },
          ]}
        />
        <When
          desc="Start sync telephony sessions"
          action={async () => {
            const promise1 = activeCallControl.fetchData();
            const promise2 = activeCallControl.fetchData();
            expect((activeCallControl as any)._promise).toBeTruthy();
            await Promise.all([promise1, promise2]);
            expect(syncDataSpy).toHaveBeenCalledTimes(1);
          }}
        />
        <Then
          desc="Promise reference should be cleared after fetch"
          action={() => {
            expect((activeCallControl as any)._promise).toBeFalsy();
          }}
        />
        <When
          desc="Last successful sync is older than ttl"
          action={async (_: unknown, context: Context) => {
            await AdvanceTimersByTime(
              { ms: activeCallControl.ttl + 1 },
              context,
            );
          }}
        />
        <When
          desc="Sync data failed"
          action={() => {
            vi.spyOn(activeCallControl as any, '_retry');
            syncDataSpy.mockRejectedValueOnce(new Error('Sync data failed'));
          }}
        />
        <Then
          desc="Retry should be scheduled without rejecting fetchData"
          action={async () => {
            await expect(
              (activeCallControl as any)._fetchData(),
            ).resolves.toBeUndefined();
            expect((activeCallControl as any)._retry).toHaveBeenCalledTimes(1);
          }}
        />
        <When
          desc="Retry syncing data is scheduled"
          action={async (_: unknown, context: Context) => {
            // Count the retry without resuming the real sync after resetting the spy.
            fetchDataSpy.mockReset().mockImplementation(() => undefined);
            await AdvanceTimersByTime(
              { ms: activeCallControl.timeToRetry },
              context,
            );
          }}
        />
        <Then
          desc="fetchData should be called again"
          action={async () => {
            expect(fetchDataSpy).toHaveBeenCalledTimes(1);
          }}
        />
      </Scenario>
    );
  }
}
