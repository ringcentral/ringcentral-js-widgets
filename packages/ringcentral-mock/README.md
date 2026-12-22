---
type: module-readme
title: RingCentral Mock
description: RingCentral API, subscription, and Webphone test mocks with shared runner setup.
owner: NEEDS_OWNER
status: proposed
tags: [testing, mocks, vitest]
---

# ringcentral-mock

A RingCentral Platform APIs mocking library, it's based on the following libraries.

- json-schema-faker
- faker
- fetch-mock

## Features

- Generate mock data
  - dynamic mock data
- mock integrity
  - server push
- Wrap mock logics
  - API
  - interface
- Debugging
- Request Validation
- FetchMock Assertions

## Structure

- RingCentralMock
  - Platform APIs Mock
    - Data Generator with Swagger
    - Interface
  - Subscription Mock
    - Pubnub mock
    - WebSocket mock
  - Webphone

## Setup

1. Install `@ringcentral-integration/mock`.
2. Add `@ringcentral-integration/mock/setup.ts` to the shared Vitest helper's `setupFiles`:

```ts
import { defineBaseVitestConfig } from '@ringcentral-integration/test-utils/config/vitestHelpers.mjs';

export default defineBaseVitestConfig({
  setupFiles: ['@ringcentral-integration/mock/setup.ts'],
});
```

The [setup module](setup.ts) registers native Vitest module mocks and retains separate Jest registrations for the [excluded projects](../../docs/TEST/VITEST_MIGRATION.md#runner-boundary). Those consumers keep the module in their existing Jest `setupFiles` configuration. The `fetch-mock-jest` and `jest-websocket-mock` dependency names describe vendor adapters; this package's test runner is Vitest.

## Usage

```ts
import { RcMock, PubnubMock } from '@ringcentral-integration/mock';

const rcMock = new RcMock({
  subscription: new PubnubMock(),
});

// main
rcMock.init();
rcMock.reset();

// utils
rcMock.debug();

// mock RC logic
await rcMock.receiveCall({ phoneNumber: '+12088991234' });

// custom response
rcMock.get('/restapi/v1.0/account/~/telephony/sessions/:id', 200, {
  response: { body: {} },
});

rcMock.get('/restapi/v1.0/account/~/telephony/sessions/:id', 200, {
  // schema: (schema) => {},
  response: ({ mockData, url, request, params, body }) => ({
    body: {},
  }),
});

// assert
expect(rcMock.fetchMock).toHaveBeenCalledWith(
  '/restapi/v1.0/account/~/telephony/sessions/:id',
);
```

## Debugging

```ts
rcMock.debug((options) => {
  // customized Debugging
});
```

```sh
# all
DEBUG='rc-mock*' yarn test

# verbose mode
DEBUG='rc-mock**' yarn test

# mock
DEBUG=rc-mock:mock yarn test

# unmock
DEBUG=rc-mock:unmock yarn test

# filter by url
DEBUG='rc-mock*' URL=message-sync yarn test

# filter by method
DEBUG='rc-mock*' METHOD=POST yarn test
```

## APIs

- `get()`/`post()`/`delete()`/`patch()`/`post()`/`put()`/`mock`

> The mock path must be an absolute path.

- `debug()`

> runtime debugger

- `init()`

> setup init mocks

- `reset()`

> reset fetch mock and remove Webphone Subscription mock

- `defaultInitMocks`

> define default mocks for init()

Note: Do `NOT` add any mock method to `defaultInitMocks` when RcMock is initialized, it will not take effect.

## Verification

- [Platform tests](test/features/PlatformMock.test.tsx) verify API mocking and fetch assertions: `yarn workspace @ringcentral-integration/mock test test/features/PlatformMock.test.tsx`.
- [WebSocket tests](test/features/WebSocketMock/WebSocketMock.spec.tsx) verify subscription behavior: `yarn workspace @ringcentral-integration/mock test test/features/WebSocketMock/WebSocketMock.spec.tsx`.
- [Package configuration](vitest.config.ts) and [setup](setup.ts) define the Vitest entrypoint and retained Jest compatibility.
