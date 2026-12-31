import { waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { vitestFakeTimersAreEnabled } from '../lib/vitestFakeTimersAreEnabled';

const hooks: string[] = [];
const mock = vi.fn();

beforeEach(() => {
  hooks.length = 0;
  hooks.push('first beforeEach');
});

beforeEach(() => {
  hooks.push('second beforeEach');
});

afterEach(() => {
  hooks.push('first afterEach');
});

afterEach(() => {
  expect(hooks).toEqual([
    'first beforeEach',
    'second beforeEach',
    'first afterEach',
  ]);
});

it('runs package setup phases in order and initializes the DOM matchers', () => {
  expect(globalThis.setupPhases).toEqual(['environment', 'framework']);
  expect(document.body).toBeInTheDocument();
  expect(new Date('2026-09-30T00:00:00Z').getHours()).toBe(0);
  mock();
});

it('keeps mock calls between tests until explicitly cleared', () => {
  expect(mock).toHaveBeenCalledTimes(1);
  mock.mockClear();
});

it('schedules microtasks on the fake clock and restores real time', async () => {
  expect(vitestFakeTimersAreEnabled()).toBe(false);
  vi.useFakeTimers();
  try {
    expect(vitestFakeTimersAreEnabled()).toBe(true);
    const callback = vi.fn();
    queueMicrotask(callback);
    expect(callback).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(0);
    expect(callback).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
  expect(vitestFakeTimersAreEnabled()).toBe(false);
});

it('advances the native fake clock through Testing Library waitFor', async () => {
  vi.useFakeTimers();
  try {
    const callback = vi.fn();
    setTimeout(callback, 100);
    await waitFor(() => expect(callback).toHaveBeenCalledOnce());
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});

it('reads jsdom request and response bodies while microtasks use the fake clock', async () => {
  vi.useFakeTimers();
  try {
    const request = new Request('https://example.test/resource', {
      method: 'POST',
      body: 'request payload',
    });
    const response = new Response('response payload');
    const bodies = Promise.all([request.text(), response.text()]);
    await vi.advanceTimersByTimeAsync(0);
    expect(await bodies).toEqual(['request payload', 'response payload']);
  } finally {
    vi.useRealTimers();
  }
});
