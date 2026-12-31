import '../lib/vitest-matchers';
import type { MockRequest } from 'fetch-mock-v9';
import { expect, vi } from 'vitest';

const element = document.createElement('div');
const synchronous: void = expect(element).toBeInTheDocument();
const asynchronous: Promise<void> = expect(
  Promise.resolve(element),
).resolves.toHaveAttribute('id');
const fetchResult: void = expect({}).toHaveFetchedTimes(1);
const asyncFetch: Promise<void> = expect(
  Promise.resolve({}),
).resolves.toBeDone();
const filteredFetch: void = expect({}).toHaveFetched((url, options) => {
  const requestUrl: string = url;
  const requestOptions: MockRequest = options;
  // @ts-expect-error The callback URL must not degrade to any.
  const invalidUrl: number = url;
  // @ts-expect-error The callback options retain their public request type.
  options.missingRequestProperty;
  void invalidUrl;
  return requestUrl.startsWith('https://') && requestOptions.method === 'GET';
});
const mock: import('vitest').Mock<(value: string) => number> = vi.fn(
  (value) => value.length,
);

// @ts-expect-error DOM matchers reject unsupported string options.
expect(element).toBeInTheDocument('not an option');
// @ts-expect-error Fetch counts must remain numeric.
expect({}).toHaveFetchedTimes('one');
// @ts-expect-error Filters must return a boolean.
expect({}).toHaveFetched((url, options) => `${url}:${options.method}`);
void [synchronous, asynchronous, fetchResult, asyncFetch, filteredFetch, mock];
