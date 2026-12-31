import { whenStateChange } from '@ringcentral-integration/next-core/test';
import {
  autorun,
  Given,
  it,
  Scenario,
  Step,
  Then,
  title,
} from '@ringcentral-integration/test-utils';
import { Subject } from 'rxjs';
import { vi } from 'vitest';

import { ActiveCallControl } from '../../../src/app/services';
import type { WebphoneNormalizedSession } from '../../../src/app/services/Webphone/WebphoneApi.interface';
import { LoginWithMock } from '../../steps/Entry';

@autorun(test)
@it
@title(
  'Warm transfer waits for the matching Webphone session to receive its telephony ID',
)
class WarmTransferPartyData extends Step {
  run() {
    return (
      <Scenario desc="Correlate the warm transfer after asynchronous Webphone setup">
        <Given
          desc="App started with user logged in"
          action={<LoginWithMock />}
        />
        <Then
          desc="Ignore unrelated sessions and link the outbound call when its party data arrives"
          action={async (_: unknown, { app }) => {
            const control = app.container.got(ActiveCallControl)!;
            const webphone = app.container.got('Webphone')!;
            const previousSessions = webphone.sessions$;
            const sessions = new Subject<
              readonly WebphoneNormalizedSession[]
            >();
            Object.assign(webphone, { sessions$: sessions });
            const number = vi
              .spyOn(control, 'getValidPhoneNumber')
              .mockResolvedValue('+15550002');
            const makeCall = vi
              .spyOn(webphone, 'makeCall')
              .mockResolvedValue({ id: 'consultation' });
            try {
              await expect(
                control.startWarmTransfer('+15550002', 'original'),
              ).resolves.toEqual({
                id: 'consultation',
              });
              expect(makeCall).toHaveBeenCalledWith(
                expect.objectContaining({ toNumber: '+15550002' }),
              );
              sessions.next([
                {
                  id: 'other-call',
                  partyData: {
                    partyId: 'other-party',
                    sessionId: 'other-session',
                  },
                },
                { id: 'consultation', partyData: null },
              ] as WebphoneNormalizedSession[]);
              expect(control.transferCallMapping).toEqual({});

              sessions.next([
                {
                  id: 'consultation',
                  partyData: { partyId: 'new-party', sessionId: 'new-session' },
                },
              ] as WebphoneNormalizedSession[]);
              await whenStateChange(() =>
                expect(control.transferCallMapping).toEqual({
                  original: {
                    relatedTelephonySessionId: 'new-session',
                    isOriginal: true,
                  },
                  'new-session': {
                    relatedTelephonySessionId: 'original',
                    isOriginal: false,
                  },
                }),
              );
              expect(sessions.observed).toBe(false);
            } finally {
              sessions.complete();
              Object.assign(webphone, { sessions$: previousSessions });
              number.mockRestore();
              makeCall.mockRestore();
            }
          }}
        />
      </Scenario>
    );
  }
}
