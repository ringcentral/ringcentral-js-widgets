import 'isomorphic-fetch';

/*
 * Dual-runtime module mocks: this setup file is loaded both by packages that
 * still run on Jest and by packages migrated to Vitest.
 *
 * - Under Vitest the `vi.mock(...)` calls below are hoisted to the module top
 *   by Vitest's mock hoister (it requires top-level mock calls, so they cannot
 *   sit inside an if-branch).
 * - Under Jest those calls stay inline but would throw on the missing `vi`
 *   global, so a no-op `vi` stub is installed first; the real Jest mocks are
 *   registered through the literal `jest.mock(...)` block at the bottom
 *   (babel-jest hoists those with the correct requireActual context).
 *
 * NOTE: do not import from 'vitest' statically here — a static import throws
 * under Jest (Vitest's CJS entry rejects require()).
 */

const isVitest =
  typeof vi !== 'undefined' &&
  typeof (vi as { isFakeTimers?: unknown }).isFakeTimers === 'function';

if (!isVitest) {
  // Jest run: inert stub so the vitest-style registrations below are no-ops
  (globalThis as { vi?: unknown }).vi = {
    mock: () => {},
  };
}

vi.mock('pubnub', async () => {
  const { FakePubnub } = await import('@ringcentral-integration/mock');
  return { default: FakePubnub, FakePubnub };
});

vi.mock('ringcentral-web-phone', async () => {
  const { FakeWebphone } = await import('@ringcentral-integration/mock');
  return {
    __esModule: true,
    default: FakeWebphone,
  };
});

vi.mock('@ringcentral/sdk', async () => {
  const actual = await import('@ringcentral/sdk');
  const { SDK: BaseSDK } = actual as any;
  class MockRequest extends global.Request {
    /** Preserve the caller's body for mock processors before native encoding. */
    readonly mockBody: BodyInit | null | undefined;

    constructor(input: RequestInfo | URL, init?: RequestInit) {
      super(input, init);
      this.mockBody = init?.body;
    }
  }
  class SDK extends BaseSDK {
    constructor(options: any) {
      super({
        ...options,
        Request: MockRequest,
        Response: global.Response,
        Headers: global.Headers,
        fetch: (request, options) =>
          typeof request === 'object'
            ? global.fetch(request.url, {
                method: request.method,
                headers: request.headers,
                body: request.mockBody ?? request.body,
                signal: request.signal,
              })
            : global.fetch(request, options),
      });
    }
  }
  return {
    __esModule: true,
    ...actual,
    SDK,
  };
});

vi.mock('isomorphic-ws', async () => {
  const { WebSocket } = (await import('mock-socket')) as any;
  return {
    __esModule: true,
    default: WebSocket,
  };
});

if (!isVitest) {
  // Jest registrations
  jest.mock(
    'pubnub',
    () => jest.requireActual('@ringcentral-integration/mock').FakePubnub,
  );

  jest.mock('ringcentral-web-phone', () => ({
    __esModule: true,
    default: jest.requireActual('@ringcentral-integration/mock').FakeWebphone,
  }));

  jest.mock('@ringcentral/sdk', () => {
    const actual = jest.requireActual('@ringcentral/sdk');
    const { SDK: BaseSDK } = actual;
    class SDK extends BaseSDK {
      constructor(options: any) {
        super({
          ...options,
          Request: global.Request,
          Response: global.Response,
          Headers: global.Headers,
          fetch: (request, options) =>
            typeof request === 'object'
              ? global.fetch(request?.url, request)
              : global.fetch(request, options),
        });
      }
    }
    return {
      __esModule: true,
      ...actual,
      SDK,
    };
  });

  jest.mock('isomorphic-ws', () => ({
    __esModule: true,
    default: jest.requireActual('mock-socket').WebSocket,
  }));
}
