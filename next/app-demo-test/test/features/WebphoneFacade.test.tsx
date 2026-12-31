import { getWebphoneRuntime } from '@ringcentral-integration/micro-phone/test/utils/getWebphoneRuntime';
import { spyOnWebphone } from '@ringcentral-integration/micro-phone/test/utils/spyOnWebphone';
import {
  autorun,
  common,
  Scenario,
  Step,
  Then,
  title,
  When,
} from '@ringcentral-integration/test-utils';

import { CommonLoginEntry } from '../steps/CommonLogin';

@autorun(test)
@common
@title('Old demo uses the V1 runtime directly')
export class WebphoneV1Wiring extends Step {
  run() {
    return (
      <Scenario desc="Old demo V1 wiring and Vitest command spies">
        <When desc="Log into the demo app" action={CommonLoginEntry} />
        <Then
          desc="Resolve V1 directly and observe commands"
          action={async (_, { app }) => {
            const webphone = app.container.got('Webphone')!;
            const runtime = getWebphoneRuntime(app, 'v1');
            expect(webphone.isFacade).not.toBe(true);
            expect(runtime).toBe(webphone);

            const mute = spyOnWebphone(app, 'mute')
              .mockImplementation(async () => undefined);
            try {
              await webphone.mute('test-session');
              expect(mute).toHaveBeenCalledWith('test-session');
            } finally {
              mute.mockRestore();
            }
          }}
        />
      </Scenario>
    );
  }
}
