/* eslint-disable @typescript-eslint/no-explicit-any */
import type { App, SharedAppConfig } from '@ringcentral-integration/next-core';
import type { RenderResult } from '@ringcentral-integration/test-utils';
import { Logger } from '@ringcentral/mfe-logger';
import fetchMock from 'fetch-mock-jest';
import { vi } from 'vitest';

import './mocks/ui.vitest.mock';

// Audio permission requests are only allowed from the focused tab. The
// integration tests represent the active browser tab by default.
vi.spyOn(document, 'hasFocus').mockReturnValue(true);

const { cleanup, render } = await vi.importActual<
  typeof import('@testing-library/react')
>('@testing-library/react');

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

// @ts-ignore
process.env.ROARR_LOG = true;

const mockSampleAudioRoute = () => {
  const originalOverwriteRoutes = fetchMock.config.overwriteRoutes;

  try {
    fetchMock.config.overwriteRoutes = true;
    fetchMock.mock('test-file-stub', 200, {
      method: 'GET',
      response: {
        blob: () => Promise.resolve(new Blob([])),
      },
      repeat: 0,
    });
  } finally {
    fetchMock.config.overwriteRoutes = originalOverwriteRoutes;
  }
};

beforeEach(() => {
  mockSampleAudioRoute();
});

const isRenderContainer = (node: unknown): node is HTMLElement =>
  node instanceof HTMLElement;

const getRenderContainer = (...nodes: unknown[]) =>
  nodes.find(isRenderContainer);

global.mockRender = (reactDOM: Element, element, renderNode) => {
  const container = getRenderContainer(element, renderNode);
  const app: RenderResult = render(
    reactDOM as any,
    {
      legacyRoot: true,
      ...(container ? { container } : {}),
    } as any,
  );
  global.instance.app.unmount = cleanup;
  return app;
};

global.afterRender = (app: App<any, any, any>) => {
  global.app = app;
  global.instance = {
    ...global.instance,
    app,
  };
  return app;
};

const originalLog = Logger.prototype.log;
vi.spyOn(Logger.prototype, 'log').mockImplementation(function (...args) {
  if (global.log) {
    try {
      const context = this._options.logger.getContext();
      const serviceName = context.namespace[context.namespace.length - 1];
      global.log?.(`🐞`, `[${serviceName}]`, ...args);
    } catch (error) {
      //
    }
  }
  // Call the original implementation
  return originalLog.apply(this, args);
});

const originalDebug = Logger.prototype.debug;
vi.spyOn(Logger.prototype, 'debug').mockImplementation(function (...args) {
  if (global.log) {
    try {
      const context = this._options.logger.getContext();
      const serviceName = context.namespace[context.namespace.length - 1];
      global.log?.(`🐛`, `[${serviceName}]`, ...args);
    } catch (error) {
      //
    }
  }
  // Call the original implementation
  return originalDebug.apply(this, args);
});

const originalInfo = Logger.prototype.info;
vi.spyOn(Logger.prototype, 'info').mockImplementation(function (...args) {
  if (global.log) {
    try {
      const context = this._options.logger.getContext();
      const serviceName = context.namespace[context.namespace.length - 1];
      global.log?.(`ℹ️`, `[${serviceName}]`, ...args);
    } catch (error) {
      //
    }
  }
  // Call the original implementation
  return originalInfo.apply(this, args);
});

const originalWarn = Logger.prototype.warn;
vi.spyOn(Logger.prototype, 'warn').mockImplementation(function (...args) {
  if (global.log) {
    try {
      const context = this._options.logger.getContext();
      const serviceName = context.namespace[context.namespace.length - 1];
      global.log?.(`🪲`, `[${serviceName}]`, ...args);
    } catch (error) {
      //
    }
  }
  // Call the original implementation
  return originalWarn.apply(this, args);
});

const originalError = Logger.prototype.error;
vi.spyOn(Logger.prototype, 'error').mockImplementation(function (...args) {
  if (global.log) {
    try {
      const context = this._options.logger.getContext();
      const serviceName = context.namespace[context.namespace.length - 1];
      global.log?.(`🔥`, `[${serviceName}]`, ...args);
    } catch (error) {
      //
    }
  }
  // Call the original implementation
  return originalError.apply(this, args);
});

vi.mock('@ringcentral-integration/next-core', async (importOriginal) => {
  const core =
    await importOriginal<typeof import('@ringcentral-integration/next-core')>();

  const instance = {
    __esModule: true,
    ...core,
    createSharedApp: async (options: SharedAppConfig<any, any, any>) => {
      const { createSharedApp } = core;

      return Promise.all([
        (() => {
          if (options.share.port === 'server') {
            return createSharedApp({
              ...options,
              render: () => {
                //
              },
            });
          }

          return createSharedApp({
            ...options,
            render: global.mockRender,
          }).then(global.afterRender);
        })(),
        (async () => {
          if (process.env.DEBUG?.split(',').includes('preview')) {
            const { compileAndInjectTailwindStyles } =
              await vi.importActual<any>(
                '@ringcentral-integration/test-utils/lib/compileAndInjectTailwindStyles/compileAndInjectTailwindStyles',
              );
            await compileAndInjectTailwindStyles();
          }
        })(),
      ]).then(([app]) => app);
    },
  };

  const createLoggerWithTestOutput = () =>
    Object.assign(Object.create(core.logger), {
      debug: (...args) => {
        global.log?.(`🐛`, ...args);
        core.logger.debug(...args);
      },
      info: (...args) => {
        global.log?.(`ℹ️`, ...args);
        core.logger.info(...args);
      },
      warn: (...args) => {
        global.log?.(`🪲`, ...args);
        core.logger.warn(...args);
      },
      log: (...args) => {
        global.log?.(`🐞`, ...args);
        core.logger.log(...args);
      },
      error: (...args) => {
        global.log?.(`🔥`, ...args);
        core.logger.error(...args);
      },
    });

  if (global.log) {
    instance.logger = createLoggerWithTestOutput();
  }

  return instance;
});

global.navigator.mediaDevices = {
  getUserMedia: () => {},
  getSupportedConstraints: () => {
    return {
      aspectRatio: true,
      autoGainControl: true,
      brightness: true,
      channelCount: true,
      colorTemperature: true,
      contrast: true,
      deviceId: true,
      displaySurface: true,
      echoCancellation: true,
      exposureCompensation: true,
      exposureMode: true,
      exposureTime: true,
      facingMode: true,
      focusDistance: true,
      focusMode: true,
      frameRate: true,
      groupId: true,
      height: true,
      iso: true,
      latency: true,
      noiseSuppression: true,
      pan: true,
      pointsOfInterest: true,
      resizeMode: true,
      sampleRate: true,
      sampleSize: true,
      saturation: true,
      sharpness: true,
      suppressLocalAudioPlayback: true,
      tilt: true,
      torch: true,
      voiceIsolation: true,
      whiteBalanceMode: true,
      width: true,
      zoom: true,
    };
  },
};

// global.AudioContext = AudioContext;

Object.defineProperty(window, 'MediaRecorder', {
  writable: true,
  value: vi.fn().mockImplementation(function MediaRecorder() {
    return {
      start: vi.fn(),
      ondataavailable: vi.fn(),
      onerror: vi.fn(),
      state: '',
      stop: vi.fn(),
    };
  }),
});

const onPlayMock = vi.fn();
const onPauseMock = vi.fn();
global.mockAudio = {
  play: vi.fn().mockImplementation(onPlayMock),
  onplay: onPlayMock,
  pause: vi.fn().mockImplementation(onPauseMock),
  onpause: onPauseMock,
  setSinkId: vi.fn().mockResolvedValue(undefined),
  currentTime: 0,
  volume: 1,
  src: '',
};

vi.mock('@ringcentral/juno', async (importOriginal) => {
  const React = await import('react');
  const { VirtuosoMock } = await import('./mocks/mock-virtuoso');
  return {
    __esModule: true,
    ...(await importOriginal<typeof import('@ringcentral/juno')>()),
    // Juno's CJS entry re-exports Virtuoso through require(), which module
    // mocks cannot intercept. Override the entry's export explicitly too.
    Virtuoso: React.forwardRef((props, ref) =>
      React.createElement(VirtuosoMock, { ...props, ref }),
    ),
    useAudio: (cb: any) => {
      cb(global.mockAudio);
      return global.mockAudio;
    },
  };
});
