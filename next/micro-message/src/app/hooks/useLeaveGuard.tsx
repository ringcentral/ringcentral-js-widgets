import {
  Button,
  Dialog,
  DialogActions,
  DialogTitle,
  useEventCallback,
} from '@ringcentral/spring-ui';
import React, { useCallback, useState } from 'react';

export interface UseLeaveGuardOptions {
  condition: () => boolean;
  onLeave: () => void;
  onCancel?: () => void;
  labels: {
    cancel: string;
    discard: string;
    message: string;
  };
  dataSign?: string;
}

export const useLeaveGuard = ({
  condition,
  onLeave,
  onCancel,
  labels,
  dataSign = 'leaveGuard',
}: UseLeaveGuardOptions) => {
  const [showConfirmDialog, setShowConfirmDialog] = useState(false);

  const handleLeave = useEventCallback(onLeave);
  const handleCancel = useEventCallback(onCancel ?? (() => {}));

  const attemptLeave = () => {
    if (condition()) {
      setShowConfirmDialog(true);
      return false;
    }

    handleLeave();
    return true;
  };

  const LeaveGuardDialog = useCallback(() => {
    const handleDiscardConfirm = () => {
      setShowConfirmDialog(false);
      handleLeave();
    };

    const handleDiscardCancel = () => {
      setShowConfirmDialog(false);
      handleCancel();
    };

    return (
      <Dialog
        open={showConfirmDialog}
        onClose={handleDiscardCancel}
        data-sign={dataSign}
      >
        <DialogTitle>{labels.message}</DialogTitle>
        <DialogActions>
          <Button
            variant="outlined"
            color="secondary"
            onClick={handleDiscardCancel}
            data-sign="discardCancel"
          >
            {labels.cancel}
          </Button>
          <Button
            variant="contained"
            color="danger"
            onClick={handleDiscardConfirm}
            data-sign="discardConfirm"
          >
            {labels.discard}
          </Button>
        </DialogActions>
      </Dialog>
    );
  }, [dataSign, handleCancel, handleLeave, labels, showConfirmDialog]);

  return {
    attemptLeave,
    LeaveGuardDialog,
  };
};
