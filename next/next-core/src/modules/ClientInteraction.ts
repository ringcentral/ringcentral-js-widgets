import { injectable, RcModule } from '../lib';

import { PortManager } from './PortManager';

export const lastInteractedClientRole = {
  role: 'lastInteractedClient',
  allowMultiple: false,
  autoElect: true,
} as const;

const interactionEvents = ['pointerdown', 'click', 'keydown'] as const;

@injectable({
  name: 'ClientInteraction',
})
export class ClientInteraction extends RcModule {
  private _claimPromise?: Promise<void>;

  constructor(private _portManager: PortManager) {
    super();
    this._portManager.onClient(() => {
      for (const eventName of interactionEvents) {
        globalThis.addEventListener(eventName, this._onInteraction, true);
      }
      return () => {
        for (const eventName of interactionEvents) {
          globalThis.removeEventListener(eventName, this._onInteraction, true);
        }
        this._claimPromise = undefined;
      };
    });
  }

  get isLastInteractedClient() {
    if (!this._portManager.isClient) return false;
    return this._portManager.isLocalRoleOwner(
      this._portManager.getRoleState(lastInteractedClientRole.role),
    );
  }

  /** Ensure this browser client is the current interaction owner. */
  ensureCurrentClient(): Promise<void> {
    if (!this._portManager.isClient || this.isLastInteractedClient) {
      return Promise.resolve();
    }
    if (!this._claimPromise) {
      const claimPromise = this._portManager
        .claimRole(lastInteractedClientRole)
        .then(() => undefined)
        .finally(() => {
          if (this._claimPromise === claimPromise) {
            this._claimPromise = undefined;
          }
        });
      this._claimPromise = claimPromise;
    }
    return this._claimPromise;
  }

  private _onInteraction = (event: Event) => {
    if (!event.isTrusted || this.isLastInteractedClient || this._claimPromise) {
      return;
    }

    this.logger.debug('trusted interaction observed', {
      clientId: this._portManager.clientId,
      eventType: event.type,
    });
    void this.ensureCurrentClient().catch((error) => {
      this.logger.warn('lastInteractedClient claim failed', {
        clientId: this._portManager.clientId,
        error,
      });
    });
  };
}
