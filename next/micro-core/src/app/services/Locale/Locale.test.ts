import { of } from 'rxjs';
import { vi, type Mock } from 'vitest';

import { Locale } from './Locale';

describe('Locale client locale sync', () => {
  const createLocale = (
    overrides: Partial<Locale> & Record<string, unknown> = {},
  ) => {
    const locale = Object.create(Locale.prototype) as Locale & {
      _clientLocaleReady: Promise<void>;
      _innerSetAndLoadLocale: Mock<(...args: [string]) => Promise<string>>;
      _portManager: { clientId?: string; isClient: boolean };
      _setClientLocaleSuccess: Mock<(...args: [string, string]) => void>;
      logger: { error: Mock<(...args: [string, unknown]) => void> };
      normalizeLocale: Mock<(...args: [string]) => string>;
      setClientLocaleSuccess: Mock<
        (...args: [string, string]) => Promise<void>
      >;
      setLocale: Mock<(...args: [string, boolean?]) => Promise<void>>;
    };

    Object.assign(locale, {
      _clientLocaleReady: Promise.resolve(),
      _innerSetAndLoadLocale: vi.fn(async (nextLocale: string) => nextLocale),
      _portManager: {
        clientId: 'client-1',
        isClient: true,
      },
      _setClientLocaleSuccess: vi.fn(),
      logger: {
        error: vi.fn(),
      },
      normalizeLocale: vi.fn((nextLocale: string) => nextLocale.toUpperCase()),
      setClientLocaleSuccess: vi.fn(async () => {}),
      setLocale: vi.fn(async () => {}),
      ...overrides,
    });

    return locale;
  };

  it('falls back to setLocale outside shared clients', async () => {
    const locale = createLocale({
      _portManager: {
        clientId: undefined,
        isClient: false,
      },
    });

    await locale.setClientLocale('fr-FR', false);

    expect(locale.setLocale).toHaveBeenCalledWith('fr-FR', false);
    expect(locale._innerSetAndLoadLocale).not.toHaveBeenCalled();
    expect(locale.setClientLocaleSuccess).not.toHaveBeenCalled();
  });

  it('waits for client locale readiness before syncing a normalized locale', async () => {
    let resolveReady!: () => void;
    const clientLocaleReady = new Promise<void>((resolve) => {
      resolveReady = resolve;
    });
    const locale = createLocale({
      _clientLocaleReady: clientLocaleReady,
    });

    expect(locale.clientLocaleReady).toBe(clientLocaleReady);

    const syncPromise = locale.setClientLocale('fr-fr');

    expect(locale._innerSetAndLoadLocale).not.toHaveBeenCalled();

    resolveReady();
    await syncPromise;

    expect(locale.normalizeLocale).toHaveBeenCalledWith('fr-fr');
    expect(locale._innerSetAndLoadLocale).toHaveBeenCalledWith('FR-FR');
    expect(locale._setClientLocaleSuccess).toHaveBeenCalledWith(
      'client-1',
      'FR-FR',
    );
    expect(locale.setClientLocaleSuccess).toHaveBeenCalledWith(
      'client-1',
      'FR-FR',
    );
  });

  it('logs and suppresses client locale loading failures', async () => {
    const error = new Error('locale load failed');
    const locale = createLocale({
      _innerSetAndLoadLocale: vi.fn().mockRejectedValue(error),
    });

    await locale.setClientLocale('raw-locale', false);

    expect(locale.normalizeLocale).not.toHaveBeenCalled();
    expect(locale._setClientLocaleSuccess).not.toHaveBeenCalled();
    expect(locale.setClientLocaleSuccess).not.toHaveBeenCalled();
    expect(locale.logger.error).toHaveBeenCalledWith(
      'load client locale fail',
      error,
    );
  });

  it('skips server locale syncing when shared client syncing is disabled', async () => {
    const locale = createLocale({
      _localeOptions: {
        defaultLocale: 'en-US',
        detectBrowser: false,
        syncServerLocaleToClients: false,
      },
      _setClientLocaleSuccess: vi.fn(function (
        this: Locale & { clientLocales: Record<string, string | null> },
        clientId: string,
        nextLocale: string,
      ) {
        this.clientLocales[clientId] = nextLocale;
      }),
      clientLocales: {},
      locale: 'de-DE',
      logger: {
        error: vi.fn(),
        log: vi.fn(),
      },
      ready$: of(undefined),
    });

    await (
      locale as unknown as { _listenServerToClientLocaleLoad: () => void }
    )._listenServerToClientLocaleLoad();
    await Promise.resolve();

    expect(locale._innerSetAndLoadLocale).toHaveBeenCalledTimes(1);
    expect(locale._innerSetAndLoadLocale).toHaveBeenCalledWith('en-US');
    expect(locale.setClientLocaleSuccess).toHaveBeenCalledWith(
      'client-1',
      'en-US',
    );
  });
});
