import type { RcMock } from '@ringcentral-integration/mock';
import {
  injectable,
  RcModule,
  state,
  testBed,
} from '@ringcentral-integration/next-core';
import { cleanup, render, screen } from '@testing-library/react';
import { createElement, Fragment, useState } from 'react';
import { vi } from 'vitest';

import { CloseAlertMessage } from '../../test/steps/Alert/actions/CloseAlertMessage';

@injectable({ name: 'AlertDismissalTestApp' })
class AlertDismissalTestApp extends RcModule {
  @state value = 0;
}

const DelayedToast = ({ message }: { message: string }) => {
  const [visible, setVisible] = useState(true);
  return visible
    ? createElement(
        'div',
        { 'data-sign': 'Toast' },
        createElement('div', null, createElement('span', null, message)),
        createElement(
          'button',
          {
            'data-sign': 'dismiss',
            onClick: () => {
              // The exit animation can finish after the initial timer advance.
              setTimeout(() => setVisible(false), 300);
            },
          },
          'Dismiss',
        ),
      )
    : null;
};

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe.each([false, true])('with caller fake timers: %s', (fakeTimers) => {
  test.each([undefined, 'Expected alert'])(
    'waits for delayed dismissal before restoring timers (message: %s)',
    async (message) => {
      if (fakeTimers) vi.useFakeTimers();
      const app = testBed({ main: AlertDismissalTestApp });
      vi.stubGlobal('app', app);
      render(
        createElement(
          Fragment,
          null,
          createElement(DelayedToast, { message: 'Expected alert' }),
          message && createElement(DelayedToast, { message: 'Other alert' }),
        ),
      );

      await CloseAlertMessage(
        { message },
        { app, rcMock: {} as RcMock, payload: {} },
      );

      expect(screen.queryByText('Expected alert')).not.toBeInTheDocument();
      expect(vi.isFakeTimers()).toBe(false);
      if (message) expect(screen.getByText('Other alert')).toBeInTheDocument();
    },
  );
});
