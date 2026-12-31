import type { Webphone, WebphoneLike } from '../../src/app/services/Webphone';
import type { WebphoneRuntimeVersion } from '../../src/app/services/WebphoneFacade';

interface WebphoneTestApp {
  readonly container: {
    got(identifier: 'Webphone'): unknown;
  };
}

type WebphoneFacadeForTest = WebphoneLike & {
  readonly isFacade: true;
  readonly runtimeVersion: WebphoneRuntimeVersion;
  getRuntime(): WebphoneLike;
};

/** Resolve the application-facing provider rather than the concrete V1 class. */
export const getWebphoneFacade = (app: WebphoneTestApp) =>
  app.container.got('Webphone') as WebphoneFacadeForTest;

/** Use only for backend-specific SDK mocks or private-method spies. */
export function getWebphoneRuntime(
  app: WebphoneTestApp,
  expectedVersion: 'v1',
): Webphone;
export function getWebphoneRuntime(
  app: WebphoneTestApp,
  expectedVersion?: WebphoneRuntimeVersion,
): WebphoneLike;
export function getWebphoneRuntime(
  app: WebphoneTestApp,
  expectedVersion?: WebphoneRuntimeVersion,
): Webphone | WebphoneLike {
  const facade = getWebphoneFacade(app);
  if (!facade.isFacade) {
    if (expectedVersion && expectedVersion !== 'v1') {
      throw new Error('Expected app to expose WebphoneFacade');
    }
    return facade;
  }
  if (expectedVersion && facade.runtimeVersion !== expectedVersion) {
    throw new Error(
      `Expected Webphone ${expectedVersion}, got ${facade.runtimeVersion}`,
    );
  }
  return facade.getRuntime();
}
