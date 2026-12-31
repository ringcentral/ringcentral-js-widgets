import { SleepDetector } from '@ringcentral-integration/micro-core/src/app/services';
import {
  Initiator,
  PortDetector,
  SharedAppOptions,
  StoragePlugin,
  subscribe,
  testBed,
} from '@ringcentral-integration/next-core';
import { vi } from 'vitest';

import { Auth } from '../../src/app/services/Auth';
import { DataFetcher } from '../../src/app/services/DataFetcher/DataFetcher';
import { DataSource } from '../../src/app/services/DataFetcher/DataSource';

const createDataFetcher = () =>
  testBed({
    main: DataFetcher,
    modules: [
      {
        provide: SharedAppOptions,
        useValue: { name: 'data-fetcher-test', type: 'Base' },
      },
      PortDetector,
      {
        provide: Initiator,
        useValue: { shouldActivate: false, beforeInitialize: vi.fn() },
      },
      { provide: Auth, useValue: { ownerId: 'user', loggedIn: false } },
      { provide: StoragePlugin, useValue: { enable: vi.fn() } },
      { provide: SleepDetector, useValue: {} },
    ],
  }).instance;

describe('DataFetcher', () => {
  it('clears invalidated data and refetches only after permission is restored', async () => {
    const fetcher = createDataFetcher();
    let permitted = false;
    const fetchFunction = vi.fn().mockResolvedValue({ records: ['current'] });
    const source = new DataSource({
      key: 'permission-scoped',
      fetchFunction,
      permissionCheckFunction: () => permitted,
    });
    fetcher.register(source);
    fetcher.updateData(source, { records: ['stale'] }, 100);

    try {
      await fetcher.resetData(source, { refetch: true });
      expect(fetcher.getData(source)).toBeNull();
      expect(fetcher.getTimestamp(source)).toBe(0);
      expect(fetchFunction).not.toHaveBeenCalled();

      permitted = true;
      await fetcher.resetData(source, { refetch: true });
      expect(fetchFunction).toHaveBeenCalledOnce();
      expect(fetcher.getData(source)).toEqual({ records: ['current'] });
    } finally {
      fetcher.onReset();
    }
  });

  it('deduplicates fetches re-entered by synchronous state notifications after a reset', async () => {
    const fetcher = createDataFetcher();
    const fetchFunction = vi.fn().mockResolvedValue({ records: [] });
    const source = new DataSource({ key: 'queue', fetchFunction });
    fetcher.register(source);
    await fetcher.resetData(source);

    let notifications = 0;
    let reentrantRequest: Promise<void> | undefined;
    const unsubscribe = subscribe(fetcher, () => {
      if (!fetcher.getFetching(source)) return;
      // Limit re-entry so the regression fails without overflowing the stack.
      if (++notifications === 1) {
        reentrantRequest = fetcher.fetchData(source);
      }
    });

    try {
      await fetcher.fetchData(source);
      await reentrantRequest;
    } finally {
      unsubscribe();
    }

    expect(reentrantRequest).toBeDefined();
    expect(fetchFunction).toHaveBeenCalledTimes(1);
    expect(fetcher.getData(source)).toEqual({ records: [] });
    expect(fetcher.getTimestamp(source)).toBeGreaterThan(0);
    expect(fetcher.getFetching(source)).toBe(false);
  });

  it('clears a rejected request so a subsequent fetch can retry', async () => {
    const fetcher = createDataFetcher();
    const error = new Error('sync failed');
    const fetchFunction = vi
      .fn()
      .mockRejectedValueOnce(error)
      .mockResolvedValue({ records: [] });
    const source = new DataSource({ key: 'queue', fetchFunction });
    fetcher.register(source);

    try {
      await expect(fetcher.fetchData(source)).rejects.toBe(error);
      await fetcher.fetchData(source);

      expect(fetchFunction).toHaveBeenCalledTimes(2);
      expect(fetcher.getData(source)).toEqual({ records: [] });
      expect(fetcher.getFetching(source)).toBe(false);
    } finally {
      fetcher.onReset();
    }
  });
});
