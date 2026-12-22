import {
  autorun,
  examples,
  Given,
  Scenario,
  Step,
  Then,
  title,
  When,
} from '@ringcentral-integration/test-utils';

import { Presence } from '../../modules/Presence';
import { mockModuleGenerator } from '../lib/mockModule';

class MockAuth {
  loggedIn = true;
  async logout() {
    this.loggedIn = false;
  }
}

class MockAlert {
  args: any = null;
  danger(...args: any[]) {
    this.args = args;
  }
}

@autorun(test)
@title('Presence Module _processRawActiveCalls')
class PresenceProcessRawActiveCalls extends Step {
  run() {
    return (
      <Scenario desc="Process raw presence active calls">
        <Given
          desc="A mock module without existing active calls"
          action={(_: any, context: any) => {
            context.mockModule = mockModuleGenerator({
              activeCalls: [],
            });
            context.rawCall = {
              sessionId: '1',
              direction: 'Outbound',
              telephonySessionId: 'telephonySessionId-1',
              startTime: 500,
              from: '+16505550100',
              to: '+16505550101',
            } as any;
          }}
        />
        <When
          desc="Process the raw active call"
          action={(_: any, context: any) => {
            context.result = Presence.prototype._processRawActiveCalls.call(
              context.mockModule,
              [context.rawCall],
              1,
              1000,
            );
          }}
        />
        <Then
          desc="The new call should be normalized with a non-positive offset"
          action={(_: any, context: any) => {
            expect(context.result).toEqual([
              {
                sessionId: '1',
                direction: 'Outbound',
                telephonySessionId: 'telephonySessionId-1',
                startTime: 500,
                from: { phoneNumber: '+16505550100' },
                to: { phoneNumber: '+16505550101' },
                offset: 0,
              },
            ]);
          }}
        />
        <Given
          desc="A mock module with an existing active call"
          action={(_: any, context: any) => {
            context.mockModule = mockModuleGenerator({
              activeCalls: [
                {
                  sessionId: '1',
                  direction: 'Outbound',
                  telephonySessionId: 'telephonySessionId-1',
                  startTime: 900,
                  keptField: 'kept',
                } as any,
              ],
            });
          }}
        />
        <When
          desc="Process the same session again with a new start time"
          action={(_: any, context: any) => {
            context.result = Presence.prototype._processRawActiveCalls.call(
              context.mockModule,
              [context.rawCall],
              1,
              1000,
            );
          }}
        />
        <Then
          desc="The existing call should be merged with normalized fields"
          action={(_: any, context: any) => {
            expect(context.result).toEqual([
              {
                sessionId: '1',
                direction: 'Outbound',
                telephonySessionId: 'telephonySessionId-1',
                startTime: 500,
                keptField: 'kept',
                from: { phoneNumber: '+16505550100' },
                to: { phoneNumber: '+16505550101' },
              },
            ]);
          }}
        />
        <Given
          desc="A mock module with an existing active call"
          action={(_: any, context: any) => {
            context.mockModule = mockModuleGenerator({
              activeCalls: [
                {
                  sessionId: '1',
                  direction: 'Outbound',
                } as any,
              ],
            });
          }}
        />
        <When
          desc="Fewer active calls than the reported total"
          action={(_: any, context: any) => {
            context.result = Presence.prototype._processRawActiveCalls.call(
              context.mockModule,
              [context.rawCall],
              2,
              1000,
            );
          }}
        />
        <Then
          desc="The existing active calls should be returned as-is"
          action={(_: any, context: any) => {
            expect(context.result).toBe(context.mockModule.activeCalls);
          }}
        />
      </Scenario>
    );
  }
}

@autorun(test)
@title('CleanOnReset is always enabled')
export class CleanOnReset extends Step {
  @examples(`
    | cleanOnReset |
    | true         |
    | false        |
  `)
  run() {
    return (
      <Scenario desc="Check this._source.cleanOnReset">
        <Given
          desc="An Presence instance with cleanOnReset = ${cleanOnReset} in options"
          action={(_: any, context: any) => {
            context.instance = new Presence({
              auth: {} as any,
              client: {} as any,
              extensionFeatures: {} as any,
              connectivityMonitor: {} as any,
              subscription: {
                register() {},
              } as any,
              dataFetcherV2: {
                register() {},
              } as any,
              presenceOptions: {
                cleanOnReset: context.example.cleanOnReset,
              } as any,
            });
          }}
        />
        <Then
          desc="CleanOnReset should be enabled"
          action={(_: any, context: any) => {
            expect(context.instance._source.cleanOnReset).toBe(true);
          }}
        />
      </Scenario>
    );
  }
}
