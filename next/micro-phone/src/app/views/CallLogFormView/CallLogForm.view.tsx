import { ConnectivityMonitor } from '@ringcentral-integration/micro-auth/src/app/services';
import { useLocale } from '@ringcentral-integration/micro-core/src/app/hooks';
import {
  CallLogSyncTabId,
  SyncTabId,
  SyncTabView,
} from '@ringcentral-integration/micro-core/src/app/views';
import type { ExperienceFeedbackView } from '@ringcentral-integration/micro-setting/src/app/views';
import {
  autobind,
  computed,
  delegate,
  dynamic,
  injectable,
  optional,
  RcViewModule,
  UIFunctions,
  UIProps,
  useConnector,
} from '@ringcentral-integration/next-core';
import { Button } from '@ringcentral/spring-ui';
import { EventEmitter } from 'events';
import React, { useMemo, useRef } from 'react';

import { CallAction, CallMonitor } from '../../services';
import type { SmartNotesLogView } from '../../services/CallAction/SmartNotes.interface';
import { CallLogTasks } from '../../services/CallLogTasks';

import type {
  CallLogFormViewOptions,
  CallLogFormViewPanelProps,
  CallLogFormViewProps,
  UpdateCallLogOptions,
} from './CallLogForm.view.interface';
import { CallLogFormPage } from './CallLogFormPage';
import i18n, { I18nKey, t } from './i18n';

@injectable({
  name: 'CallLogFormView',
})
export class CallLogFormView extends RcViewModule {
  public eventEmitter = new EventEmitter();

  @dynamic('SmartNotesLogView')
  protected readonly _smartNotesLogView?: SmartNotesLogView;

  @dynamic('ExperienceFeedbackView')
  private _experienceFeedbackView?: ExperienceFeedbackView;

  @delegate('server')
  async onUpdateCallLog(
    newData: CallLogFormViewPanelProps['task'],
    options?: UpdateCallLogOptions,
  ) {
    this._onUpdateCallLog(newData, options);
  }

  @delegate('server')
  private async onSaveCallLog() {
    return this._onSaveCallLog();
  }

  async _onSaveCallLog() {
    // should be override

    return false;
  }
  _onUpdateCallLog(
    _newData: CallLogFormViewPanelProps['task'],
    _options?: UpdateCallLogOptions,
  ) {
    // should be override
  }

  constructor(
    protected _callAction: CallAction,
    protected _callMonitor: CallMonitor,
    protected _syncTabView: SyncTabView,
    protected _connectivityMonitor: ConnectivityMonitor,
    @optional() protected _callLogTasks: CallLogTasks,
    @optional('CallLogFormViewOptions')
    protected _callLogFormViewOptions?: CallLogFormViewOptions,
  ) {
    super();
  }

  getUIProps({
    variant,
  }: CallLogFormViewProps): UIProps<CallLogFormViewPanelProps> {
    return {
      task: this.task,
      referenceFields: this.referenceFields,
      editSectionSchema: this.editSectionSchema,
      disabled: this.networkDisabled,
      variant,
    };
  }

  get networkDisabled() {
    return !this._connectivityMonitor.connectivity;
  }

  get saveButtonDisabled() {
    return false;
  }

  getUIFunctions(
    _: CallLogFormViewProps,
  ): UIFunctions<CallLogFormViewPanelProps> {
    return {
      onUpdateCallLog: (
        newData: CallLogFormViewPanelProps['task'],
        options?: UpdateCallLogOptions,
      ) => this.onUpdateCallLog(newData, options),
    };
  }

  // should be override
  @computed
  get editSectionSchema(): CallLogFormViewPanelProps['editSectionSchema'] {
    return {
      uiOrder: [],
      uiSchema: {},
      renderSchema: {},
    };
  }

  // should be override
  @computed
  get referenceFields(): CallLogFormViewPanelProps['referenceFields'] {
    return {};
  }

  @computed
  get task(): CallLogFormViewPanelProps['task'] {
    return {};
  }

  get currentIdentify() {
    return this._callAction.displayFormCall?.sessionId;
  }

  get currentLogState() {
    return this.currentIdentify
      ? this._callLogTasks?.callsMappingState[this.currentIdentify]
      : undefined;
  }

  getDisplayListLabel(key: I18nKey) {
    return t(key);
  }

  @autobind
  private AiNoteSave() {
    const displayFormCall = useConnector(
      () => this._callAction.displayFormCall!,
    );

    const Component = this._smartNotesLogView!.component;

    return (
      <Component
        telephonySessionId={displayFormCall.telephonySessionId!}
        sessionId={displayFormCall.sessionId}
      />
    );
  }

  @autobind
  protected FormSave() {
    const { t } = useLocale(i18n);

    const { isSaved, isSaving, disabled } = useConnector(() => {
      const currentLogState = this.currentLogState;
      const isSaving = currentLogState?.isSaving;
      const isSaved = currentLogState?.isSucceed && !currentLogState.isEdited;

      return {
        disabled:
          this.networkDisabled ||
          this.saveButtonDisabled ||
          isSaved ||
          isSaving,
        isSaved,
        isSaving,
      };
    });

    const label = t(isSaved ? 'saved' : 'saveToCRM');

    return (
      <Button
        fullWidth
        data-sign="save-button"
        disabled={disabled}
        loading={isSaving}
        onClick={async () => {
          const result = await this.onSaveCallLog();

          if (result) this._experienceFeedbackView?.track();
        }}
      >
        {label}
      </Button>
    );
  }

  @autobind
  Save() {
    const { activeSyncTab, showAINote } = useConnector(() => {
      const activeSyncTab = this._syncTabView.getActive(SyncTabId.CALL_LOG);

      const displayFormCall = this._callAction.displayFormCall;

      const showAINote = Boolean(
        activeSyncTab === CallLogSyncTabId.AI_NOTE &&
        displayFormCall &&
        this._smartNotesLogView?.display &&
        this._callMonitor.isCallEnded(displayFormCall),
      );

      return { activeSyncTab, showAINote };
    });

    const footer = useMemo(() => {
      if (
        // when not having the active tab means that be default tag log
        !activeSyncTab ||
        activeSyncTab === CallLogSyncTabId.LOG
      ) {
        return <this.FormSave />;
      }

      if (showAINote) {
        return <this.AiNoteSave />;
      }

      return null;
    }, [activeSyncTab, showAINote]);

    return footer ? (
      <div className="p-3 border-t border-neutral-b4/50 mt-auto flex-none">
        {footer}
      </div>
    ) : null;
  }

  component(props: CallLogFormViewProps) {
    const { current: uiFunctions } = useRef(this.getUIFunctions(props));

    const _props = useConnector(() => {
      const uiProps = this.getUIProps(props);

      return {
        ...props,
        ...uiProps,
      };
    });
    const Component =
      this._callLogFormViewOptions?.component || CallLogFormPage;

    return <Component {..._props} {...uiFunctions} />;
  }
}
