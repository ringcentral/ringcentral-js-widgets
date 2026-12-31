import { renderHook } from '@testing-library/react';
import { vi, type Mock } from 'vitest';

import {
  useMutationObserver,
  UseMutationObserverConfig,
} from '../../src/useMutationObserver';

describe('useMutationObserver', () => {
  let target: HTMLElement;
  let callback: Mock;
  let options: MutationObserverInit;
  let mutationObserverObserve: Mock<(...args: any) => any>;
  let mutationObserverDisconnect: Mock<(...args: any) => any>;
  let pageMutationCallback: (...any: any[]) => void;

  beforeEach(() => {
    target = document.createElement('div');
    callback = vi.fn();
    options = { attributes: true };
    document.body.appendChild(target);

    mutationObserverObserve = vi.fn();
    mutationObserverDisconnect = vi.fn();
    // Mock MutationObserver
    global.MutationObserver = class {
      observe = mutationObserverObserve;
      disconnect = mutationObserverDisconnect;

      constructor(callback: MutationCallback) {
        pageMutationCallback = callback;

        callback([], this as any);
      }
    } as any;
  });

  afterEach(() => {
    document.body.removeChild(target);
  });

  it('should start observing immediately by default', () => {
    const { result } = renderHook(() =>
      useMutationObserver(target, callback, options),
    );

    expect(result.current.observe).toBeDefined();
    expect(result.current.stop).toBeDefined();
    expect(mutationObserverObserve).toHaveBeenCalled();
    expect(callback).toHaveBeenCalled();
  });

  it('should not start observing immediately when startImmediately is false', () => {
    const config: UseMutationObserverConfig = { startImmediately: false };
    const { result } = renderHook(() =>
      useMutationObserver(target, callback, options, config),
    );

    expect(mutationObserverObserve).not.toHaveBeenCalled();
    expect(result.current.observe).toBeDefined();
    expect(result.current.stop).toBeDefined();
  });

  it('should observe mutations when observe is called', () => {
    const config: UseMutationObserverConfig = { startImmediately: false };
    const { result } = renderHook(() =>
      useMutationObserver(target, callback, options, config),
    );

    expect(mutationObserverObserve).toHaveBeenCalledTimes(0);
    result.current.observe();

    expect(mutationObserverObserve).toHaveBeenCalledTimes(1);
    expect(callback).toHaveBeenCalled();
  });

  it('should stop observing mutations when stop is called', () => {
    const { result } = renderHook(() =>
      useMutationObserver(target, callback, options),
    );

    result.current.stop();
    target.setAttribute('data-test', 'value');

    expect(mutationObserverDisconnect).toHaveBeenCalled();
  });
});
