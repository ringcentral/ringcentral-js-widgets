import { EventEmitter } from 'events';
import { expect, it, vi } from 'vitest';

import { listenForWebSocketClosedErrors } from '../../test/lib/skipWebSocketClosedError';

it.each(['unhandledRejection', 'uncaughtException'])(
  'ignores only the known closed-socket %s and restores the listener set',
  (event) => {
    const emitter = new EventEmitter();
    const report = vi.fn();
    emitter.on(event, (...args) => {
      // Vitest delegates error handling while a user listener is installed.
      if (emitter.listenerCount(event) === 1) report(...args);
    });
    const originalListeners = emitter.listeners(event);
    const dispose = listenForWebSocketClosedErrors(emitter);
    const detail =
      event === 'unhandledRejection' ? Promise.resolve() : 'uncaughtException';

    emitter.emit(event, new Error('WebSocket has been closed'), detail);
    emitter.emit(event, 'WebSocket has been closed', detail);
    expect(report).not.toHaveBeenCalled();

    const unexpected = new Error('Unexpected transport error');
    emitter.emit(event, unexpected, detail);
    expect(report).toHaveBeenCalledExactlyOnceWith(unexpected, detail);

    dispose();
    expect(emitter.listeners(event)).toEqual(originalListeners);
    emitter.emit(event, new Error('WebSocket has been closed'), detail);
    expect(report).toHaveBeenCalledTimes(2);
  },
);
