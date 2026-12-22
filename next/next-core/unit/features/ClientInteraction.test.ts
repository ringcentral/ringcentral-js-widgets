import { BehaviorSubject } from 'rxjs';
import { vi } from 'vitest';

import {
  ClientInteraction,
  lastInteractedClientRole,
} from '../../src/modules/ClientInteraction';

const event = (isTrusted: boolean) => ({ isTrusted }) as Event;

const createClientPortManager = (roleState$: BehaviorSubject<any>) => {
  let cleanup: (() => void) | undefined;
  const portManager = {
    clientId: 'client-1',
    isClient: true,
    isServer: false,
    onClient: (callback: () => void | (() => void)) => {
      cleanup = callback() ?? undefined;
      return vi.fn();
    },
    getRoleState: () => roleState$.value,
    claimRole: vi.fn().mockResolvedValue(undefined),
    isLocalRoleOwner: vi.fn().mockReturnValue(false),
  } as any;
  return { portManager, cleanup: () => cleanup?.() };
};

describe('ClientInteraction', () => {
  it('allows callers to await the current-client claim', async () => {
    const roleState$ = new BehaviorSubject<any>({
      phase: 'unavailable',
      role: lastInteractedClientRole.role,
      revision: 0,
      owners: [],
    });
    const { portManager, cleanup } = createClientPortManager(roleState$);
    const interaction = new ClientInteraction(portManager);

    await interaction.ensureCurrentClient();

    expect(portManager.claimRole).toHaveBeenCalledWith(
      lastInteractedClientRole,
    );

    cleanup();
  });

  it('claims only for trusted input and suppresses repeated local events', async () => {
    const roleState$ = new BehaviorSubject<any>({
      phase: 'unavailable',
      role: lastInteractedClientRole.role,
      revision: 0,
      owners: [],
    });
    const claimRole = vi.fn().mockResolvedValue(undefined);
    const { portManager, cleanup } = createClientPortManager(roleState$);
    portManager.claimRole = claimRole;
    portManager.isLocalRoleOwner = vi.fn(
      (state: any) =>
        state.phase === 'owned' &&
        state.owners.some(({ clientId }: any) => clientId === 'client-1'),
    );
    const addEventListener = vi
      .spyOn(globalThis, 'addEventListener')
      .mockImplementation();
    const removeEventListener = vi
      .spyOn(globalThis, 'removeEventListener')
      .mockImplementation();
    const interaction = new ClientInteraction(portManager);

    const handler = addEventListener.mock.calls[0][1] as EventListener;
    handler(event(false));
    handler(event(true));
    handler(event(true));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(claimRole).toHaveBeenCalledTimes(1);

    roleState$.next({
      phase: 'owned',
      role: lastInteractedClientRole.role,
      revision: 1,
      owners: [{ clientId: 'client-1' }],
    });
    expect(interaction.isLastInteractedClient).toBe(true);

    cleanup();
    expect(removeEventListener).toHaveBeenCalledTimes(3);
    addEventListener.mockRestore();
    removeEventListener.mockRestore();
  });

  it('does not bind browser interaction on a server port', () => {
    const roleState$ = new BehaviorSubject<any>({
      phase: 'unavailable',
      role: lastInteractedClientRole.role,
      revision: 0,
      owners: [],
    });
    const portManager = {
      clientId: null,
      isClient: false,
      isServer: true,
      onClient: vi.fn(),
      getRoleState: vi.fn(() => roleState$.value),
      claimRole: vi.fn().mockResolvedValue(undefined),
      isLocalRoleOwner: vi.fn(
        (state: any) =>
          state.phase === 'owned' &&
          state.owners.some(({ clientId }: any) => clientId === '__SERVER__'),
      ),
    } as any;
    new ClientInteraction(portManager);
    expect(portManager.claimRole).not.toHaveBeenCalled();
    expect(portManager.getRoleState).not.toHaveBeenCalled();
  });

  it('logs a failed interaction claim and allows the next interaction to retry', async () => {
    const roleState$ = new BehaviorSubject<any>({
      phase: 'unavailable',
      role: lastInteractedClientRole.role,
      revision: 0,
      owners: [],
    });
    const failure = new Error('Role claim failed');
    const { portManager, cleanup } = createClientPortManager(roleState$);
    portManager.claimRole
      .mockRejectedValueOnce(failure)
      .mockResolvedValue(undefined);
    const addListener = vi
      .spyOn(globalThis, 'addEventListener')
      .mockImplementation();
    const removeListener = vi
      .spyOn(globalThis, 'removeEventListener')
      .mockImplementation();
    const interaction = new ClientInteraction(portManager);
    const warn = vi
      .spyOn(
        (
          interaction as unknown as {
            logger: { warn: (...args: any[]) => void };
          }
        ).logger,
        'warn',
      )
      .mockImplementation(() => undefined);

    try {
      const handler = addListener.mock.calls[0][1] as EventListener;
      handler(event(true));
      await vi.waitFor(() =>
        expect(warn).toHaveBeenCalledWith('lastInteractedClient claim failed', {
          clientId: 'client-1',
          error: failure,
        }),
      );

      handler(event(true));
      await vi.waitFor(() =>
        expect(portManager.claimRole).toHaveBeenCalledTimes(2),
      );
    } finally {
      cleanup();
      roleState$.complete();
      warn.mockRestore();
      addListener.mockRestore();
      removeListener.mockRestore();
    }
  });

  it('does not let a detached claim block the rebound client', async () => {
    const roleState$ = new BehaviorSubject<any>({
      phase: 'unavailable',
      role: lastInteractedClientRole.role,
      revision: 0,
      owners: [],
    });
    let onClient!: () => void | (() => void);
    let cleanup: (() => void) | void;
    let resolveFirstClaim!: () => void;
    const firstClaim = new Promise<void>((resolve) => {
      resolveFirstClaim = resolve;
    });
    const portManager = {
      clientId: 'client-1',
      isClient: true,
      isServer: false,
      onClient: (callback: typeof onClient) => {
        onClient = callback;
        cleanup = callback();
        return vi.fn();
      },
      getRoleState: () => roleState$.value,
      claimRole: vi
        .fn()
        .mockReturnValueOnce(firstClaim)
        .mockResolvedValue(undefined),
      isLocalRoleOwner: vi.fn().mockReturnValue(false),
    } as any;
    const interaction = new ClientInteraction(portManager);

    const staleClaim = interaction.ensureCurrentClient();
    cleanup?.();
    cleanup = onClient();
    const currentClaim = interaction.ensureCurrentClient();
    await currentClaim;
    resolveFirstClaim();
    await staleClaim;

    expect(portManager.claimRole).toHaveBeenCalledTimes(2);
    cleanup?.();
  });
});
