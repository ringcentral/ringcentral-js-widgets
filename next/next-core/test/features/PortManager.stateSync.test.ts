import { removeClientIdToServerName } from 'reactant-share';
import { vi } from 'vitest';

import {
  applyPatches,
  createSharedApp,
  injectable,
  mockPairTransports,
  PortManager,
  RcViewModule,
  RoleDefinitionMismatchError,
  RoleReleaseRejectedError,
  systemRoles,
} from '../..';
import type { RoleDefinition, RoleId, RoleState } from '../..';
import { mainTabClientChange, mainTabClientReload } from '../../src/constant';
import { reloadRuntimeLocation } from '../../src/lib/browserLocation';
import { createMockLock } from '../lib/mockLock';

vi.mock('../../src/lib/browserLocation', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  reloadRuntimeLocation: vi.fn(),
}));

@injectable({ name: 'PortManagerStateSyncView' })
class PortManagerStateSyncView extends RcViewModule {
  constructor(public portManager: PortManager) {
    super();
  }

  component() {
    return null;
  }
}

type SharedAction = {
  _patches?: Parameters<typeof applyPatches>[1];
  params?: [RoleState];
};

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));

const singletonRole = (role: RoleId): RoleDefinition => ({
  role,
  allowMultiple: false,
  autoElect: false,
});

const multiRole = (role: RoleId): RoleDefinition => ({
  role,
  allowMultiple: true,
  autoElect: false,
});

const expectMismatchTopologyPort = async (
  portManager: PortManager,
  expectedPort: 'client' | 'local',
) => {
  await portManager._registerRole(multiRole('test.coverage.port'), 'owner-a');
  const consoleError = vi
    .spyOn(console, 'error')
    .mockImplementation(() => undefined);
  try {
    await expect(
      portManager._registerRole(singletonRole('test.coverage.port'), 'owner-b'),
    ).rejects.toBeInstanceOf(RoleDefinitionMismatchError);
    expect(consoleError).toHaveBeenCalledWith(
      '[PortManager] role definition mismatch',
      expect.objectContaining({
        topology: expect.objectContaining({ port: expectedPort }),
      }),
    );
  } finally {
    consoleError.mockRestore();
  }
};

describe('PortManager shared state synchronization', () => {
  it('reports a role cleanup failure when an owning client disconnects', async () => {
    const transports = mockPairTransports();
    const share = {
      name: 'port-manager-client-cleanup-error',
      type: 'Base',
    } as const;
    const server = await createSharedApp({
      main: PortManagerStateSyncView,
      modules: [],
      share: {
        ...share,
        port: 'server',
        transports: { server: transports[0] },
      },
    });
    const client = await createSharedApp({
      main: PortManagerStateSyncView,
      modules: [],
      share: {
        ...share,
        port: 'client',
        transports: { client: transports[1] },
      },
    });
    const role = singletonRole('test.failed-client-cleanup');
    const failure = new Error('Unable to synchronize role revisions');
    const reported = Promise.withResolvers<void>();
    const errorLog = vi
      .spyOn(console, 'error')
      .mockImplementation((message) => {
        if (message === '[PortManager] client cleanup failed')
          reported.resolve();
      });
    const manager = server.instance.portManager as any;
    const originalSync = manager._syncRoleRevisions.bind(manager);
    let restoreSync = () => {};
    try {
      await client.instance.portManager.claimRole(role);
      expect(
        server.instance.portManager.getRoleState(role.role).owners,
      ).toEqual([{ clientId: client.instance.portManager.clientId }]);
      const sync = vi
        .spyOn(manager, '_syncRoleRevisions')
        .mockImplementation((roleId, record) =>
          roleId === role.role
            ? Promise.reject(failure)
            : originalSync(roleId, record),
        );
      restoreSync = () => sync.mockRestore();

      await transports[1].emit(
        { name: removeClientIdToServerName, respond: false },
        client.instance.portManager.clientId!,
      );
      await reported.promise;

      expect(errorLog).toHaveBeenCalledWith(
        '[PortManager] client cleanup failed',
        failure,
      );
    } finally {
      restoreSync();
      client.destroy();
      server.destroy();
      errorLog.mockRestore();
    }
  });

  it('continues shared-tab startup when a main-tab observer throws', async () => {
    const failure = new Error('Main-tab observer failed');
    const onMainTab = vi.fn();
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);

    @injectable({ name: 'PortManagerMainTabStartView' })
    class MainTabStartView extends RcViewModule {
      constructor(public portManager: PortManager) {
        super();
        portManager.onMainTab(() => {
          throw failure;
        });
        portManager.onMainTab(onMainTab);
      }

      component() {
        return null;
      }
    }

    const transports = mockPairTransports();
    const server = await createSharedApp({
      main: MainTabStartView,
      modules: [],
      share: {
        name: 'port-manager-main-tab-observer-error',
        type: 'Base',
        port: 'server',
        transports: { server: transports[0] },
      },
    });
    try {
      await server.instance.portManager.systemRolesReady;
      expect(server.instance.portManager.isMainTab).toBe(true);
      expect(onMainTab).toHaveBeenCalledExactlyOnceWith(transports[0]);
      expect(consoleError).toHaveBeenCalledWith(failure);
    } finally {
      server.destroy();
      consoleError.mockRestore();
    }
  });

  it('publishes the elected browser client when a main-tab observer throws', async () => {
    const lockDescriptor = Object.getOwnPropertyDescriptor(navigator, 'locks');
    const acquireLock = createMockLock();
    const transports = mockPairTransports();
    const clientPromise = createSharedApp({
      main: PortManagerStateSyncView,
      modules: [],
      share: {
        name: 'port-manager-main-client-observer-error',
        type: 'SharedWorker',
        port: 'client',
        transports: { client: transports[1] },
      },
    });
    const server = await createSharedApp({
      main: PortManagerStateSyncView,
      modules: [],
      share: {
        name: 'port-manager-main-client-observer-error',
        type: 'SharedWorker',
        port: 'server',
        transports: { server: transports[0] },
      },
    });
    const client = await clientPromise;
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    try {
      const manager = client.instance.portManager;
      const failure = new Error('Main-client observer failed');
      manager.onMainTab(() => {
        throw failure;
      });
      const onMainTab = vi.fn();
      manager.onMainTab(onMainTab);

      await acquireLock(client);
      await server.instance.portManager.promiseMainTabClient;

      expect(manager.isMainTab).toBe(true);
      expect(server.instance.portManager.mainClientId).toBe(manager.clientId);
      expect(onMainTab).toHaveBeenCalledExactlyOnceWith(transports[1]);
      expect(consoleError).toHaveBeenCalledWith(failure);
    } finally {
      client.destroy();
      server.destroy();
      consoleError.mockRestore();
      if (lockDescriptor) {
        Object.defineProperty(navigator, 'locks', lockDescriptor);
      } else {
        Reflect.deleteProperty(navigator, 'locks');
      }
    }
  });

  it('replaces role topology atomically when a stale client receives a membership update', async () => {
    const consoleWarn = vi
      .spyOn(console, 'warn')
      .mockImplementation(() => undefined);
    const transports = mockPairTransports();
    const app = await createSharedApp({
      main: PortManagerStateSyncView,
      modules: [],
      share: {
        name: 'port-manager-atomic-role-snapshot-sync',
        type: 'Base',
        port: 'server',
        transports: { server: transports[0] },
      },
    });
    const actions: SharedAction[] = [];
    const unsubscribe = app.store!.subscribe(() => {
      const action = app.instance.portManager.portDetector.lastAction.action;
      if (action) actions.push(clone(action));
    });

    try {
      await app.instance.portManager.systemRolesReady;
      await app.instance.portManager._handleRoleControl(
        'registerSystemClient',
        ['existing-client'],
      );
      const staleClientState = clone(app.store!.getState());
      const connectedClients = staleClientState.PortManager.roleSnapshots.find(
        ({ role }: RoleState) => role === systemRoles.connectedClients.role,
      );
      connectedClients.owners = [];

      await app.instance.portManager._handleRoleControl(
        'registerSystemClient',
        ['new-client'],
      );
      const membershipAction = actions.find(
        ({ params }) =>
          params?.[0].role === systemRoles.connectedClients.role &&
          params[0].owners.length === 2,
      );

      expect(membershipAction?._patches).toHaveLength(1);
      expect(membershipAction?._patches?.[0]).toMatchObject({
        op: 'replace',
        path: ['PortManager', 'roleSnapshots'],
      });
      const syncedRoleSnapshots = applyPatches(
        staleClientState,
        membershipAction?._patches ?? [],
      ).PortManager.roleSnapshots;
      expect(
        syncedRoleSnapshots.find(
          ({ role }: RoleState) => role === systemRoles.connectedClients.role,
        ).owners,
      ).toEqual(membershipAction?.params?.[0].owners);
    } finally {
      unsubscribe();
      app.destroy();
      consoleWarn.mockRestore();
    }
  });

  it('logs client topology when a client port rejects a mismatched role definition', async () => {
    const transports = mockPairTransports();
    const server = await createSharedApp({
      main: PortManagerStateSyncView,
      modules: [],
      share: {
        name: 'port-manager-client-role-mismatch',
        type: 'Base',
        port: 'server',
        transports: { server: transports[0] },
      },
    });
    const client = await createSharedApp({
      main: PortManagerStateSyncView,
      modules: [],
      share: {
        name: 'port-manager-client-role-mismatch',
        type: 'Base',
        port: 'client',
        transports: { client: transports[1] },
      },
    });

    try {
      await client.instance.portManager.systemRolesReady;
      expect(client.instance.portManager.isClient).toBe(true);
      await expectMismatchTopologyPort(client.instance.portManager, 'client');
    } finally {
      client.destroy();
      server.destroy();
    }
  });

  it('logs local topology when a non-shared port rejects a mismatched role definition', async () => {
    const app = await createSharedApp({
      main: PortManagerStateSyncView,
      modules: [],
      share: {
        name: 'port-manager-local-role-mismatch',
        type: 'Base',
      },
    });

    try {
      await app.instance.portManager.systemRolesReady;
      expect(app.instance.portManager.isServer).toBe(false);
      expect(app.instance.portManager.isClient).toBe(false);
      await expectMismatchTopologyPort(app.instance.portManager, 'local');
    } finally {
      app.destroy();
    }
  });

  it('notifies the replacement main client after the previous client disconnects', async () => {
    const transports = mockPairTransports();
    const clientAppPromise = createSharedApp({
      main: PortManagerStateSyncView,
      modules: [],
      share: {
        name: 'port-manager-main-client-handoff',
        type: 'SharedWorker',
        port: 'client',
        transports: { client: transports[1] },
      },
    });
    const server = await createSharedApp({
      main: PortManagerStateSyncView,
      modules: [],
      share: {
        name: 'port-manager-main-client-handoff',
        type: 'SharedWorker',
        port: 'server',
        transports: { server: transports[0] },
      },
    });
    const client = await clientAppPromise;
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);

    try {
      await client.instance.portManager.systemRolesReady;
      const oldClientId = client.instance.portManager.clientId!;
      const callbackError = new Error('Observer failed');
      const removeFailingObserver = server.instance.portManager.onMainTabChange(
        () => {
          throw callbackError;
        },
      );
      const onMainTabChange = vi.fn();
      server.instance.portManager.onMainTabChange(onMainTabChange);

      await transports[1].emit(
        { name: mainTabClientChange, respond: false },
        { clientId: oldClientId },
      );
      await transports[1].emit(
        { name: removeClientIdToServerName, respond: false },
        oldClientId,
      );
      await transports[1].emit(
        { name: mainTabClientChange, respond: false },
        { clientId: 'replacement-client' },
      );

      expect(onMainTabChange).toHaveBeenCalledTimes(1);
      expect(consoleError).toHaveBeenCalledWith(callbackError);
      removeFailingObserver();
      expect(server.instance.portManager.mainClientId).toBe(
        'replacement-client',
      );
    } finally {
      consoleError.mockRestore();
      client.destroy();
      server.destroy();
    }
  });

  it('keeps ownership when release is rejected and can release on retry', async () => {
    const app = await createSharedApp({
      main: PortManagerStateSyncView,
      modules: [],
      share: { name: 'port-manager-rejected-release', type: 'Base' },
    });
    const manager = app.instance.portManager;
    const definition = singletonRole('test.retry-release');
    const error = new RoleReleaseRejectedError(definition.role);
    const onRelease = vi
      .fn()
      .mockRejectedValueOnce(error)
      .mockResolvedValue(undefined);

    try {
      await manager.registerRole(definition, { onRelease });
      await manager.claimRole(definition);
      const owned = manager.getRoleState(definition.role);
      expect(manager.isLocalRoleOwner(owned)).toBe(true);

      await expect(manager.releaseRole(definition.role)).rejects.toBe(error);
      expect(manager.getRoleState(definition.role)).toEqual(owned);

      await manager.releaseRole(definition.role);
      expect(onRelease).toHaveBeenCalledTimes(2);
      expect(manager.getRoleState(definition.role)).toMatchObject({
        phase: 'unavailable',
        owners: [],
        revision: owned.revision + 1,
      });
    } finally {
      app.destroy();
    }
  });

  it('reloads the client runtime when the server emits the reload signal', async () => {
    const transports = mockPairTransports();
    const share = { name: 'port-manager-reload-client', type: 'Base' } as const;
    const server = await createSharedApp({
      main: PortManagerStateSyncView,
      modules: [],
      share: {
        ...share,
        port: 'server',
        transports: { server: transports[0] },
      },
    });
    const client = await createSharedApp({
      main: PortManagerStateSyncView,
      modules: [],
      share: {
        ...share,
        port: 'client',
        transports: { client: transports[1] },
      },
    });
    try {
      await client.instance.portManager.systemRolesReady;
      expect(reloadRuntimeLocation).not.toHaveBeenCalled();
      await transports[0].emit({ name: mainTabClientReload, respond: false });
      expect(reloadRuntimeLocation).toHaveBeenCalledOnce();
    } finally {
      client.destroy();
      server.destroy();
    }
  });
});
