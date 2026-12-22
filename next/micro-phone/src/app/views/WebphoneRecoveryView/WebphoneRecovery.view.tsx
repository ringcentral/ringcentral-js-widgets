import { useLocale } from '@ringcentral-integration/micro-core/src/app/hooks';
import {
  inject,
  injectable,
  optional,
  RcViewModule,
} from '@ringcentral-integration/next-core';
import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
} from '@ringcentral/spring-ui';
import { useObservableState } from 'observable-hooks';
import React from 'react';
import { BehaviorSubject, type Subscription } from 'rxjs';

import type {
  WebphoneLike,
  WebphoneRecoveryEvent,
} from '../../services/Webphone';

import i18n from './i18n';
import type { WebphoneRecoveryViewOptions } from './WebphoneRecovery.view.interface';

@injectable({
  name: 'WebphoneRecoveryView',
})
export class WebphoneRecoveryView extends RcViewModule {
  private _recoveryNotice$ = new BehaviorSubject<WebphoneRecoveryEvent | null>(
    null,
  );

  private _recoverySubscription?: Subscription;

  constructor(
    @inject('Webphone') private _webphone: WebphoneLike,
    @optional('WebphoneRecoveryViewOptions')
    private _options?: WebphoneRecoveryViewOptions,
  ) {
    super();
  }

  override onInit() {
    if (!globalThis.window) return;
    this.subscribeRecoveryEvents();
  }

  override onReset() {
    this.unsubscribeRecoveryEvents();
  }

  private subscribeRecoveryEvents() {
    this._recoverySubscription = this._webphone.recoveryEvents$?.subscribe(
      (event) => this.handleRecovery(event),
    );
  }

  private unsubscribeRecoveryEvents() {
    this._recoverySubscription?.unsubscribe();
    this._recoverySubscription = undefined;
    this.setRecoveryNotice(null);
  }

  private setRecoveryNotice(notice: WebphoneRecoveryEvent | null) {
    this._recoveryNotice$.next(notice);
  }

  private handleRecovery(event: WebphoneRecoveryEvent) {
    if (this._options?.enabled !== true) return;
    this.setRecoveryNotice(event);
  }

  component() {
    const { t } = useLocale(i18n);
    const notice = useObservableState(this._recoveryNotice$, null);

    if (!notice) return null;

    return (
      <Dialog open>
        <DialogTitle>{t('title')}</DialogTitle>
        <DialogContent>{t('message')}</DialogContent>
        <DialogActions>
          <Button
            variant="contained"
            color="primary"
            onClick={() => this.setRecoveryNotice(null)}
          >
            {t('confirm')}
          </Button>
        </DialogActions>
      </Dialog>
    );
  }
}
