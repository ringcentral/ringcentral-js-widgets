import type { ApiError } from '@ringcentral/sdk';
import { vi } from 'vitest';

import { Auth } from '../../../src/app/services/Auth';

class TestAuth extends Auth {
  beforeRequest = this._logBeforeRequest;
  afterRequest = this._logRequest;
  log = vi.spyOn(this.logger, 'log');
  logError = vi.spyOn(this.logger, 'error');
}

it('logs only metadata for an authorization code exchange and keeps other request diagnostics', async () => {
  const auth = new TestAuth(
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {
      takeUntilAppDestroy: <T>(source: T) => source,
    } as never,
    {} as never,
  );
  Object.defineProperty(auth, '_browserLogger', { value: { enabled: true } });
  const grant = 'grant_type=authorization_code&code=test-code';
  const request = Object.assign(
    new Request('https://example.org/restapi/oauth/token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Authorization: 'Basic test-credentials',
      },
      body: grant,
    }),
    { originalBody: grant },
  );
  const response = new Response('{"access_token":"test-token"}', {
    status: 200,
  });

  await auth.beforeRequest(request);
  await auth.afterRequest(request, response);
  const error = Object.assign(new Error('test-code'), {
    request,
    response: new Response(null, { status: 400 }),
  });
  auth.requestError$.next(['others', error as ApiError]);

  expect(auth.log.mock.calls).toEqual([
    ['beforeRequest', 'OAuth authorization code exchange'],
    ['afterRequest', 'OAuth authorization code exchange', 200],
  ]);
  expect(auth.logError).toHaveBeenCalledWith('auth requestError', 'others', {
    operation: 'OAuth authorization code exchange',
    status: 400,
  });

  const refresh = 'grant_type=refresh_token';
  const other = Object.assign(
    new Request(request.url, {
      method: 'POST',
      headers: request.headers,
      body: refresh,
    }),
    { originalBody: refresh },
  );
  await auth.beforeRequest(other);
  expect(auth.log).toHaveBeenLastCalledWith(
    'beforeRequest',
    'POST',
    other.url,
    expect.objectContaining({ requestHeaders: expect.any(Object) }),
  );
});
