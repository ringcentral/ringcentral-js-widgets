import { act, fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import { BehaviorSubject, Subject } from 'rxjs';
import { vi } from 'vitest';

import type { WebphoneRecoveryEvent } from '../../services/Webphone';

import english from './i18n/en-US';
import { WebphoneRecoveryView } from './WebphoneRecovery.view';

vi.mock(
  '@ringcentral-integration/micro-core/src/app/hooks',
  async (importOriginal) => ({
    ...(await importOriginal<object>()),
    useLocale: () => ({ t: (key: keyof typeof english) => english[key] }),
  }),
);

const createView = (enabled?: boolean) => {
  const recoveryEvents = new Subject<WebphoneRecoveryEvent>();
  const view = new WebphoneRecoveryView(
    { recoveryEvents$: recoveryEvents.asObservable() } as never,
    enabled === undefined ? undefined : { enabled },
  );
  Object.assign(view as any, {
    _recoveryNotice$: new BehaviorSubject<WebphoneRecoveryEvent | null>(null),
  });

  (view as any).onInit();

  return { recoveryEvents, view };
};

describe('WebphoneRecoveryView', () => {
  it('shows confirmation when enabled', () => {
    const { recoveryEvents, view } = createView(true);

    recoveryEvents.next({ recoveredCallCount: 1 });

    expect((view as any)._recoveryNotice$.value).toEqual({
      recoveredCallCount: 1,
    });
  });

  it('clears and restores its subscription across reset and re-login', () => {
    const { recoveryEvents, view } = createView(true);

    recoveryEvents.next({ recoveredCallCount: 1 });
    (view as any).onReset();

    expect((view as any)._recoveryNotice$.value).toBeNull();
    recoveryEvents.next({ recoveredCallCount: 2 });
    expect((view as any)._recoveryNotice$.value).toBeNull();

    (view as any).onInit();
    recoveryEvents.next({ recoveredCallCount: 3 });
    expect((view as any)._recoveryNotice$.value).toEqual({
      recoveredCallCount: 3,
    });
  });

  it('disables confirmation by default', () => {
    const { recoveryEvents, view } = createView();

    recoveryEvents.next({ recoveredCallCount: 1 });

    expect((view as any)._recoveryNotice$.value).toBeNull();
  });

  it('dismisses the recovery confirmation and shows the next recovery', () => {
    const { recoveryEvents, view } = createView(true);
    const Panel = () => view.component();
    const { unmount } = render(React.createElement(Panel));
    try {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      act(() => recoveryEvents.next({ recoveredCallCount: 1 }));
      const dialog = within(screen.getByRole('dialog'));
      expect(
        dialog.getByText('Your call was recovered in this tab.'),
      ).toBeInTheDocument();

      fireEvent.click(dialog.getByRole('button', { name: 'Got it' }));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

      act(() => recoveryEvents.next({ recoveredCallCount: 2 }));
      expect(screen.getByRole('dialog')).toBeInTheDocument();
    } finally {
      unmount();
      view.onReset();
      recoveryEvents.complete();
    }
  });
});
