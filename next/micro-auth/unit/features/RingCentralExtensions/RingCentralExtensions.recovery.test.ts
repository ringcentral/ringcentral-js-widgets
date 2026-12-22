import CoreExtension from '@rc-ex/core';
import WebSocketExtension, { Events } from '@rc-ex/ws';
import {
  Initiator,
  ModuleStatus,
  PortDetector,
  PortManager,
  StoragePlugin,
  testBed,
} from '@ringcentral-integration/next-core';
import { vi } from 'vitest';

import {
  Auth,
  Client,
  RingCentralExtensions,
  webSocketReadyStates,
} from '../../../src/app/services';

vi.mock('@rc-ex/ws', async () => {
  const { EventEmitter } = await import('events');
  return {
    default: class {
      readonly eventEmitter = new EventEmitter();
      readonly options = { autoRecover: { enabled: true } };
      readonly ws = Object.assign(new EventTarget(), {
        readyState: WebSocket.CONNECTING,
      });
      readonly recover = vi.fn().mockResolvedValue(undefined);
    },
    Events: {
      newWsc: 'newWsc',
      newWebSocketObject: 'newWebSocketObject',
      connectionReady: 'connectionReady',
      autoRecoverSuccess: 'autoRecoverSuccess',
      autoRecoverFailed: 'autoRecoverFailed',
    },
  };
});

it('recovers from a WebSocket setup failure and logs later ready-state transitions', async () => {
  const extensions = testBed({
    main: RingCentralExtensions,
    modules: [
      {
        provide: Initiator,
        useValue: { beforeInitialize: vi.fn(), shouldActivate: false },
      },
      {
        provide: PortManager,
        useValue: { onClient: vi.fn(), onServer: vi.fn() },
      },
      { provide: PortDetector, useValue: { isClient: false } },
      { provide: StoragePlugin, useValue: { enable: vi.fn() } },
      {
        provide: Auth,
        useValue: {
          loggedIn: true,
          addBeforeLogoutHandler: vi.fn(),
          addAfterLoggedInHandler: vi.fn(),
        },
      },
      { provide: Client, useValue: { service: {} } },
    ],
  }).instance;
  const lifecycle = extensions as unknown as {
    logger: {
      log: (message: string) => void;
      error: (message: string, error: unknown) => void;
    };
    _removeWsListener?: () => void;
  };
  const writeLog = vi
    .spyOn(lifecycle.logger, 'log')
    .mockImplementation(() => undefined);
  const writeError = vi
    .spyOn(lifecycle.logger, 'error')
    .mockImplementation(() => undefined);
  const setupFailure = new Error('WebSocket setup unavailable');
  let installAttempts = 0;
  const install = vi
    .spyOn(CoreExtension.prototype, 'installExtension')
    .mockImplementation(async (extension) => {
      if (!(extension instanceof WebSocketExtension)) return;
      installAttempts += 1;
      if (installAttempts === 1) throw setupFailure;
      Object.assign(extension, { rc: {} });
    });
  vi.stubEnv('NODE_ENV', 'production');

  try {
    await extensions.onInitOnce();
    extensions.status = ModuleStatus.Ready;
    expect(installAttempts).toBe(1);
    expect(writeLog).toHaveBeenCalledWith('WebSocketExtension > install');
    expect(writeError).toHaveBeenCalledWith(
      'WebSocketExtension > install failed',
      setupFailure,
    );

    await extensions.recoverWebSocketConnection();
    expect(installAttempts).toBe(2);
    expect(extensions.webSocketReadyState).toBe(
      webSocketReadyStates.connecting,
    );
    const sdk = extensions.webSocketExtension;
    Object.assign(sdk.ws, { readyState: WebSocket.OPEN });
    sdk.ws.dispatchEvent(new Event('open'));
    sdk.eventEmitter.emit(Events.connectionReady);
    expect(extensions.isWebSocketReady).toBe(true);
    expect(writeLog).toHaveBeenCalledWith(
      `webSocketReadyState > ${webSocketReadyStates.open} -> ${webSocketReadyStates.ready}`,
    );

    const recoveryFailure = new Error('WebSocket reconnect unavailable');
    vi.mocked(sdk.recover).mockRejectedValueOnce(recoveryFailure);
    await expect(extensions.onInitSuccess()).resolves.toBeUndefined();
    expect(writeError).toHaveBeenCalledWith(
      'onInitSuccess error',
      recoveryFailure,
    );
    await extensions.recoverWebSocketConnection();
    expect(sdk.recover).toHaveBeenCalledTimes(2);
    expect(extensions.isWebSocketReady).toBe(true);
  } finally {
    lifecycle._removeWsListener?.();
    extensions.webSocketExtension?.eventEmitter.removeAllListeners();
    vi.unstubAllEnvs();
    install.mockRestore();
    writeLog.mockRestore();
    writeError.mockRestore();
  }
});
