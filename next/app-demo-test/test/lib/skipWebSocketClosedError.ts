import type { EventEmitter } from 'events';
import { vi } from 'vitest';

const webSocketClosedMessage = 'WebSocket has been closed';

const isWebSocketClosedError = (error: unknown) =>
  error === webSocketClosedMessage ||
  (error as { message?: string })?.message === webSocketClosedMessage;

/** Preserve the existing narrow exception without hiding other async errors. */
export function listenForWebSocketClosedErrors(emitter: EventEmitter) {
  const forward = (event: string, error: unknown, ...args: unknown[]) => {
    if (isWebSocketClosedError(error)) return;

    // Vitest treats additional process error listeners as user-owned handling.
    // Replay other errors with only the original listeners so Vitest reports them.
    emitter.off('unhandledRejection', onRejection);
    emitter.off('uncaughtException', onException);
    try {
      emitter.emit(event, error, ...args);
    } finally {
      emitter.on('unhandledRejection', onRejection);
      emitter.on('uncaughtException', onException);
    }
  };
  const onRejection = (error: unknown, promise: Promise<unknown>) =>
    forward('unhandledRejection', error, promise);
  const onException = (error: unknown, origin: string) =>
    forward('uncaughtException', error, origin);

  emitter.on('unhandledRejection', onRejection);
  emitter.on('uncaughtException', onException);
  return () => {
    emitter.off('unhandledRejection', onRejection);
    emitter.off('uncaughtException', onException);
  };
}

export function skipWebSocketClosedError() {
  const originalConsoleWarn = console.warn;
  const skipWebSocketClosedEvent = (event: Event) => {
    const {
      error,
      message: eventMessage,
      reason,
    } = event as ErrorEvent & PromiseRejectionEvent;

    if (
      eventMessage === webSocketClosedMessage ||
      isWebSocketClosedError(error) ||
      isWebSocketClosedError(reason)
    ) {
      event.preventDefault();
    }
  };
  const warnSpy = vi.spyOn(console, 'warn').mockImplementation((...args) => {
    if (
      args.includes('[onWebphoneRegistered]') &&
      args.some(isWebSocketClosedError)
    ) {
      return;
    }
    originalConsoleWarn(...args);
  });
  const disposeProcessListeners = listenForWebSocketClosedErrors(process);

  globalThis.addEventListener('error', skipWebSocketClosedEvent);
  globalThis.addEventListener('unhandledrejection', skipWebSocketClosedEvent);
  afterAll(() => {
    disposeProcessListeners();
    globalThis.removeEventListener('error', skipWebSocketClosedEvent);
    globalThis.removeEventListener(
      'unhandledrejection',
      skipWebSocketClosedEvent,
    );
    warnSpy.mockRestore();
  });
}
