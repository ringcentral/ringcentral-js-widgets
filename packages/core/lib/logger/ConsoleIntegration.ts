import { IIntegration, ILogger, ITransport } from '@ringcentral/mfe-logger';

const DEFAULT_CAPTURED_METHODS = [
  'log',
  'info',
  'warn',
  'error',
  'debug',
] as const;

export type ConsoleLogFilter = (args: readonly unknown[]) => boolean;

const consoleLogFilters = new Set<ConsoleLogFilter>();

export const registerConsoleLogFilter = (filter: ConsoleLogFilter) => {
  consoleLogFilters.add(filter);
  return () => consoleLogFilters.delete(filter);
};

const shouldUseNativeConsole = (args: readonly unknown[]) =>
  [...consoleLogFilters].some((filter) => filter(args));

export class ConsoleIntegration implements IIntegration {
  type = 'console';

  constructor(
    protected _options?: {
      enabled?: boolean;
      capturedMethods?: (typeof DEFAULT_CAPTURED_METHODS)[number][];
    },
  ) {
    if (this._options?.enabled) {
      this.capturedMethods.forEach((method) => {
        const originalMethod = console[method];
        console[method] = (...args: any[]) => {
          if (shouldUseNativeConsole(args)) {
            originalMethod.apply(console, args);
            return;
          }
          if (this._logger?.enabled === false) {
            originalMethod.apply(console, args);
            return;
          }
          // if the log is from the logger itself, don't log it again.
          if (args[4]?.application) return;
          // `args` may contain non-serializable objects, so only the string form of `args` is logged here.
          this._logger?.[method]?.apply!(
            this._logger,
            args.map((arg) => String(arg)),
          );
          // if the console transport is disabled, don't log it with native console logger again.
          if (this._consoleTransport) return;
          originalMethod.apply(console, args);
        };
      });
    }
  }

  get capturedMethods() {
    return this._options?.capturedMethods ?? DEFAULT_CAPTURED_METHODS;
  }

  protected _logger?: ILogger;

  protected _consoleTransport?: ITransport;

  init(logger: ILogger) {
    this._logger = logger;
    this._consoleTransport = this._logger?.transports.find(
      (transport) => transport.type === 'console',
    );
  }
}
