import { vi } from 'vitest';

import {
  ConsoleIntegration,
  registerConsoleLogFilter,
} from '../../lib/logger/ConsoleIntegration';

describe('ConsoleIntegration', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('keeps filtered logs on the native console', () => {
    const nativeLog = vi.spyOn(console, 'log').mockImplementation(() => {});
    const loggerLog = vi.fn();
    const unregister = registerConsoleLogFilter(
      (args) => args[0] === 'keep-native',
    );
    const integration = new ConsoleIntegration({
      enabled: true,
      capturedMethods: ['log'],
    });

    integration.init({
      enabled: true,
      transports: [{ type: 'console' }],
      log: loggerLog,
    } as any);

    console.log('keep-native');

    expect(nativeLog).toHaveBeenCalledWith('keep-native');
    expect(loggerLog).not.toHaveBeenCalled();
    unregister();
  });

  it('sends unfiltered logs to the logger without duplicating console output', () => {
    const nativeLog = vi.spyOn(console, 'log').mockImplementation(() => {});
    const loggerLog = vi.fn();
    const integration = new ConsoleIntegration({
      enabled: true,
      capturedMethods: ['log'],
    });

    integration.init({
      enabled: true,
      transports: [{ type: 'console' }],
      log: loggerLog,
    } as any);

    console.log('captured', { value: 1 });

    expect(loggerLog).toHaveBeenCalledWith('captured', '[object Object]');
    expect(nativeLog).not.toHaveBeenCalled();
  });

  it('preserves native output when the logger has no console transport', () => {
    const nativeLog = vi.spyOn(console, 'log').mockImplementation(() => {});
    const loggerLog = vi.fn();
    const integration = new ConsoleIntegration({
      enabled: true,
      capturedMethods: ['log'],
    });
    integration.init({
      enabled: true,
      transports: [],
      log: loggerLog,
    } as any);
    const details = { count: 2 };

    console.log('captured', details);

    expect(loggerLog).toHaveBeenCalledExactlyOnceWith(
      'captured',
      '[object Object]',
    );
    expect(nativeLog).toHaveBeenCalledExactlyOnceWith('captured', details);
  });

  it('falls back to the native console when the logger is disabled', () => {
    const nativeLog = vi.spyOn(console, 'log').mockImplementation(() => {});
    const loggerLog = vi.fn();
    const integration = new ConsoleIntegration({
      enabled: true,
      capturedMethods: ['log'],
    });

    integration.init({
      enabled: false,
      transports: [],
      log: loggerLog,
    } as any);

    console.log('logger-disabled');

    expect(nativeLog).toHaveBeenCalledWith('logger-disabled');
    expect(loggerLog).not.toHaveBeenCalled();
  });

  it('unregisters a console log filter', () => {
    const nativeLog = vi.spyOn(console, 'log').mockImplementation(() => {});
    const loggerLog = vi.fn();
    const unregister = registerConsoleLogFilter(
      (args) => args[0] === 'captured-after-unregister',
    );
    unregister();
    const integration = new ConsoleIntegration({
      enabled: true,
      capturedMethods: ['log'],
    });

    integration.init({
      enabled: true,
      transports: [{ type: 'console' }],
      log: loggerLog,
    } as any);

    console.log('captured-after-unregister');

    expect(loggerLog).toHaveBeenCalledWith('captured-after-unregister');
    expect(nativeLog).not.toHaveBeenCalled();
  });
});
