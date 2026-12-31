import { describe, expect, it, vi } from 'vitest';

import { ActiveCallControl } from './ActiveCallControl';

describe('ActiveCallControl session synchronization', () => {
  it('clears active sessions when no call-control instance is available', async () => {
    const update = vi.fn();
    const log = vi.fn();
    const control = Object.assign(Object.create(ActiveCallControl.prototype), {
      _rcCallControl: null,
      _presence: { calls: [] },
      _mergingConferenceSessionIds: new Set(),
      _updateActiveSessions: update,
      _promise: null,
    });
    Object.defineProperty(control, 'logger', {
      value: { log, error: vi.fn() },
    });

    await control.fetchData();

    expect(update).toHaveBeenCalledExactlyOnceWith([]);
    expect(log).toHaveBeenCalledWith('no active sessions found');
    expect(control._promise).toBeNull();
  });
});
