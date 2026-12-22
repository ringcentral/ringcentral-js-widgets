---
type: module-readme
title: Shared test utilities
description: Test setup, runner entrypoints, and debugging for RingCentral Integration.
owner: NEEDS_OWNER
status: proposed
tags: [testing, vitest]
---

# @ringcentral-integration/test-utils

Shared test setup, React rendering helpers, and test CLI tools for RingCentral Integration. This package owns test runtime compatibility; application assertions and fixtures belong in their consuming projects.

Vitest runs the migrated projects. `tees/**`, `packages/e2e-test-lib/**`, and `packages/ringcentral-e2e-test/**` retain Jest. Shared Jest configuration and runner adapters remain for those consumers. See the [migration runbook](../../docs/TEST/VITEST_MIGRATION.md) for runner boundaries, CI reports, and verification requirements.

## Usage

Add `@ringcentral-integration/test-utils` to the development dependencies in the specified project.

Copy the [Vitest template](template/vitest.config.ts) from the repository root, or use the setup CLI below:

```sh
cp -a ringcentral-js-widgets/test-utils/template/. packages/sub-package-folder/
```

Run the following command in the `sub-package-folder` root directory for test development:

```sh
yarn test
yarn test test/features/Examples.test.tsx --watch
```

## Setup test with CLI

Run the following command in the monorepo root directory:

```sh
yarn setup-test packages/example-project
cd packages/example-project
yarn test
```

The [setup CLI](bin/setup-test.js) adds the package dependency, copies the template files, and creates a `test` script when one is missing. If the CLI is unavailable, install the workspace dependencies from the repository root with `yarn`.

## Run test with CLI

```sh
cd example-project-dir
yarn run-test
yarn run-test test/features/Examples.test.tsx --coverage
yarn run-test --listTests
```

Prefer the package's `yarn test` script so its environment settings apply. The [launcher](bin/run-test.js) selects Vitest when the package has a `vitest.config.*` file and forwards native Vitest options. It translates supported historical flags such as `--runInBand` and `--updateSnapshot`; unsupported Jest selectors fail explicitly. See the [CLI contract](../../docs/TEST/VITEST_MIGRATION.md#running-tests) for CI and failure reruns.

Use native `vi` APIs in migrated tests. The limited vendor `jest` bridge in the [Vitest setup](scripts/vitest.setup.ts) supports existing dependencies; module mocks use `vi.mock`. Configure package setup through the [shared Vitest helpers](config/vitestHelpers.mjs) to preserve setup and hook order.

## APIs

The public helpers are exported from [index.ts](index.ts) and [lib/index.ts](lib/index.ts). For example, [renderComponent](lib/render.tsx) wraps a component in the shared theme provider:

```tsx
import { renderComponent } from '@ringcentral-integration/test-utils';
import { Foobar } from '../components/Foobar';

test('renders a component', () => {
  // `const app = render(<Foobar version="" />);` is equivalent to:
  const app = renderComponent(Foobar, { version: '' });
});
```

## Spy on console

Call [mockAllLogs](lib/mockAllLogs.ts) when a test needs spies on console methods:

```ts
import { mockAllLogs } from '@ringcentral-integration/test-utils';

beforeEach(() => {
  mockAllLogs();
});

test('records console arguments', () => {
  console.log('example');
  expect(console.log).toHaveBeenCalledWith('example');
});
```

## Retry

Set `RETRY` for a CI run to request retries:

```sh
RETRY=3 yarn test --ci
```

The [shared setup](scripts/vitest.setupAfterEnv.js) applies Vitest's retry setting when CI and `RETRY` are enabled. Retained Jest projects use their [Jest setup](scripts/jest.setupAfterEnv.js). `--ci` alone does not enable retries.

## Debugging

Enable the shared `log()` helper with `DEBUG`:

```sh
DEBUG=log yarn test
```

The [Vitest setup](scripts/vitest.setup.ts) suppresses ordinary console output in debug and CI modes. Local `log()` calls print immediately; CI collects them and [prints them after each case](scripts/vitest.setupAfterEnv.js) to keep concurrent tests readable.

## Debugging with browser preview

The DOM viewer still uses the `jest-preview` package with Vitest. Run a DOM test from the consuming package directory with preview enabled:

```sh
PREVIEW=true yarn test test/features/Examples.test.tsx --watch
```

The [launcher lifecycle](bin/vitestPreviewServer.js) starts its own viewer and waits for its listening signal and HTTP readiness before tests execute. Open the printed viewer address. The viewer stays alive during watch mode and stops when the runner exits or is interrupted. Set `BROWSER=none` to suppress automatic browser opening.

`DEBUG=preview` and `L10N_CAPTURE=1` also enable the native preview lifecycle; the launcher forwards `PREVIEW=true` to keep stylesheet processing consistent. Discovery and successful failure-rerun no-ops do not start a viewer. If either an owned viewer's HTTP port or its adjacent WebSocket port is occupied, the launcher fails without stopping the existing owner. An explicit external or custom `L10N_PREVIEW_URL` is checked using its HTTP(S) URL and used without starting or stopping that viewer.

The [Vitest setup](scripts/vitest.setup.ts) captures DOM changes in preview mode; call `debugPreview()` in a test to capture a particular state.

`PREVIEW=true` and `L10N_CAPTURE=1` enable real CSS/Sass processing in the [shared configuration](config/getBaseVitestConfig.js). The [preview style plugin](config/vitestPlugins.js) embeds local CSS image/font assets in the captured styles so the viewer can render them without a Vite server. Direct SVG/media imports keep their test mocks. Ordinary test runs continue to mock imported styles.

A dependency whose JavaScript entry imports styles must pass through Vite's module graph. Include that dependency in the consuming configuration's `resolve.noExternal`, as the shared configuration does for `@ringcentral/spring-ui`. The [native preview contracts](test/previewStyles.test.ts) exercise this boundary with a styled dependency entrypoint and the shared optimizer settings.

Sass uses the package-local Jest Preview load-path cache when present, falling back to the repository-root cache prepared by the localization CLI. For manual previews of shared widgets, `SASS_PATH` can supply the consuming application's theme directory.

Manual verification: run a DOM test, confirm its rendered content appears in the viewer, and confirm a `debugPreview()` call refreshes the captured state.

## Next Vitest Config

### `teardown`

The [next-core teardown](scripts/next-vitest.teardown.js) uses `global.instance` to clean up the test application. Its `autoLogout`, `autoFlush`, and `autoPurge` options control authentication logout, storage flushing, and storage purging. Keep overrides local to cases that need them. The teardown also destroys the application and clears its mock and timer resources.

## Verification

Run the package contracts and matcher/runner type checks from the repository root:

```sh
yarn workspace @ringcentral-integration/test-utils test --runInBand
yarn workspace @ringcentral-integration/test-utils test:types
```

- [Launcher tests](test/runTest.test.ts) protect runner selection and CLI translation.
- [Native CI contracts](test/ciCommands.test.ts) exercise discovery, coverage, reports, and retained Jest compatibility.
- [Runtime tests](test/runtime.test.ts) protect setup order, DOM matchers, and fake clocks; [runner adapter tests](test/testRunnerMock.test.ts) protect vendor compatibility.
- [Coverage collector tests](test/coverageCollection.test.ts) reject stale Vitest coverage while preserving retained Jest retries.
- [Native preview contracts](test/previewStyles.test.ts) protect CSS/Sass rendering, class mappings, captured asset URLs, and ordinary test mocks.
- [Viewer lifecycle contracts](test/previewServer.test.ts) protect actual server readiness, native test success/failure cleanup, watch interruption, and existing server ownership.
