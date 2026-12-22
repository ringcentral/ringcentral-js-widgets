import { ViewableManager } from '@ringcentral-integration/micro-core/src/app/services';
import {
  fromWatchValue,
  inject,
  injectable,
  PortManager,
} from '@ringcentral-integration/next-core';
import { concatAll, defer, map, of } from 'rxjs';

import type { HistoryCall } from '../../services';
import type {
  SmartNotesSdkService,
  SmartNotesSdkState,
} from '../../services/CallAction/SmartNotes.interface';

@injectable({
  name: 'CallsListItemViewableManager',
})
export class CallsListItemViewableManager extends ViewableManager<HistoryCall> {
  constructor(
    protected override _portManager: PortManager,
    // Provided by the host app together with this manager
    // (see CallsList.view `@dynamic`).
    @inject('SmartNotesSdkState')
    private _smartNotesSdkState: SmartNotesSdkState,
    @inject('SmartNotesSdkService')
    private _smartNotesSdkService: SmartNotesSdkService,
  ) {
    super(_portManager, {
      enable: fromWatchValue(
        _smartNotesSdkService,
        () => _smartNotesSdkService.hasPermission,
      ),
      viewableManagerOptions: {
        ttl: 'never',
        groupKey: 'type',
        itemKey: 'telephonySessionId',
        maxBatchRequestCount: 10,
      },
      onViewable: (distinctMap) => {
        const obs$ = distinctMap.map(([, telephonySessionIds]) =>
          defer(() =>
            this._smartNotesSdkState.fetchAiNotesForTelephonySessionIds(
              telephonySessionIds,
            ),
          ),
        );

        return of(...obs$)
          .pipe(concatAll())
          .pipe(map(() => [] as string[]));
      },
    });
  }
}
